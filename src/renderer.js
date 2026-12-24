'use strict';

const buttons = {
  pessoal: document.getElementById('btn-pessoal'),
  business: document.getElementById('btn-business')
};
const badges = {
  pessoal: document.getElementById('badge-pessoal'),
  business: document.getElementById('badge-business')
};

for (const [id, button] of Object.entries(buttons)) {
  button.addEventListener('click', () => window.winzapp.switchAccount(id));
}

window.winzapp.onState((state) => {
  for (const id of Object.keys(buttons)) {
    buttons[id].classList.toggle('active', state.active === id);
    const count = state.unread?.[id] || 0;
    badges[id].hidden = count <= 0;
    badges[id].textContent = count > 99 ? '99+' : String(count);
  }
});

document.getElementById('btn-settings').addEventListener('click', () => {
  window.winzapp.openSettings();
});

// Botões laterais do mouse sobre a barra superior:
// voltar (botão 3) -> Pessoal, avançar (botão 4) -> Business.
window.addEventListener('mouseup', (event) => {
  if (event.button === 3) {
    event.preventDefault();
    window.winzapp.switchAccount('pessoal');
  } else if (event.button === 4) {
    event.preventDefault();
    window.winzapp.switchAccount('business');
  }
});

window.winzapp.ready();
