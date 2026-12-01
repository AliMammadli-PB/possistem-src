'use strict';

// Keep separate demo phones in separate tabs, including their carts and sessions.
Object.defineProperty(window, 'localStorage', { get: () => window.sessionStorage });
const nativeFetch = window.fetch.bind(window);
window.fetch = async (resource, options) => {
  if (resource === '/__bridge' && typeof options?.body === 'string' && JSON.parse(options.body).path?.startsWith('/events?')) {
    await new Promise(r => setTimeout(r, 750));
  }
  return nativeFetch(resource, options);
};

const labRole = sessionStorage.getItem('lab-role') || 'waiter';
const startState = JSON.parse(sessionStorage.getItem('ps-state') || '{}');
if (!startState.session) location.replace('/phone/?switch=1');
document.documentElement.dataset.labRole = labRole;

function decorate(app) {
  if (app.querySelector('.auth-screen')) {
    if (!JSON.parse(sessionStorage.getItem('ps-state') || '{}').session) {
      location.replace('/phone/?switch=1');
      return;
    }
  }
  const screen = app.querySelector('.floor-screen');
  if (!screen || screen.dataset.labReady) return;
  screen.dataset.labReady = 'true';
  const bar = screen.querySelector('.floor-bar');
  const switcher = document.createElement('a');
  switcher.className = 'lab-switch';
  switcher.href = '/phone/?switch=1';
  switcher.textContent = 'Rol seç';
  bar.append(switcher);

}

document.addEventListener('DOMContentLoaded', () => {
  const app = document.getElementById('app');
  new MutationObserver(() => decorate(app)).observe(app, { childList: true });
  decorate(app);
});
