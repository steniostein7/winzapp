'use strict';

/*
 * Winzapp v0.1
 * Casca leve sobre o WhatsApp Web oficial (https://web.whatsapp.com).
 * Não usa API não oficial, não automatiza mensagens e não lê conversas.
 * Cada conta roda em uma partição persistente isolada do Electron/Chromium,
 * equivalente a dois perfis separados do navegador.
 */

const fs = require('node:fs');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  WebContentsView,
  Tray,
  Menu,
  Notification,
  globalShortcut,
  ipcMain,
  session,
  shell
} = require('electron');

const WHATSAPP_URL = 'https://web.whatsapp.com';
const TOP_BAR_HEIGHT = 48;
const GLOBAL_SHORTCUT = 'Control+Alt+W';

const ACCOUNTS = [
  { id: 'pessoal', label: 'Pessoal', partition: 'persist:pessoal' },
  { id: 'business', label: 'Business · ProfessorMG', partition: 'persist:business' }
];

let mainWindow = null;
let tray = null;
let isQuitting = false;
let activeAccount = 'pessoal';
const views = new Map(); // id -> WebContentsView
const unread = { pessoal: 0, business: 0 };
let settings = null;
let saveTimer = null;

// ---------------------------------------------------------------------------
// Configurações persistentes (janela, zoom por conta, conta ativa)
// ---------------------------------------------------------------------------

function settingsPath() {
  return path.join(app.getPath('userData'), 'winzapp-settings.json');
}

function loadSettings() {
  const defaults = {
    activeAccount: 'pessoal',
    zoom: { pessoal: 1, business: 1 },
    window: { width: 1280, height: 820, x: undefined, y: undefined, maximized: false }
  };
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      activeAccount: ACCOUNTS.some((a) => a.id === parsed.activeAccount)
        ? parsed.activeAccount
        : defaults.activeAccount,
      zoom: { ...defaults.zoom, ...(parsed.zoom || {}) },
      window: { ...defaults.window, ...(parsed.window || {}) }
    };
  } catch {
    return defaults;
  }
}

function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
      fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
    } catch (err) {
      console.error('Não foi possível salvar as configurações:', err);
    }
  }, 250);
}

// ---------------------------------------------------------------------------
// Estado para a barra superior / título / bandeja
// ---------------------------------------------------------------------------

function totalUnread() {
  return Object.values(unread).reduce((sum, n) => sum + n, 0);
}

function publishState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const total = totalUnread();
  mainWindow.setTitle(total > 0 ? `(${total}) Winzapp` : 'Winzapp');
  try {
    app.setBadgeCount(total);
  } catch {
    /* nem toda plataforma suporta badge */
  }
  if (tray) {
    tray.setToolTip(total > 0 ? `Winzapp — ${total} não lida(s)` : 'Winzapp');
  }
  if (!mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('state', { active: activeAccount, unread: { ...unread } });
  }
}

function parseUnreadFromTitle(title) {
  const match = /^\((\d+)\)/.exec(title || '');
  return match ? Number.parseInt(match[1], 10) : 0;
}

// ---------------------------------------------------------------------------
// Sessões (uma partição isolada por conta)
// ---------------------------------------------------------------------------

function chromeUserAgent() {
  // Remove o token do Electron para o WhatsApp Web enxergar um Chrome comum.
  return session.defaultSession
    .getUserAgent()
    .replace(/\sElectron\/[\d.]+/i, '')
    .replace(/\swinzapp\/[\d.]+/i, '');
}

function configureSession(account) {
  const ses = session.fromPartition(account.partition);
  ses.setUserAgent(chromeUserAgent());

  // Notificações do WhatsApp Web + mídia (chamadas dependem do WhatsApp Web).
  const allowed = new Set([
    'notifications',
    'media',
    'mediaKeySystem',
    'clipboard-sanitized-write',
    'fullscreen',
    'pointerLock'
  ]);
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowed.has(permission));
  });
  ses.setPermissionCheckHandler((_webContents, permission) => allowed.has(permission));

  // Downloads: salva na pasta Downloads com nome único e avisa ao concluir.
  ses.on('will-download', (_event, item) => {
    const downloadsDir = app.getPath('downloads');
    let filename = item.getFilename() || 'download';
    let target = path.join(downloadsDir, filename);
    if (fs.existsSync(target)) {
      const ext = path.extname(filename);
      const base = path.basename(filename, ext);
      let i = 1;
      while (fs.existsSync(target)) {
        target = path.join(downloadsDir, `${base} (${i})${ext}`);
        i += 1;
      }
      filename = path.basename(target);
    }
    item.setSavePath(target);
    item.once('done', (_e, state) => {
      if (Notification.isSupported()) {
        new Notification({
          title: state === 'completed' ? 'Download concluído' : 'Download interrompido',
          body: filename
        }).show();
      }
    });
  });

  return ses;
}

// ---------------------------------------------------------------------------
// Views do WhatsApp Web
// ---------------------------------------------------------------------------

function layoutViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const bounds = {
    x: 0,
    y: TOP_BAR_HEIGHT,
    width,
    height: Math.max(0, height - TOP_BAR_HEIGHT)
  };
  for (const view of views.values()) view.setBounds(bounds);
}

function isWhatsAppUrl(url) {
  try {
    const { hostname, protocol } = new URL(url);
    return (
      protocol === 'https:' &&
      (hostname === 'web.whatsapp.com' ||
        hostname === 'whatsapp.com' ||
        hostname.endsWith('.whatsapp.com') ||
        hostname.endsWith('.whatsapp.net'))
    );
  } catch {
    return false;
  }
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) {
    shell.openExternal(url).catch((err) => console.error('Falha ao abrir link externo:', err));
  }
}

function handleShortcuts(accountId, event, input) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  if (!ctrl) return;

  if (input.key === '1') {
    event.preventDefault();
    switchAccount('pessoal');
  } else if (input.key === '2') {
    event.preventDefault();
    switchAccount('business');
  } else if (input.key === '+' || input.key === '=') {
    event.preventDefault();
    changeZoom(accountId, 0.1);
  } else if (input.key === '-') {
    event.preventDefault();
    changeZoom(accountId, -0.1);
  } else if (input.key === '0') {
    event.preventDefault();
    setZoom(accountId, 1);
  } else if (input.key.toLowerCase() === 'r' && input.shift) {
    event.preventDefault();
    views.get(accountId)?.webContents.reload();
  }
}

function setZoom(accountId, factor) {
  const clamped = Math.min(2, Math.max(0.5, Math.round(factor * 100) / 100));
  settings.zoom[accountId] = clamped;
  views.get(accountId)?.webContents.setZoomFactor(clamped);
  saveSettings();
}

function changeZoom(accountId, delta) {
  setZoom(accountId, (settings.zoom[accountId] || 1) + delta);
}

function createAccountView(account) {
  configureSession(account);
  const view = new WebContentsView({
    webPreferences: {
      partition: account.partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });
  const wc = view.webContents;

  wc.setZoomFactor(settings.zoom[account.id] || 1);

  // Links externos (fora do WhatsApp) abrem no navegador padrão.
  wc.setWindowOpenHandler(({ url }) => {
    if (isWhatsAppUrl(url)) {
      wc.loadURL(url);
    } else {
      openExternal(url);
    }
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (!isWhatsAppUrl(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });

  // Contagem de não lidas a partir do título "(n) WhatsApp".
  wc.on('page-title-updated', (_event, title) => {
    const count = parseUnreadFromTitle(title);
    if (unread[account.id] !== count) {
      unread[account.id] = count;
      publishState();
      if (count > 0 && mainWindow && !mainWindow.isFocused() && !mainWindow.isVisible()) {
        mainWindow.flashFrame(true);
      }
    }
  });

  wc.on('before-input-event', (event, input) => handleShortcuts(account.id, event, input));

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame && errorCode !== -3 /* ERR_ABORTED */) {
      console.error(`[${account.id}] Falha ao carregar ${validatedURL}: ${errorCode} ${errorDescription}`);
    }
  });

  wc.loadURL(WHATSAPP_URL).catch((err) => {
    console.error(`[${account.id}] Não foi possível carregar o WhatsApp Web:`, err.message);
  });
  return view;
}

function switchAccount(id) {
  if (!views.has(id)) return;
  activeAccount = id;
  settings.activeAccount = id;
  for (const [accountId, view] of views) {
    view.setVisible(accountId === id);
  }
  layoutViews();
  views.get(id)?.webContents.focus();
  saveSettings();
  publishState();
  updateTrayMenu();
}

// ---------------------------------------------------------------------------
// Janela principal
// ---------------------------------------------------------------------------

function rememberWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const maximized = mainWindow.isMaximized();
  settings.window.maximized = maximized;
  if (!maximized && !mainWindow.isMinimized()) {
    const bounds = mainWindow.getBounds();
    settings.window = { ...settings.window, ...bounds, maximized };
  }
  saveSettings();
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.flashFrame(false);
  views.get(activeAccount)?.webContents.focus();
}

function toggleWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showWindow();
  }
}

function createWindow() {
  const win = settings.window;
  mainWindow = new BrowserWindow({
    width: win.width || 1280,
    height: win.height || 820,
    x: Number.isFinite(win.x) ? win.x : undefined,
    y: Number.isFinite(win.y) ? win.y : undefined,
    minWidth: 720,
    minHeight: 520,
    title: 'Winzapp',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#0b141a',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  for (const account of ACCOUNTS) {
    const view = createAccountView(account);
    views.set(account.id, view);
    mainWindow.contentView.addChildView(view);
  }

  mainWindow.once('ready-to-show', () => {
    if (settings.window.maximized) mainWindow.maximize();
    mainWindow.show();
    switchAccount(activeAccount);
  });

  mainWindow.on('resize', () => {
    layoutViews();
    rememberWindowState();
  });
  mainWindow.on('move', rememberWindowState);
  mainWindow.on('maximize', () => {
    layoutViews();
    rememberWindowState();
  });
  mainWindow.on('unmaximize', () => {
    layoutViews();
    rememberWindowState();
  });
  mainWindow.on('focus', () => mainWindow.flashFrame(false));

  // Fechar minimiza para a bandeja; sair de verdade é pelo menu da bandeja.
  mainWindow.on('close', (event) => {
    rememberWindowState();
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) =>
    handleShortcuts(activeAccount, event, input)
  );
}

// ---------------------------------------------------------------------------
// Bandeja do sistema
// ---------------------------------------------------------------------------

function updateTrayMenu() {
  if (!tray) return;
  const total = totalUnread();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: total > 0 ? `Abrir Winzapp (${total} não lida(s))` : 'Abrir Winzapp',
        click: showWindow
      },
      { type: 'separator' },
      {
        label: 'Pessoal',
        type: 'radio',
        checked: activeAccount === 'pessoal',
        click: () => {
          switchAccount('pessoal');
          showWindow();
        }
      },
      {
        label: 'Business · ProfessorMG',
        type: 'radio',
        checked: activeAccount === 'business',
        click: () => {
          switchAccount('business');
          showWindow();
        }
      },
      { type: 'separator' },
      {
        label: 'Mostrar / ocultar (Ctrl+Alt+W)',
        click: toggleWindow
      },
      { type: 'separator' },
      {
        label: 'Sair',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ])
  );
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  tray = new Tray(iconPath);
  tray.setToolTip('Winzapp');
  tray.on('click', toggleWindow);
  tray.on('double-click', showWindow);
  updateTrayMenu();
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(() => {
    app.setAppUserModelId('br.com.winzapp.app');
    settings = loadSettings();
    activeAccount = settings.activeAccount;

    createWindow();
    createTray();
    publishState();

    const registered = globalShortcut.register(GLOBAL_SHORTCUT, toggleWindow);
    if (!registered) {
      console.warn(`Atalho global ${GLOBAL_SHORTCUT} indisponível (talvez já em uso).`);
    }

    app.on('activate', showWindow);
  });

  app.on('before-quit', () => {
    isQuitting = true;
    rememberWindowState();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  // A janela só fecha de verdade pelo "Sair" da bandeja.
  app.on('window-all-closed', () => {
    if (isQuitting) app.quit();
  });
}
