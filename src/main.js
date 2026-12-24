'use strict';

/*
 * Winzapp v0.2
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
// Mesmo appId do package.json (build.appId). É essa identidade que faz o
// Windows agrupar janela, bandeja e o ícone fixado na barra de tarefas
// como um app só. Definir cedo, antes de criar qualquer janela.
const APP_ID = 'br.com.winzapp.app';
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

const ACCOUNTS = [
  { id: 'pessoal', label: 'Pessoal', partition: 'persist:pessoal' },
  { id: 'business', label: 'Business', partition: 'persist:business' }
];

let mainWindow = null;
let tray = null;
let isQuitting = false;
let activeAccount = 'pessoal';
const views = new Map(); // id -> WebContentsView
const unread = { pessoal: 0, business: 0 };
let settings = null;
let settingsWindow = null;
let shortcutError = null;
let saveTimer = null;

// ---------------------------------------------------------------------------
// Configurações persistentes (janela, zoom por conta, conta ativa)
// ---------------------------------------------------------------------------

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function legacySettingsPath() {
  return path.join(app.getPath('userData'), 'winzapp-settings.json');
}

function defaultSettings() {
  return {
    activeAccount: 'pessoal',
    zoom: { pessoal: 1, business: 1 },
    window: { width: 1280, height: 820, x: undefined, y: undefined, maximized: false },
    // Nenhum atalho global por padrão: Ctrl+Alt+W digita "?" em teclado ABNT.
    globalShortcut: null,
    launchAtLogin: false,
    closeToTray: true,
    startMinimized: false,
    notifications: { pessoal: true, business: true }
  };
}

function normalizeSettings(parsed) {
  const defaults = defaultSettings();
  const src = parsed && typeof parsed === 'object' ? parsed : {};
  return {
    activeAccount: ACCOUNTS.some((a) => a.id === src.activeAccount)
      ? src.activeAccount
      : defaults.activeAccount,
    zoom: { ...defaults.zoom, ...(src.zoom || {}) },
    window: { ...defaults.window, ...(src.window || {}) },
    globalShortcut:
      typeof src.globalShortcut === 'string' && src.globalShortcut.trim()
        ? src.globalShortcut.trim()
        : null,
    launchAtLogin: src.launchAtLogin === true,
    closeToTray: src.closeToTray !== false,
    startMinimized: src.startMinimized === true,
    notifications: { ...defaults.notifications, ...(src.notifications || {}) }
  };
}

function loadSettings() {
  // settings.json é o arquivo atual; winzapp-settings.json é o da v0.1 (migração).
  for (const file of [settingsPath(), legacySettingsPath()]) {
    try {
      return normalizeSettings(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      /* ausente ou corrompido: tenta o próximo / usa padrões */
    }
  }
  return defaultSettings();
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

function publicSettings() {
  return {
    globalShortcut: settings.globalShortcut,
    shortcutError,
    launchAtLogin: settings.launchAtLogin,
    closeToTray: settings.closeToTray,
    startMinimized: settings.startMinimized,
    notifications: { ...settings.notifications }
  };
}

const ACCELERATOR_RE =
  /^(Control|Alt|Shift|Super|CommandOrControl)(\+(Control|Alt|Shift|Super|CommandOrControl))*\+([A-Za-z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Tab|Backspace|Delete|Insert|Return|Enter|Up|Down|Left|Right|Home|End|PageUp|PageDown|Plus|Minus|Comma|Period|Slash|Backslash|Semicolon|Quote|BracketLeft|BracketRight|Backquote)$/;

function isValidAccelerator(accelerator) {
  if (typeof accelerator !== 'string') return false;
  const parts = accelerator.split('+');
  const modifiers = parts.slice(0, -1);
  if (modifiers.length === 0) return false; // exige ao menos um modificador
  if (new Set(modifiers).size !== modifiers.length) return false;
  return ACCELERATOR_RE.test(accelerator);
}

// Registra o atalho global pedido. Retorna {ok} ou {ok:false,error}.
// Em caso de falha, restaura o atalho anterior e não altera settings.
function applyGlobalShortcut(accelerator) {
  const previous = settings.globalShortcut;
  globalShortcut.unregisterAll();
  if (!accelerator) {
    settings.globalShortcut = null;
    shortcutError = null;
    return { ok: true };
  }
  if (!isValidAccelerator(accelerator)) {
    if (previous) globalShortcut.register(previous, toggleWindow);
    return { ok: false, error: `Combinação inválida: ${accelerator}` };
  }
  let registered = false;
  try {
    registered = globalShortcut.register(accelerator, toggleWindow);
  } catch {
    registered = false;
  }
  if (!registered) {
    if (previous) globalShortcut.register(previous, toggleWindow);
    return {
      ok: false,
      error: `Não foi possível registrar ${accelerator}. Ele provavelmente já está em uso por outro programa.`
    };
  }
  settings.globalShortcut = accelerator;
  shortcutError = null;
  return { ok: true };
}

function applyLaunchAtLogin() {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  try {
    app.setLoginItemSettings({
      openAtLogin: settings.launchAtLogin,
      openAsHidden: settings.startMinimized
    });
  } catch (err) {
    console.error('Não foi possível ajustar iniciar com o sistema:', err);
  }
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
  const permissionAllowed = (permission) =>
    allowed.has(permission) &&
    (permission !== 'notifications' || settings.notifications[account.id] !== false);
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permissionAllowed(permission));
  });
  ses.setPermissionCheckHandler((_webContents, permission) => permissionAllowed(permission));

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
      if (Notification.isSupported() && settings.notifications[account.id] !== false) {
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

function handleAppCommand(event, command) {
  // Botões laterais do mouse: voltar -> Pessoal, avançar -> Business.
  if (command === 'browser-backward') {
    event.preventDefault();
    switchAccount('pessoal');
  } else if (command === 'browser-forward') {
    event.preventDefault();
    switchAccount('business');
  }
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
  wc.on('app-command', handleAppCommand);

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
    switchAccount(activeAccount);
    if (!settings.startMinimized) {
      mainWindow.show();
      views.get(activeAccount)?.webContents.focus();
    }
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

  // Fechar minimiza para a bandeja (configurável); desligado, fecha de verdade.
  mainWindow.on('close', (event) => {
    rememberWindowState();
    if (!isQuitting && settings.closeToTray) {
      event.preventDefault();
      mainWindow.hide();
    } else if (!isQuitting) {
      isQuitting = true;
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) =>
    handleShortcuts(activeAccount, event, input)
  );
  mainWindow.on('app-command', handleAppCommand);
  mainWindow.webContents.on('app-command', handleAppCommand);
}


// ---------------------------------------------------------------------------
// Janela de configurações (engrenagem)
// ---------------------------------------------------------------------------

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 480,
    height: 620,
    minWidth: 420,
    minHeight: 520,
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    title: 'Winzapp — Configurações',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#111b21',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.once('ready-to-show', () => settingsWindow.show());
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function registerIpc() {
  ipcMain.on('account:switch', (_event, id) => {
    if (ACCOUNTS.some((a) => a.id === id)) switchAccount(id);
  });
  ipcMain.on('renderer:ready', publishState);
  ipcMain.on('settings:open', openSettingsWindow);
  ipcMain.handle('settings:get', () => publicSettings());
  ipcMain.handle('settings:update', (_event, patch) => {
    const src = patch && typeof patch === 'object' ? patch : {};

    if ('globalShortcut' in src) {
      const result = applyGlobalShortcut(src.globalShortcut || null);
      if (!result.ok) {
        // Não salva o atalho que falhou; devolve o estado válido + erro.
        return { ok: false, error: result.error, settings: publicSettings() };
      }
      updateTrayMenu();
    }
    if ('launchAtLogin' in src) settings.launchAtLogin = src.launchAtLogin === true;
    if ('closeToTray' in src) settings.closeToTray = src.closeToTray !== false;
    if ('startMinimized' in src) settings.startMinimized = src.startMinimized === true;
    if (src.notifications && typeof src.notifications === 'object') {
      for (const account of ACCOUNTS) {
        if (account.id in src.notifications) {
          settings.notifications[account.id] = src.notifications[account.id] !== false;
        }
      }
    }
    applyLaunchAtLogin();
    saveSettings();
    return { ok: true, settings: publicSettings() };
  });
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
        label: 'Business',
        type: 'radio',
        checked: activeAccount === 'business',
        click: () => {
          switchAccount('business');
          showWindow();
        }
      },
      { type: 'separator' },
      {
        label: settings?.globalShortcut ? `Mostrar / ocultar (${settings.globalShortcut})` : 'Mostrar / ocultar',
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
    settings = loadSettings();
    activeAccount = settings.activeAccount;

    registerIpc();
    createWindow();
    createTray();
    publishState();
    applyLaunchAtLogin();

    // Sem atalho global por padrão. Só registra se o usuário configurou um.
    if (settings.globalShortcut) {
      const saved = settings.globalShortcut;
      const result = applyGlobalShortcut(saved);
      if (!result.ok) {
        settings.globalShortcut = saved; // mantém salvo; erro aparece nas configurações
        shortcutError = result.error;
        console.warn(result.error);
      }
      updateTrayMenu();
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

  // Com fechar-para-bandeja desligado, fechar a janela encerra o app.
  app.on('window-all-closed', () => {
    if (isQuitting) app.quit();
  });
}
