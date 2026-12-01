'use strict';

const $ = selector => document.querySelector(selector);
const store = sessionStorage;
const state = JSON.parse(store.getItem('ps-state') || '{}');

if (state.session && !location.search) location.replace('/phone/workspace/');
else initialize();

function initialize() {
  let pin = '', pending = false, challenge;
  const roles = $('#roles');
  const loginPanel = $('#login-panel');
  const rolesPanel = $('#roles-panel');
  const status = $('#gate-status');
  const supportedIcons = new Set(['hand-platter', 'receipt-text', 'chef-hat', 'users', 'settings', 'chart-column']);
  const sprite = fetch('/assets/icons.svg').then(r => r.text())
    .then(svg => document.body.insertAdjacentHTML('afterbegin', svg)).catch(() => {});
  const glyph = name => '<svg class="lab-icon" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  const keys = $('#keys');
  for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'del']) {
    const key = document.createElement('button');
    key.type = 'button';
    key.dataset.digit = digit;
    if (digit === '0' || digit === 'del') key.classList.add(digit === '0' ? 'key-zero' : 'key-delete');
    if (digit === 'del') {
      key.setAttribute('aria-label', 'Sil');
      key.innerHTML = glyph('delete');
    } else key.textContent = digit;
    keys.append(key);
  }

  function showPin() {
    pin = '';
    rolesPanel.hidden = true;
    loginPanel.hidden = false;
    loginPanel.querySelector('[data-digit="1"]').focus({ preventScroll: true });
    paintPin();
  }

  function paintPin() {
    document.querySelectorAll('.code-row i').forEach((dot, i) => dot.classList.toggle('filled', i < pin.length));
    keys.querySelector('[data-digit="del"]').disabled = !pin.length;
  }

  async function request(path, body) {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : data.error?.message || 'Yerli test kassası cavab vermir');
    return data;
  }

  async function enter(digit) {
    if (pending || loginPanel.hidden) return;
    pin = digit === 'del' ? pin.slice(0, -1) : (pin + digit).slice(0, 6);
    status.textContent = '';
    paintPin();
    if (pin.length !== 6) return;
    pending = true;
    try {
      const data = await request('/lab/pin', { pin });
      challenge = data.challenge;
      await sprite;
      roles.replaceChildren(...data.choices.map(choice => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.role = choice.id;
        const symbol = supportedIcons.has(choice.icon) ? choice.icon : 'user';
        button.innerHTML = '<span class="role-symbol">' + glyph(symbol) + '</span><span><b></b><small></small></span>' + glyph('chevron-left');
        button.querySelector('b').textContent = choice.name;
        button.querySelector('small').textContent = choice.desc;
        return button;
      }));
      loginPanel.hidden = true;
      rolesPanel.hidden = false;
      rolesPanel.querySelector('h1').focus({ preventScroll: true });
    } catch (error) {
      status.textContent = error.message;
      pin = '';
      paintPin();
    } finally { pending = false; }
  }

  keys.addEventListener('click', e => {
    const button = e.target.closest('[data-digit]');
    if (button) enter(button.dataset.digit);
  });
  document.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || loginPanel.hidden) return;
    if (/^\d$/.test(e.key) || e.key === 'Backspace') {
      e.preventDefault();
      enter(e.key === 'Backspace' ? 'del' : e.key);
    }
  });
  $('#back-to-pin').addEventListener('click', () => {
    status.textContent = '';
    showPin();
  });
  roles.addEventListener('click', async e => {
    const button = e.target.closest('[data-role]');
    if (!button || pending) return;
    pending = true;
    roles.querySelectorAll('button').forEach(row => { row.disabled = true; });
    status.textContent = 'Test kassasına qoşulur…';
    try {
      const device = store.getItem('lab-device') || crypto.randomUUID();
      store.setItem('lab-device', device);
      const next = await request('/lab/role', { role: button.dataset.role, challenge, device, previous: state.session });
      for (const key of Object.keys(store)) if (key.startsWith('ps-') && !/^ps-(carts|deliveries|refund|receipt-copy):/.test(key)) store.removeItem(key);
      store.setItem('lab-role', next.role);
      store.setItem('ps-state', JSON.stringify({ paired: true, restaurant: next.restaurant || 'Dadlı Restoran', session: next.token, user: next.user }));
      store.setItem('ps-tables', JSON.stringify(next.tables || []));
      store.setItem('ps-perms', JSON.stringify(next.permissions || []));
      location.replace('/phone/workspace/');
    } catch (error) {
      status.textContent = error.message;
      showPin();
    } finally { pending = false; }
  });
  paintPin();
}
