'use strict';

const els = {
  shortcutValue: document.getElementById('shortcut-value'),
  capture: document.getElementById('shortcut-capture'),
  clear: document.getElementById('shortcut-clear'),
  shortcutStatus: document.getElementById('shortcut-status'),
  launchAtLogin: document.getElementById('launch-at-login'),
  startMinimized: document.getElementById('start-minimized'),
  closeToTray: document.getElementById('close-to-tray'),
  notifyPessoal: document.getElementById('notify-pessoal'),
  notifyBusiness: document.getElementById('notify-business'),
  saveStatus: document.getElementById('save-status')
};

let capturing = false;

function showShortcut(settings) {
  els.shortcutValue.textContent = settings.globalShortcut || 'Sem atalho';
  els.shortcutValue.classList.remove('capturing');
  if (settings.shortcutError) {
    els.shortcutStatus.textContent = settings.shortcutError;
    els.shortcutStatus.classList.add('error');
  }
}

function applySettings(settings) {
  showShortcut(settings);
  els.launchAtLogin.checked = settings.launchAtLogin;
  els.startMinimized.checked = settings.startMinimized;
  els.closeToTray.checked = settings.closeToTray;
  els.notifyPessoal.checked = settings.notifications.pessoal !== false;
  els.notifyBusiness.checked = settings.notifications.business !== false;
}

async function save(patch, statusEl) {
  const result = await window.winzapp.updateSettings(patch);
  if (result.settings) applySettings(result.settings);
  const target = statusEl || els.saveStatus;
  if (result.ok) {
    target.textContent = 'Salvo.';
    target.classList.remove('error');
  } else {
    target.textContent = result.error || 'Não foi possível salvar.';
    target.classList.add('error');
  }
  return result;
}

function acceleratorFromEvent(event) {
  const modifiers = [];
  if (event.ctrlKey) modifiers.push('Control');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  if (event.metaKey) modifiers.push('Super');
  if (modifiers.length === 0) return null;

  const keyMap = {
    ' ': 'Space',
    Escape: null,
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ',': 'Comma',
    '.': 'Period',
    '/': 'Slash',
    '\\': 'Backslash',
    ';': 'Semicolon',
    "'": 'Quote',
    '[': 'BracketLeft',
    ']': 'BracketRight',
    '`': 'Backquote',
    '+': 'Plus',
    '=': 'Plus',
    '-': 'Minus'
  };
  let key = event.key;
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return undefined; // só modificador: espera
  if (key in keyMap) key = keyMap[key];
  if (key === null) return null;
  if (/^[a-z]$/i.test(key)) key = key.toUpperCase();
  if (!/^([A-Za-z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Tab|Backspace|Delete|Insert|Return|Enter|Up|Down|Left|Right|Home|End|PageUp|PageDown|Plus|Minus|Comma|Period|Slash|Backslash|Semicolon|Quote|BracketLeft|BracketRight|Backquote)$/.test(key)) {
    return null;
  }
  return [...modifiers, key].join('+');
}

function stopCapture() {
  capturing = false;
  els.capture.textContent = 'Capturar';
  els.shortcutValue.classList.remove('capturing');
}

els.capture.addEventListener('click', () => {
  capturing = true;
  els.capture.textContent = 'Pressione a combinação…';
  els.shortcutValue.textContent = 'Aguardando teclas (Esc cancela)';
  els.shortcutValue.classList.add('capturing');
  els.shortcutStatus.textContent = '';
  els.shortcutStatus.classList.remove('error');
});

window.addEventListener(
  'keydown',
  async (event) => {
    if (!capturing) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      stopCapture();
      applySettings(await window.winzapp.getSettings());
      return;
    }
    const accelerator = acceleratorFromEvent(event);
    if (accelerator === undefined) return; // ainda só modificadores
    stopCapture();
    if (!accelerator) {
      els.shortcutStatus.textContent =
        'Combinação não aceita. Use Ctrl, Alt, Shift ou Win junto de outra tecla.';
      els.shortcutStatus.classList.add('error');
      applySettings(await window.winzapp.getSettings());
      els.shortcutStatus.classList.add('error');
      return;
    }
    await save({ globalShortcut: accelerator }, els.shortcutStatus);
  },
  true
);

els.clear.addEventListener('click', async () => {
  stopCapture();
  await save({ globalShortcut: null }, els.shortcutStatus);
});

els.launchAtLogin.addEventListener('change', () =>
  save({ launchAtLogin: els.launchAtLogin.checked })
);
els.startMinimized.addEventListener('change', () =>
  save({ startMinimized: els.startMinimized.checked })
);
els.closeToTray.addEventListener('change', () =>
  save({ closeToTray: els.closeToTray.checked })
);
els.notifyPessoal.addEventListener('change', () =>
  save({ notifications: { pessoal: els.notifyPessoal.checked } })
);
els.notifyBusiness.addEventListener('change', () =>
  save({ notifications: { business: els.notifyBusiness.checked } })
);

window.winzapp.getSettings().then(applySettings);
