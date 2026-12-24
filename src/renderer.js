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

window.winzapp.ready();
