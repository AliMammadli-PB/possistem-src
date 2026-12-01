'use strict';
/*
 * POSSİSTEM Personal — one phone app for every employee (waiter, cashier, manager, owner).
 * Each signs in with their own 6-digit PIN; their role's permissions at the till decide what shows.
 * Talks to the restaurant's main till over the LAN through the Android bridge
 * (window.PsAndroid: signs every call with the phone key from the pairing QR).
 * In a desktop browser (QA host) a fetch stand-in plays the bridge.
 */
(() => {
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app'), sheetRoot = $('#sheet-root'), toastEl = $('#toast');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (n, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const money = m => (Math.round(Number(m) || 0) / 100).toFixed(2) + ' ₼';
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const mins = at => { const m = Math.max(0, Math.round((Date.now() - Number(at)) / 60000)); return m < 60 ? m + ' dəq' : Math.floor(m / 60) + ' saat ' + (m % 60) + ' dəq'; };
const initials = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toLocaleUpperCase('az');
const ago = at => { const s = Math.round((Date.now() - at) / 1000); return s < 60 ? 'indicə' : s < 3600 ? Math.round(s / 60) + ' dəq əvvəl' : new Date(at).toLocaleTimeString('az', { hour: '2-digit', minute: '2-digit' }); };
const brand = (subtitle = 'Personal') => `<div class="brand"><span class="brand-mark"><img src="logo.png" alt="" width="32" height="32"></span><div><b>POSSİSTEM</b><span>${esc(subtitle)}</span></div></div>`;
const empty = (glyph, title, detail = '') => `<div class="empty"><span class="empty-mark">${icon(glyph)}</span><b>${esc(title)}</b>${detail ? `<span>${esc(detail)}</span>` : ''}</div>`;

/* ---------------- bridge ---------------- */
const native = window.PsAndroid;
const replies = new Map();
const timeoutError = () => ({ success: false, error: { code: 'E_NETWORK', message: 'Kassa vaxtında cavab vermədi. Bağlantını yoxlayıb yenidən cəhd edin.' } });
function nativeReply(send, timeout, fallback = timeoutError) {
  return new Promise(resolve => {
    const id = uuid();
    const timer = setTimeout(() => { replies.delete(id); resolve(fallback()); }, timeout);
    replies.set(id, result => { clearTimeout(timer); resolve(result); });
    try { send(id); } catch { clearTimeout(timer); replies.delete(id); resolve(fallback()); }
  });
}
window.psReply = (id, text) => { const r = replies.get(id); if (r) { replies.delete(id); try { r(JSON.parse(text)); } catch { r({ success: false, error: { code: 'E_NETWORK', message: 'Kassanın cavabı oxunmadı.' } }); } } };
window.psEvent = text => onEvent(typeof text === 'string' ? JSON.parse(text) : text);
const web = {
  state: () => JSON.parse(localStorage.getItem('ps-state') || '{}'),
  save: s => localStorage.setItem('ps-state', JSON.stringify(s)),
  notes: () => JSON.parse(localStorage.getItem('ps-notes') || '[]'),
};
const B = native ? {
  state: () => JSON.parse(native.state()),
  pair: text => JSON.parse(native.pair(text)),
  unpair: () => native.unpair(),
  session: (token, user) => native.setSession(token || '', user ? JSON.stringify(user) : ''),
  call: (path, body) => nativeReply(id => native.call(id, path, body ? JSON.stringify(body) : ''),
    ['auth.phonePin', 'auth.phonePlatformPin'].includes(body?.method) ? 19_000 : 55_000),
  notes: () => JSON.parse(native.notifications()),
  seen: () => native.markSeen(),
  test: () => native.testAlert(),
  settings: () => native.openNotificationSettings(),
  bars: dark => native.setDark(!!dark),
  version: () => native.version(),
  supportsUpdates: () => !native.isLaboratory(),
  route: () => native.route?.() || '',
  diagnose: () => nativeReply(id => native.diagnose(id), 13_000, () => ({
    verdict: 'Kassa vaxtında cavab vermədi. Wi-Fi bağlantısını yoxlayın və ya kassadakı QR kodu yenidən skan edin.',
  })),
  update: () => native.checkUpdate?.(),
  pairCode: code => native.pairCode
    ? nativeReply(id => native.pairCode(id, code), 25_000, () => ({ ok: false, error: 'Kassa vaxtında tapılmadı. Wi-Fi-ı yoxlayıb yenidən yazın.' }))
    : Promise.resolve({ ok: false, error: 'Tətbiqi yeniləyin.' }),
} : {
  state: web.state,
  pair: text => { try { const p = JSON.parse(text); if (p.t !== 'possistem-waiter') throw 0; web.save({ paired: true, restaurant: p.n, platformAdminKey: p.ak || '' }); return { ok: true }; } catch { return { ok: false, error: 'Bu QR kod ofisiant tətbiqi üçün deyil.' }; } },
  unpair: () => { localStorage.clear(); },
  session: (token, user) => { const s = web.state(); s.session = token || ''; s.user = user || null; web.save(s); },
  call: async (path, body) => { try { const r = await fetch('/__bridge', { method: 'POST', body: JSON.stringify({ path, body, session: web.state().session }), signal: AbortSignal.timeout(['auth.phonePin', 'auth.phonePlatformPin'].includes(body?.method) ? 19_000 : 55_000) }); return await r.json(); } catch { return timeoutError(); } },
  notes: web.notes,
  seen: () => {},
  test: () => toast('Səs yoxlaması yalnız telefonda işləyir'),
  settings: () => {},
  bars: () => {},
  version: () => 'Brauzer önizləməsi',
  supportsUpdates: () => false,
  route: () => 'wifi',
  diagnose: async () => ({ verdict: 'Brauzer önizləməsi: yoxlama yalnız telefonda işləyir.', steps: [{ title: 'Wi-Fi', ok: true, detail: 'Önizləmə kompüterdə işləyir.' }, { title: 'İnternetlə kassa', ok: null, detail: 'Telefonda yoxlanılır.' }] }),
  update: () => toast('Yeniləmə yalnız telefonda yoxlanılır'),
  pairCode: async code => { try { return await (await fetch('/__paircode', { method: 'POST', body: JSON.stringify({ code }) })).json(); } catch { return { ok: false, error: 'Kassa tapılmadı.' }; } },
};

/* ---------------- state ---------------- */
const S = {
  view: 'boot', online: true, pin: '', code: '', codeError: '', codeBusy: false, platformLogin: false, scanFrom: 'pair', pinShake: false, loginError: '', loggingIn: false,
  myTables: JSON.parse(localStorage.getItem('ps-tables') || '[]'),
  perms: new Set(JSON.parse(localStorage.getItem('ps-perms') || '[]')),
  floor: { tables: [], areas: [] }, floorLoaded: false, area: 'all', filter: 'mine',
  cats: [], products: [], groups: new Map(), cat: null, q: '',
  table: null, tab: 'menu', bill: null, billLoading: false, sending: false, sendError: '',
  carts: {}, features: JSON.parse(localStorage.getItem('ps-features') || '{}'),
  notes: [], unread: 0, ready: new Set(), calls: new Map(), seq: -1,
  guests: [], seat: 0,
};
const can = p => S.perms.has(p);
// What a role can be granted at the till (İşçilər → Rollar), and what it opens in this app.
const PERMS = [['order.create', 'Sifariş yaratmaq və kassaya göndərmək'], ['order.kitchen.send', 'Telefondan birbaşa mətbəxə göndərmək'], ['order.serve', 'Hazır yeməyi servis etmək'], ['receipt.print', 'Hesabı kassada çap etmək'], ['order.void', 'Göndərilmiş məhsulu ləğv etmək'], ['order.transfer', 'Masanı köçürmək və birləşdirmək'],
  ['order.discount', 'Endirim etmək'], ['payment.take', 'Ödəniş almaq (nağd, kart)'], ['payment.split', 'Hesabı bölmək'], ['payment.refund', 'Nağd ödənişi geri qaytarmaq'], ['reports.view', 'Hesabatlara baxmaq'],
  ['reports.x', 'X hesabat'], ['cash.manage', 'Xərc, mədaxil, məxaric'], ['kds.operate', 'Mətbəxdə yeməyi hazır etmək'], ['users.manage', 'İşçiləri və PIN-ləri idarə etmək'], ['roles.manage', 'Səlahiyyət vermək']];
const ROLES = { administrator: 'Administrator', manager: 'Menecer', supervisor: 'Zal rəhbəri', cashier: 'Kassir', waiter: 'Ofisiant', kitchen: 'Mətbəx', storekeeper: 'Anbardar' };
const me = () => B.state().user || {};
const roleName = r => ROLES[r] || r || '';
// A till older than Restoran 1.10.39 has no guests, payment or reports for phones: the phone shows only what it can do.
const modern = () => !!me().role;
const cartKey = () => 'ps-carts:' + (me().id || '');
const saveCarts = () => { if (me().id) localStorage.setItem(cartKey(), JSON.stringify(S.carts)); };
const loadCarts = () => { S.carts = JSON.parse(localStorage.getItem(cartKey()) || '{}'); };
const deliveryKey = () => 'ps-deliveries:' + (me().id || '');
const deliveries = () => JSON.parse(localStorage.getItem(deliveryKey()) || '[]');
function rememberDelivery(row) {
  localStorage.setItem(deliveryKey(), JSON.stringify([row, ...deliveries().filter(r => r.id !== row.id)].slice(0, 20)));
}
const roleView = () => document.documentElement.dataset.labRole || (me().id === 'usr-admin' ? 'owner' : me().role);
const startView = () => kitchenOnly() ? 'kitchen' : ['cashier','manager','administrator','owner'].includes(roleView()) ? 'home' : 'floor';
const cart = () => (S.carts[S.table?.id] ||= { lines: [], note: '', pending: null });
const cartCount = () => cart().lines.reduce((a, l) => a + l.qty, 0);
const cartSum = () => cart().lines.reduce((a, l) => a + (l.unitPriceMinor + l.modifierPriceMinor) * l.qty, 0);

let sessionVersion = 0;
function returnToPin(message) {
  sessionVersion += 1;
  B.session('', null);
  S.pin = ''; S.platformLogin = false; S.loginError = message || '';
  S.homeStats = null; S.homeAlertCount = null; S.perms = new Set();
  localStorage.removeItem('ps-perms');
  closeSheet(); S.view = 'login'; render();
}
async function rpc(method, payload = {}, idempotencyKey) {
  const version = sessionVersion, active = !!B.state().session;
  const r = await B.call('/rpc', { method, payload, ...(idempotencyKey ? { idempotencyKey } : {}) });
  if (version !== sessionVersion) return { success: false, error: { code: 'E_STALE' } };
  const code = r?.error?.code;
  const offline = code === 'E_NETWORK' || code === 'E_KEY';
  if (S.online === offline) { S.online = !offline; if (S.online) setTimeout(retryQueued, 400); if (['floor','home','table'].includes(S.view)) render(); }
  if (active && (code === 'E_SESSION_ENDED' || (method === 'phone.me' && code === 'E_UNAUTHORIZED'))) {
    returnToPin('Kassa sessiyanı bağladı. Növbəyə davam etmək üçün PIN-i yazın.');
  }
  return r || { success: false, error: { message: 'Kassa cavab vermədi.' } };
}
const errText = r => {
  const m = r?.error?.message || 'Əməliyyat alınmadı.';
  if (/qiymət dəyişib/i.test(m)) return 'Qiymət kassada dəyişib. Menyu yeniləndi, səbəti yoxlayıb yenidən göndərin.';
  if (/kassa|till|gün/i.test(m) && /açıq|open/i.test(m)) return 'Kassada iş günü açılmayıb. Kassirə deyin.';
  return m;
};

/* ---------------- toast ---------------- */
let toastTimer;
function toast(text, bad = false, effect = false) {
  toastEl.innerHTML = icon(bad ? 'circle-alert' : 'circle-check', 'sm') + '<span>' + esc(text) + '</span>'
    + (effect && !matchMedia('(prefers-reduced-motion: reduce)').matches ? '<span class="ack-pixel" aria-hidden="true"></span>' : '');
  toastEl.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.className = bad ? 'bad' : ''; }, bad ? 4200 : 2600);
}

/* ---------------- render ---------------- */
function render() {
  const v = S.view;
  app.innerHTML = v === 'pair' ? vPair() : v === 'scan' ? vScan() : v === 'code' ? vCode() : v === 'login' ? vLogin() : v === 'floor' ? vFloor() : v === 'home' ? vRoleHome() : v === 'kitchen' ? vKitchen() : v === 'table' ? vTable() : '<div class="screen"></div>';
  if (v === 'scan') startScan();
  if (v === 'pair') $('.pair-visual img')?.addEventListener('error', e => { e.target.hidden = true; });
  for (const c of app.querySelectorAll('.tabs .chip[aria-pressed="true"]')) {
    const rail = c.parentElement;
    if (rail.scrollWidth > rail.clientWidth) rail.scrollLeft = Math.max(0, c.offsetLeft - 16);
  }
}

function vPair() {
  return `<main class="screen auth-screen"><div class="center pair-screen">
    ${brand('Restoran POS · Personal')}
    <div class="pair-visual"><img src="service-pass.webp" width="960" height="368" alt="Restoranın servis qapağı, çek və POS terminalı" fetchpriority="high"></div>
    <div class="lead"><h1>Telefonu kassaya qoşun</h1><p>İlk qoşulmadan sonra növbəyə 6 rəqəmli PIN ilə başlayın</p></div>
    <ol class="steps">
      <li><span class="n">${icon('settings')}</span><span>Kassada <b>Parametrlər → Personal telefonları</b> bölməsini açın</span></li>
      <li><span class="n">${icon('wifi')}</span><span>İlk qoşulmada telefonu kassa ilə <b>eyni Wi-Fi</b> şəbəkəsinə qoşun</span></li>
      <li><span class="n">${icon('scan-qr-code')}</span><span>Kassadakı <b>QR kodu</b> oxudun və ya altındakı <b>6 rəqəmi</b> yazın</span></li>
    </ol>
    ${S.pairError ? `<div class="note-err">${icon('circle-alert', 'sm')}<span>${esc(S.pairError)}</span></div>` : ''}
    <button class="btn btn-primary btn-block" data-act="scan">${icon('scan-qr-code')}QR kodu skan et</button>
    <button class="btn btn-ghost btn-block" data-act="code">${icon('keyboard')}Kodla qoşul · 6 rəqəm</button>
  </div></main>`;
}

function vScan() {
  return `<main class="screen"><header class="bar"><button class="icon-btn" data-act="pair-back" aria-label="Geri">${icon('chevron-left')}</button><div class="bar-title"><h1>QR kodu skan edin</h1><p>Kassadakı kodu çərçivəyə tutun</p></div></header>
  <div class="center scan-screen">
    <div class="camera"><video id="cam" playsinline muted></video><div class="frame" aria-hidden="true"><span></span><span></span><span></span><span></span></div></div>
    <p class="scan-help">${icon('info')} Kod oxunanda telefon avtomatik qoşulacaq</p>
    <button class="btn btn-ghost btn-block" data-act="code">${icon('keyboard')}QR oxunmur? Rəqəmləri yazın</button>
  </div></main>`;
}

function vCode() {
  const n = S.code.length, busy = S.codeBusy;
  const key = d => `<button class="key" data-act="code-key" data-d="${d}" ${busy ? 'disabled' : ''}>${d}</button>`;
  return `<main class="screen"><header class="bar"><button class="icon-btn" data-act="pair-back" aria-label="Geri">${icon('chevron-left')}</button><div class="bar-title"><h1>Kodla qoşulun</h1><p>Kassadakı 6 rəqəmi yazın</p></div></header>
  <div class="center pin-screen code-screen">
    <p class="scan-help">${icon('info')}<span>Kassada <b>Parametrlər → Personal telefonları</b>: QR kodun altındakı rəqəmlər. Telefon kassa ilə eyni Wi-Fi-da olmalıdır.</span></p>
    <div class="pin-dots code-digits${S.codeError ? ' shake' : ''}${busy ? ' busy' : ''}" role="status" aria-label="Kod: ${n} / 6">${Array.from({ length: 6 }, (_, i) => `<span class="${i < n ? 'on' : ''}">${i < n ? esc(S.code[i]) : ''}</span>`).join('')}</div>
    <div class="pin-msg" role="alert">${S.codeError ? icon('circle-alert', 'sm') + '<span>' + esc(S.codeError) + '</span>' : busy ? icon('refresh-cw', 'spin') + '<span>Kassa axtarılır…</span>' : ''}</div>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}<button class="key key-ghost" data-act="scan" aria-label="QR kodu skan et" ${busy ? 'disabled' : ''}>${icon('scan-qr-code')}</button>${key(0)}<button class="key key-ghost" data-act="code-del" ${busy || !n ? 'disabled' : ''} aria-label="Sil">${icon('delete')}</button></div>
  </div></main>`;
}
async function codeKey(d) {
  if (S.view !== 'code' || S.codeBusy) return;
  if (d === 'del') S.code = S.code.slice(0, -1); else if (S.code.length < 6) S.code += String(d);
  S.codeError = ''; navigator.vibrate?.(8); render();
  if (S.code.length < 6) return;
  S.codeBusy = true; render();
  const r = await B.pairCode(S.code);
  S.codeBusy = false;
  if (S.view !== 'code') return;
  if (r.ok && r.pairing) return paired(r.pairing);
  S.code = ''; S.codeError = r.error || 'Kassa tapılmadı.'; navigator.vibrate?.([30, 40, 30]); render();
}

function vLogin() {
  const st = B.state(), n = S.pin.length, busy = S.loggingIn;
  const platform = S.platformLogin;
  const length = platform ? 10 : 6;
  const needsPairing = platform && !st.platformAdminKey;
  const key = d => `<button class="key" data-act="pin" data-d="${d}" ${busy ? 'disabled' : ''}>${d}</button>`;
  return `<main class="screen auth-screen"><div class="center pin-screen">
    ${brand(st.restaurant || 'Restoran POS')}
    <div class="lead"><h1>${platform ? 'POSSİSTEM girişi' : 'Növbəyə giriş'}</h1><p>${platform ? 'Restoran POS-da istifadə etdiyiniz 10 rəqəmli PIN-i yazın.' : 'İşçi hesabınızın 6 rəqəmli PIN-ini yazın.'}</p></div>
    ${needsPairing ? `<p class="note-err">${icon('info', 'sm')} Super admin girişi üçün kassadakı Personal qoşulma QR kodunu yenidən skan edin.</p>` : `
    <div class="pin-dots ${platform ? 'platform' : ''}${S.pinShake ? ' shake' : ''}${busy ? ' busy' : ''}" role="status" aria-label="PIN: ${n} / ${length}">${Array.from({length}, (_, i) => `<span class="${i < n ? 'on' : ''}"></span>`).join('')}</div>
    <div class="pin-msg" role="alert">${S.loginError ? icon('circle-alert', 'sm') + '<span>' + esc(S.loginError) + '</span>' : busy ? icon('refresh-cw', 'spin') + '<span>Yoxlanılır…</span>' : ''}</div>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}<button class="key key-ghost" data-act="diag" aria-label="Bağlantını yoxla" ${busy ? 'disabled' : ''}>${icon(S.online ? 'wifi' : 'wifi-off')}</button>${key(0)}<button class="key key-ghost" data-act="pin-del" ${busy || !n ? 'disabled' : ''} aria-label="Sil">${icon('delete')}</button></div>`}
    <div class="pin-links">
      <button class="btn ${needsPairing ? 'btn-primary' : 'btn-ghost'} pin-mode" data-act="scan">${icon('scan-qr-code')}QR kodu yenidən skan et</button>
      <button class="btn btn-ghost pin-mode" data-act="pin-mode">${icon(platform ? 'user' : 'settings')}${platform ? 'İşçi girişinə qayıt' : 'POSSİSTEM girişi · 10 rəqəm'}</button>
    </div>
    ${S.online ? '' : `<button class="note-err as-btn" data-act="diag">${icon('wifi-off', 'sm')}<span>Kassaya qoşulmaq olmur. Səbəbini tapmaq üçün toxunun.</span></button>`}
  </div></main>`;
}

function isMine(t) { if (t.areaId === 'area-takeaway') return !!t.orderId && t.waiterName === B.state().user?.fullName; return S.myTables.length ? S.myTables.includes(t.id) : !!t.orderId && t.waiterName === B.state().user?.fullName; }
function tileState(t) {
  if (S.carts[t.id]?.pending) {
    const p = S.carts[t.id].pending;
    return { cls: 'call', text: p.blocked ? 'Müdaxilə lazımdır' : p.orderId ? 'Kassa qəbul etdi' : 'Növbədə', glyph: 'cloud-off' };
  }
  const call = S.calls.get(t.id);
  if (call === 'bill') return { cls: 'call', text: 'Hesab istəyir', glyph: 'receipt-text' };
  if (call) return { cls: 'call', text: 'Qonaq çağırır', glyph: 'concierge-bell' };
  if (!t.orderId) return { cls: 'free', text: 'Boş', glyph: '' };
  if (S.ready.has(t.id)) return { cls: 'ready', text: 'Yemək hazırdır', glyph: 'chef-hat' };
  if (t.billPrinted) return { cls: 'bill', text: 'Hesab verilib', glyph: 'receipt-text' };
  return { cls: 'busy', text: 'Dolu', glyph: '' };
}

function floorTile(t) {
  const status = tileState(t);
  const takeaway = t.areaId === 'area-takeaway';
  const occupied = !!t.orderId;
  const waiter = occupied ? String(t.waiterName || '').trim() : '';
  const seats = Number(t.seats) || 0;
  // Choose between the two group scenes consistently as the floor refreshes.
  const id = String(t.id);
  const alternate = id.charCodeAt(id.length - 1) % 3 === 0;
  const scene = seats > 5 ? 'long' : seats <= 2 ? 'round' : alternate ? 'square' : 'group';
  const visual = `tables/${occupied ? 'service' : 'set'}-${scene}.webp`;
  const people = takeaway ? 'Paket' : occupied ? `${t.guestCount || 1} qonaq` : `${t.seats || 0} yer`;
  return `<button class="tile table-card ${status.cls}" data-act="open" data-id="${esc(t.id)}">
    <span class="table-photo">
      ${takeaway ? icon('shopping-bag') : `<img src="${visual}" width="480" height="270" alt="" loading="lazy" decoding="async">`}
    </span>
    <span class="table-card-body">
      <span class="table-card-head">
        <span class="table-name">${esc(t.label)}</span>
        ${occupied ? `<span class="table-total num">${money(t.totalMinor)}</span>` : ''}
      </span>
      <span class="table-meta">
        <span>${people}</span>
        ${waiter ? `<span class="table-waiter" title="${esc(waiter)}">· ${esc(waiter)}</span>` : ''}
      </span>
      <span class="table-card-foot">
        <span class="table-status">${status.glyph ? icon(status.glyph) : '<i class="status-dot"></i>'}${status.text}</span>
        ${occupied && t.openedAt ? `<span class="table-time num">${mins(t.openedAt)}</span>` : ''}
      </span>
    </span>
  </button>`;
}

function vFloor() {
  const st = B.state(), tables = S.floor.tables.filter(t => !t.mergedIntoId);
  const areas = [...new Map(tables.map(t => [t.areaId, t.areaName])).entries()];
  const name = st.user?.fullName, role = roleName(st.user?.role);
  const inArea = tables.filter(t => S.area === 'all' || t.areaId === S.area);
  const buckets = { all: inArea, free: inArea.filter(t => !t.orderId), busy: inArea.filter(t => !!t.orderId), mine: inArea.filter(isMine) };
  const shown = buckets[S.filter];
  const byArea = areas.filter(([id]) => S.area === 'all' || id === S.area).map(([id, name]) => [name, shown.filter(t => t.areaId === id)]).filter(([, l]) => l.length);
  return `<main class="screen floor-screen">
    <header class="bar floor-bar">${brand(st.restaurant || 'Restoran POS')}<button class="connection" data-act="diag"><span class="dot ${S.online ? '' : 'off'}"></span>${S.online ? (B.route() === 'internet' ? 'İnternet' : 'Wi-Fi') : 'Bağlantı yoxdur'}</button></header>
    ${S.online ? '' : `<button class="offline" data-act="diag">${icon('wifi-off', 'sm')}Kassaya qoşulmaq olmur. Səbəbi üçün toxunun.</button>`}
    <div class="floor-content">
    <div class="floor-intro"><h1>Masalar</h1>${name ? `<span class="floor-user">${icon('user')}${esc(name)}${role ? ` · ${esc(role)}` : ''}</span>` : ''}</div>
    ${S.features.queue || canServe() ? `<section class="wf-floor-links" aria-label="Servis vəziyyəti">
      ${S.features.queue && can('order.create') ? workflowLink('order-queue', 'cloud-off', 'Sifariş növbəsi', waitingCount() ? waitingCount() + ' gözləyir' : 'Son təsdiqlər') : ''}
      ${canServe() ? workflowLink('service-ready', 'hand-platter', 'Hazır yeməklər', 'Servisə hazır olanlar') : ''}
    </section>` : ''}
    ${areas.length > 1 ? `<nav class="tabs area-tabs" aria-label="Zallar"><button class="chip" aria-pressed="${S.area === 'all'}" data-act="area" data-id="all">Bütün zallar</button>${areas.map(([id, n]) => `<button class="chip" aria-pressed="${S.area === id}" data-act="area" data-id="${esc(id)}">${esc(n)}</button>`).join('')}</nav>` : ''}
    <nav class="filters" aria-label="Masa süzgəci">${[['all', 'Hamısı'], ['free', 'Boş'], ['busy', 'Dolu'], ['mine', 'Mənim']].map(([k, n]) => `<button class="filter" aria-pressed="${S.filter === k}" data-act="filter" data-id="${k}"><span>${n}</span><b class="num">${buckets[k].length}</b></button>`).join('')}</nav>
    <div class="floor">${byArea.length ? byArea.map(([name, list]) => `<section class="area"><h2>${esc(name)} <span>${list.length} masa</span></h2><div class="grid">${list.map(floorTile).join('')}</div></section>`).join('')
      : empty('service-table', !S.floorLoaded ? S.online ? 'Masalar yüklənir…' : 'Bağlantı yoxdur' : tables.length ? 'Bu süzgəcdə masa yoxdur' : 'Masalar hələ əlavə edilməyib', S.floorLoaded && tables.length ? 'Başqa zal və ya süzgəc seçin' : '')}</div>
    </div>
    <nav class="dock" aria-label="Əsas menyu">
      <button class="dock-item current" aria-current="page" data-act="floor-home">${icon('layout-grid')}<span>Masalar</span></button>
      ${startView() === 'home' ? `<button class="dock-item" data-act="role-home">${icon('layout-grid')}<span>İş ekranı</span></button>` : ''}
      <button class="dock-item" data-act="notes" aria-label="Bildirişlər${S.unread ? `, ${S.unread} oxunmamış` : ''}">${icon(S.unread ? 'bell-ring' : 'bell')}<span>Bildirişlər</span>${S.unread ? `<span class="badge">${S.unread > 9 ? '9+' : S.unread}</span>` : ''}</button>
      ${canManage() ? `<button class="dock-item" data-act="manage">${icon('chart-column')}<span>İdarə</span></button>` : ''}
      <button class="dock-item" data-act="account" aria-label="Hesab və parametrlər">${icon('user')}<span>Profil</span></button>
      ${can('order.create') ? `<button class="btn btn-primary dock-package" data-act="takeaway" ${S.takeawayBusy ? 'disabled' : ''}>${icon('shopping-bag')}Paket</button>` : ''}
    </nav>
  </main>`;
}

function catList() {
  const used = new Set(S.products.map(p => p.categoryId));
  return S.cats.filter(c => used.has(c.id)).map(c => ({ ...c, label: c.parentId ? (S.cats.find(x => x.id === c.parentId)?.nameAz + ' · ' || '') + c.nameAz : c.nameAz }));
}
function shownProducts() {
  const q = S.q.trim().toLocaleLowerCase('az');
  if (q) return S.products.filter(p => p.nameAz.toLocaleLowerCase('az').includes(q));
  return S.products.filter(p => p.categoryId === S.cat);
}
const inCart = id => cart().lines.filter(l => l.productId === id).reduce((a, l) => a + l.qty, 0);

function vMenu() {
  const cats = catList();
  if (!cats.some(c => c.id === S.cat)) S.cat = cats[0]?.id ?? null;
  const list = shownProducts();
  const category = cats.find(c => c.id === S.cat);
  const heading = S.q ? 'Axtarış nəticələri' : category?.nameAz || 'Məhsullar';
  return `<div class="menu">
    <div class="search">${icon('search')}<input type="search" id="q" placeholder="Məhsul axtar" value="${esc(S.q)}" autocomplete="off" enterkeyhint="search" aria-label="Məhsul axtar">${S.q ? `<button class="icon-btn" data-act="clear-search" aria-label="Axtarışı təmizlə">${icon('x')}</button>` : ''}</div>
    ${modern() && (guestList().length || can('order.create')) ? `<nav class="tabs seat-tabs" aria-label="Kimin üçün">${guestList().length ? `<span class="seat-label">${icon('users', 'sm')}Kimə</span><button class="chip" aria-pressed="${!S.seat}" data-act="seat" data-id="0">Masaya</button>${guestList().map(g => `<button class="chip" aria-pressed="${S.seat === g.seat}" data-act="seat" data-id="${g.seat}"><span class="seat-n num">${g.seat}</span>${esc(g.name)}</button>`).join('')}` : ''}${can('order.create') ? `<button class="chip chip-add" data-act="guests">${icon('user-plus', 'sm')}${guestList().length ? 'Qonaqlar' : 'Qonaq əlavə et'}</button>` : ''}</nav>` : ''}
    ${S.q ? '' : `<nav class="tabs" aria-label="Kateqoriyalar">${cats.map(c => `<button class="chip" aria-pressed="${S.cat === c.id}" data-act="cat" data-id="${esc(c.id)}">${esc(c.label)}</button>`).join('')}</nav>`}
    <h2 class="menu-heading">${icon(S.q ? 'search' : 'hand-platter')}${esc(heading)} <span>${list.length} məhsul</span></h2>
    <ul class="products">${list.length ? list.map(p => { const n = inCart(p.id), off = !p.available || p.soldOut; return `<li class="prod ${off ? 'off' : ''}">
      <button class="p-main" data-act="product" data-id="${esc(p.id)}" ${off ? 'disabled' : ''}><span class="p-name">${esc(p.nameAz)}</span><span class="p-sub"><span class="p-price num">${money(p.priceMinor)}</span>${off ? '<span class="stop">Satışda yoxdur</span>' : ''}${S.q && p.categoryId ? `<span>${esc(S.cats.find(c => c.id === p.categoryId)?.nameAz || '')}</span>` : ''}</span></button>
      ${off ? '' : n && !hasGroups(p.id) ? `<span class="stepper"><button data-act="dec" data-id="${esc(p.id)}" aria-label="Azalt">${icon('minus', 'sm')}</button><b class="num">${n}</b><button data-act="inc" data-id="${esc(p.id)}" aria-label="Artır">${icon('plus', 'sm')}</button></span>` : `<button class="add" data-act="product" data-id="${esc(p.id)}" aria-label="${esc(p.nameAz)} əlavə et">${n ? `<b class="num">${n}</b>` : icon('plus')}</button>`}</li>`; }).join('')
      : `<li>${empty('search', S.menuAt ? 'Məhsul tapılmadı' : 'Menyu yüklənir…', S.q ? 'Başqa məhsul adı ilə axtarın' : '')}</li>`}</ul></div>`;
}
const hasGroups = id => (S.groups.get(id) || []).length > 0;

function vCart(side) {
  const c = cart();
  if (!c.lines.length) return empty('shopping-bag', 'Səbət boşdur', 'Menyudan məhsul seçin');
  return `<ul class="lines">${c.lines.map((l, i) => `<li class="line"><span class="l-name">${esc(l.name)}</span><span class="stepper quiet"><button data-act="line-dec" data-i="${i}" aria-label="Azalt">${icon(l.qty > 1 ? 'minus' : 'trash-2', 'sm')}</button><b class="num">${l.qty}</b><button data-act="line-inc" data-i="${i}" aria-label="Artır">${icon('plus', 'sm')}</button></span>
    <span class="l-sub">${l.seat ? `<b class="who">${esc(guestName(l.seat))}</b> · ` : ''}${l.modNames.length ? esc(l.modNames.join(', ')) + ' · ' : ''}<span class="num">${money((l.unitPriceMinor + l.modifierPriceMinor) * l.qty)}</span></span>
    <span class="l-tools"><button class="l-note" data-act="line-note" data-i="${i}">${icon('message-square-text', 'sm')}${l.note ? esc(l.note) : 'Qeyd'}</button>${modern() ? `<button class="l-hold" aria-pressed="${!!l.hold}" data-act="line-hold" data-i="${i}">${icon(l.hold ? 'pause' : 'clock', 'sm')}${l.hold ? 'Sonra göndəriləcək' : 'Sonra göndər'}</button>` : ''}</span></li>`).join('')}</ul>
    ${c.queued ? `<div class="hint">${icon('cloud-off', 'sm')}<span>Bağlantı yoxdur. Sifariş telefonda saxlanıb, bağlantı gələn kimi özü göndəriləcək.</span></div>` : ''}
    <h4>Sifariş qeydi</h4><textarea id="order-note" rows="2" ${c.pending ? 'readonly' : ''} placeholder="Məs.: uşaq üçün, tez gətirin">${esc(c.note)}</textarea>
    ${S.sendError && !c.queued ? `<div class="note-err">${icon('circle-alert', 'sm')}<span>${esc(S.sendError)}</span></div>` : ''}`;
}

function vBill() {
  const b = S.bill;
  if (!S.table?.orderId) return empty('receipt-text', 'Açıq hesab yoxdur', 'İlk sifariş kassaya çatanda hesab açılacaq');
  if (!b) return `<div class="empty">${icon('refresh-cw', 'spin')}<b>Hesab yüklənir…</b></div>`;
  const label = { draft: 'Kassada · mətbəx gözləyir', sent: 'Mətbəxdə', ready: 'Hazırdır', served: 'Verilib', held: 'Gözləyir' };
  const items = (b.items || []).filter(i => i.status !== 'voided');
  const left = (b.totalMinor || 0) - (b.paidMinor || 0);
  // 2026-11-26 owner: deleting or reducing a sent line happens at the till only.
  const voidable = () => false;
  const fire = i => i.held && can('order.create') && can('order.kitchen.send');
  return `${modern() ? vGuests() : ''}<ul class="lines">${items.map(i => `<li class="line"><span class="l-name">${i.quantity > 1 ? `<span class="num">${i.quantity}×</span> ` : ''}${esc(i.name)}</span><span class="l-price num">${money(i.lineTotalMinor)}</span>
      <span class="l-sub l-state"><span class="st ${esc(i.held ? 'draft' : i.status)}">${i.status === 'ready' ? icon('chef-hat', 'sm') : i.held ? icon('pause', 'sm') : ''}${label[i.held ? 'held' : i.status] || esc(i.status)}</span>${i.seat ? `<b class="who">${esc(guestName(i.seat))}</b>` : ''}${esc([(i.modifiers || []).map(m => m.name || m.nameSnapshot).join(', '), String(i.note || '').replace(/^(Ofisiant|QR):\s*(·\s*)?/, '').trim()].filter(Boolean).join(' · '))}</span>${fire(i) ? `<button class="l-void l-fire" data-act="fire" data-id="${esc(i.id)}">${icon('send', 'sm')}İndi göndər</button>` : voidable(i) ? `<button class="l-void" data-act="void" data-id="${esc(i.id)}">${icon('x', 'sm')}Ləğv</button>` : ''}</li>`).join('')}</ul>
    <div class="totals">
      <div><span>Məhsullar</span><span class="num">${money(b.subtotalMinor)}</span></div>
      ${b.discountMinor ? `<div><span>Endirim</span><span class="num">−${money(b.discountMinor)}</span></div>` : ''}
      ${b.serviceMinor ? `<div><span>Xidmət haqqı</span><span class="num">${money(b.serviceMinor)}</span></div>` : ''}
      ${b.paidMinor ? `<div><span>Ödənilib</span><span class="num">${money(b.paidMinor)}</span></div>` : ''}
      <div class="grand"><span>${b.paidMinor ? 'Qalıq' : 'Cəmi'}</span><span class="num">${money(b.paidMinor ? left : b.totalMinor)}</span></div>
    </div>
    <div class="bill-actions">
      ${modern() && can('payment.take') ? `<button class="btn btn-primary btn-block" data-act="pay">${icon('banknote')}Ödəniş al · <span class="num">${money(left)}</span></button>` : ''}
      ${modern() && !can('payment.take') ? `<button class="btn btn-primary btn-block" data-act="pay-ask">${icon('hand-coins')}Kassirdən ödəniş istə</button>` : ''}
      ${can('receipt.print') ? `<button class="btn ${modern() ? 'btn-quiet' : 'btn-primary'} btn-block" data-act="print-bill" ${S.printing ? 'disabled' : ''}>${icon('receipt-text')}${S.table.billPrinted ? 'Hesabı yenidən çap et' : 'Hesabı kassada çap et'}</button>` : ''}
      ${modern() ? `<div class="bill-tools">
        ${can('payment.split') ? `<button class="btn btn-quiet" data-act="split">${icon('split')}Hesabı böl</button>` : ''}
        ${can('order.discount') || can('order.create') ? `<button class="btn btn-quiet" data-act="discount">${icon('percent')}Endirim</button>` : ''}
        ${can('order.transfer') ? `<button class="btn btn-quiet" data-act="transfer">${icon('layout-grid')}Köçür</button><button class="btn btn-quiet" data-act="merge">${icon('combine')}Birləşdir</button>` : ''}
      </div>` : can('order.transfer') ? `<button class="btn btn-quiet btn-block" data-act="transfer">${icon('layout-grid')}Masanı köçür</button>` : ''}
    </div>
    ${modern() && can('payment.take') ? '' : `<div class="hint">${icon('info', 'sm')}<span>${can('receipt.print') ? 'Hesab kassanın printerində çap olunur, ödənişi kassir alır.' : 'Ödənişi kassir alır. Hesabı kassirdən çap etməsini xahiş edin.'}</span></div>`}`;
}

function cartSendButtons(count) {
  const disabled = !count || S.sending ? 'disabled' : '';
  const pending = cart().pending;
  const kitchen = can('order.kitchen.send') && (!pending || pending.destination === 'kitchen');
  return `<div class="cart-send-actions"><button class="btn btn-primary" data-act="send" ${disabled}>${S.sending ? icon('refresh-cw', 'spin') + 'Göndərilir' : icon('send') + 'Kassaya göndər'}</button>
    ${kitchen ? `<button class="btn btn-quiet" data-act="send-kitchen" ${disabled}>${icon('chef-hat')}Mətbəxə göndər</button>` : ''}</div>`;
}

function vTable() {
  const t = S.table, n = cartCount();
  const sendBtn = cartSendButtons(n);
  return `<main class="screen table-screen">
    <header class="bar"><button class="icon-btn" data-act="back" aria-label="Masalara qayıt">${icon('chevron-left')}</button>
      <div class="bar-title"><h1>${esc(t.label)}</h1><p>${esc(t.areaName)} · ${t.orderId ? `<span class="num">${money(t.totalMinor)}</span> · ${mins(t.openedAt)}` : 'Boş masa'}</p></div>
      <button class="icon-btn" data-act="refresh" aria-label="Yenilə">${icon('refresh-cw')}</button></header>
    ${S.online ? '' : `<button class="offline" data-act="diag">${icon('wifi-off')}Kassaya qoşulmaq olmur</button>`}
    <div class="order">
      <div class="order-main">
        <div class="seg phone" role="group" aria-label="Masa bölmələri"><button aria-pressed="${S.tab === 'menu'}" data-act="tab" data-id="menu">${icon('utensils-crossed')}Menyu</button><button aria-pressed="${S.tab === 'bill'}" data-act="tab" data-id="bill">${icon('receipt-text')}Hesab</button></div>
        ${S.tab === 'bill' ? `<div class="panel phone">${vBill()}</div>` : ''}
        <div class="${S.tab === 'bill' ? 'menu-desktop' : ''}">${vMenu()}</div>
      </div>
      <aside class="side" aria-label="Sifariş">
        <div class="seg" role="group" aria-label="Sifariş bölmələri"><button aria-pressed="${S.sideTab !== 'bill'}" data-act="side" data-id="cart">Yeni sifariş${n ? ` <span class="num">(${n})</span>` : ''}</button><button aria-pressed="${S.sideTab === 'bill'}" data-act="side" data-id="bill">Hesab</button></div>
        <div class="panel">${S.sideTab === 'bill' ? vBill() : vCart(true)}</div>
        ${S.sideTab === 'bill' ? '' : `<div class="side-foot"><div class="side-total"><span>Cəmi</span><span class="num">${money(cartSum())}</span></div>${sendBtn}</div>`}
      </aside>
    </div>
    ${n ? `<div class="cartbar"><button class="sum" data-act="cart">${icon('shopping-bag')}<span><b class="num">${money(cartSum())}</b><span>${n} məhsul · səbət</span></span></button>${sendBtn}</div>` : ''}
  </main>`;
}

/* ---------------- sheets ---------------- */
function sheet(html, onClose) {
  const opening = !sheetRoot.firstElementChild;
  if (opening) S.sheetTrigger = document.activeElement;
  sheetRoot.innerHTML = `<div class="scrim" data-act="close-sheet"><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">${html}</section></div>`;
  S.sheetClose = onClose;
  app.inert = true;
  const f = sheetRoot.querySelector('.sheet');
  f.tabIndex = -1; f.focus({ preventScroll: true });
  if (opening) history.pushState({ sheet: 1 }, '');
}
function closeSheet(fromHistory) {
  if (!sheetRoot.innerHTML) return;
  const panel = S.workflowPanel;
  sheetRoot.innerHTML = ''; app.inert = false; S.workflowPanel = '';
  S.sheetTrigger?.focus({ preventScroll: true }); S.sheetTrigger = null;
  S.sheetClose?.(); S.sheetClose = null; S.pick = null;
  if (panel && ['floor','home'].includes(S.view)) render();
  if (!fromHistory && history.state?.sheet) { S.skipPop = true; history.back(); }
}

function productSheet(p) {
  const groups = S.groups.get(p.id) || [];
  S.pick = { p, groups, sel: new Map(groups.map(g => [g.id, new Set((g.modifiers || []).filter(m => m.isDefault).map(m => m.id))])), qty: 1, note: '' };
  drawPick();
}
function pickTotals() {
  const k = S.pick; let delta = 0; const names = [], ids = [];
  for (const g of k.groups) for (const m of g.modifiers || []) if (k.sel.get(g.id).has(m.id)) { delta += m.priceDeltaMinor || 0; names.push(m.nameAz); ids.push(m.id); }
  const missing = k.groups.filter(g => k.sel.get(g.id).size < Math.max(g.minSelect || 0, g.required ? 1 : 0));
  return { delta, names, ids, missing };
}
function drawPick() {
  const k = S.pick, { p } = k, t = pickTotals();
  const html = `<header class="sheet-head"><div class="grow"><h2 id="sheet-title">${esc(p.nameAz)}</h2><p class="num">${money(p.priceMinor)}</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body">${k.groups.map(g => { const multi = (g.maxSelect || 1) > 1, need = Math.max(g.minSelect || 0, g.required ? 1 : 0); return `<div class="group" role="${multi ? 'group' : 'radiogroup'}" aria-label="${esc(g.nameAz)}"><h3>${esc(g.nameAz)}<small class="${need && k.sel.get(g.id).size < need ? 'need' : ''}">${need ? 'mütləq seçin' : multi ? 'ən çox ' + g.maxSelect : 'istəyə görə'}</small></h3><div class="opts">${(g.modifiers || []).filter(m => m.available !== 0).map(m => `<button class="opt ${multi ? '' : 'radio'}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="${k.sel.get(g.id).has(m.id)}" data-act="opt" data-g="${esc(g.id)}" data-id="${esc(m.id)}"><span class="box">${icon('check', 'sm')}</span><span>${esc(m.nameAz)}</span>${m.priceDeltaMinor ? `<em class="num">${m.priceDeltaMinor > 0 ? '+' : '−'}${money(Math.abs(m.priceDeltaMinor))}</em>` : ''}</button>`).join('')}</div></div>`; }).join('')}
      <div class="group"><h3>Qeyd</h3><textarea id="pick-note" rows="2" placeholder="Məs.: soğansız, sousu ayrı">${esc(k.note)}</textarea></div>
      <div class="qty-row"><b>Say</b><span class="stepper quiet"><button data-act="pick-dec" aria-label="Azalt">${icon('minus', 'sm')}</button><b class="num">${k.qty}</b><button data-act="pick-inc" aria-label="Artır">${icon('plus', 'sm')}</button></span></div></div>
    <footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="pick-add" ${t.missing.length ? 'disabled' : ''}>${t.missing.length ? 'Seçin: ' + esc(t.missing[0].nameAz) : `Əlavə et · <span class="num">${money((p.priceMinor + t.delta) * k.qty)}</span>`}</button></footer>`;
  if (sheetRoot.innerHTML) { sheetRoot.querySelector('.sheet').innerHTML = html; } else sheet(html);
}

function addLine(p, qty, ids, names, delta, note) {
  const seat = S.seat || 0, c = cart();
  if (c.pending) return;
  const key = p.id + '|' + ids.slice().sort().join(',') + '|' + note + '|' + seat;
  const same = c.lines.find(l => l.key === key && !l.hold);
  if (same) same.qty = Math.min(20, same.qty + qty);
  else c.lines.push({ key, productId: p.id, name: p.nameAz, qty: Math.min(20, qty), modifiers: ids, modNames: names, unitPriceMinor: p.priceMinor, modifierPriceMinor: delta, note, seat });
  S.sendError = ''; saveCarts();
}

function cartSheet() {
  sheet(`<header class="sheet-head"><div class="grow"><h2 id="sheet-title">Səbət · ${esc(S.table.label)}</h2><p><span class="num">${cartCount()}</span> məhsul</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body" id="cart-body">${vCart()}</div>
    <footer class="sheet-foot"><div class="grow"><b class="num foot-sum">${money(cartSum())}</b></div>${cartSendButtons(cartCount())}</footer>`);
}
function refreshCartSheet() {
  const body = $('#cart-body');
  if (!body) return;
  if (!cart().lines.length) return closeSheet();
  body.innerHTML = vCart();
  sheetRoot.querySelector('.sheet-head p').innerHTML = `<span class="num">${cartCount()}</span> məhsul`;
  sheetRoot.querySelector('.sheet-foot b').textContent = money(cartSum());
  sheetRoot.querySelector('.cart-send-actions').outerHTML = cartSendButtons(cartCount());
}

function noteSheet(i) {
  const l = cart().lines[i];
  sheet(`<header class="sheet-head"><div class="grow"><h2 id="sheet-title">Qeyd</h2><p>${esc(l.name)}</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body"><textarea id="line-note" rows="3" maxlength="200" placeholder="Məs.: soğansız, acısız">${esc(l.note)}</textarea></div>
    <footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="line-note-save" data-i="${i}">Yadda saxla</button></footer>`);
  setTimeout(() => $('#line-note')?.focus(), 60);
}

function voidSheet(item) {
  S.voidItem = { item, qty: item.quantity, reason: '' };
  const draw = () => { const v = S.voidItem; sheetRoot.querySelector('.sheet') ? sheetRoot.querySelector('.sheet').innerHTML = html() : sheet(html()); };
  const reasons = ['Qonaq imtina etdi', 'Səhv sifariş', 'Çox gecikdi', 'Məhsul bitib'];
  const html = () => { const v = S.voidItem; return `<header class="sheet-head"><div class="grow"><h2 id="sheet-title">Ləğv: ${esc(item.name)}</h2><p>Mətbəxə «LƏĞV» çeki gedəcək</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body">${item.quantity > 1 ? `<div class="qty-row"><b>Neçəsi ləğv olunsun?</b><span class="stepper quiet"><button data-act="void-dec" aria-label="Azalt">${icon('minus', 'sm')}</button><b class="num">${v.qty}</b><button data-act="void-inc" aria-label="Artır">${icon('plus', 'sm')}</button></span></div>` : ''}
      <div class="group"><h3>Səbəb</h3><div class="opts">${reasons.map(r => `<button class="opt radio" role="radio" aria-checked="${v.reason === r}" data-act="void-reason" data-r="${esc(r)}"><span class="box">${icon('check', 'sm')}</span><span>${r}</span></button>`).join('')}</div></div></div>
    <footer class="sheet-foot"><button class="btn btn-danger btn-block" data-act="void-go" ${v.reason ? '' : 'disabled'}>${icon('x')}Ləğv et${v.qty > 1 ? ' · ' + v.qty + ' ədəd' : ''}</button></footer>`; };
  S.voidDraw = draw; draw();
}
function transferSheet() {
  const free = S.floor.tables.filter(t => !t.orderId && !t.mergedIntoId && t.id !== S.table.id);
  sheet(`<header class="sheet-head"><div class="grow"><h2 id="sheet-title">${esc(S.table.label)} → hansı masaya?</h2><p>Hesab və sifarişlər yeni masaya keçir</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body">${free.length ? `<div class="grid">${free.map(t => `<button class="tile" data-act="transfer-go" data-id="${esc(t.id)}"><span class="t-head"><span class="t-label">${esc(t.label)}</span></span><span class="t-state">${icon('armchair', 'sm')}${esc(t.areaName)} · ${t.seats} yer</span></button>`).join('')}</div>` : `<div class="empty">${icon('layout-grid')}<b>Boş masa yoxdur</b></div>`}</div>`);
}
function notesSheet() {
  S.notes = B.notes(); S.unread = 0; B.seen();
  const ic = { ready: 'chef-hat', call: 'hand', qr: 'qr-code', bill: 'receipt-text', paid: 'circle-check' };
  sheet(`<header class="sheet-head"><div class="grow"><h2 id="sheet-title">Bildirişlər</h2><p>Son 50 bildiriş</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body">${S.notes.length ? `<ul class="notes">${S.notes.map(n => `<li><button data-act="note-open" data-id="${esc(n.tableId || '')}"><span class="ic ${esc(n.kind)}">${icon(ic[n.kind] || 'bell')}</span><span><b>${esc(n.title)}</b><span>${esc(n.body)}</span><br><time>${ago(n.at)}</time></span></button></li>`).join('')}</ul>`
      : `<div class="empty">${icon('bell')}<b>Hələ bildiriş yoxdur</b><span>Yemək hazır olanda, qonaq çağıranda, hesab istəyəndə və ya ödəyəndə burada görünəcək.</span></div>`}</div>`, () => render());
}

function accountSheet() {
  const st = B.state();
  sheet(`<header class="sheet-head"><div class="grow"><h2 id="sheet-title">${esc(st.user?.fullName || '')}</h2><p>${esc([roleName(st.user?.role), st.restaurant, 'versiya ' + B.version()].filter(Boolean).join(' · '))}</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body">${modern() ? `<div id="my-day" class="stats"><div><span>Mənim bu günüm</span><b>…</b></div></div>` : ''}
      <div><h4>Səlahiyyətləriniz · rol dəyişəndə özü yenilənir</h4>
      <ul class="perms">${PERMS.map(([k, n]) => `<li class="${can(k) ? 'on' : ''}">${icon(can(k) ? 'circle-check' : 'x', 'sm')}<span>${n}</span></li>`).join('')}</ul></div>
      <div class="menu-list">
      <button data-act="diag">${icon('wifi')}<span>Bağlantını yoxla<small>${B.route() === 'internet' ? 'İndi internetlə işləyir (Wi-Fi alınmır)' : 'Wi-Fi və internet yolunu addım-addım yoxlayır'}</small></span></button>
      ${B.supportsUpdates() ? `<button data-act="check-update">${icon('download')}<span>Tətbiqi yenilə<small>Versiya ${esc(B.version())} · yenisi varsa yükləyib quraşdırır</small></span></button>` : ''}
      <button data-act="test-alert">${icon('bell-ring')}<span>Bildirişi yoxla<small>Səs və vibrasiya ilə nümunə bildiriş</small></span></button>
      <button data-act="notif-settings">${icon('settings')}<span>Bildiriş parametrləri<small>Səs, kilid ekranı, batareya</small></span></button>
      <button data-act="logout">${icon('log-out')}<span>Növbəni bitir<small>Çıxış edin, başqa işçi öz PIN-i ilə girə bilər. Telefon kassaya qoşulu qalır</small></span></button>
    </div></div>`);
  if (modern()) myDay();
}

function adminSheet() {
  const st = B.state();
  sheet(`<header class="sheet-head"><div class="grow"><h2 id="sheet-title">Super admin</h2><p>${esc(st.restaurant || 'Restoran')} · versiya ${esc(B.version())}${B.route() === 'internet' ? ' · internetlə' : ''}</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body"><div class="menu-list">
      <button data-act="admin-switch">${icon('scan-qr-code')}<span>Başqa restorana qoşul<small>Bu restorandan çıxır və yeni restoranın kassasındakı QR kodu skan edirsiniz</small></span></button>
      <button class="red" data-act="admin-unpair">${icon('log-out')}<span>Restorandan çıxış<small>Telefon bu kassadan ayrılır, bildirişlər dayanır. Yenidən QR kodla qoşulur</small></span></button>
      <button data-act="diag">${icon('wifi')}<span>Bağlantını yoxla<small>Wi-Fi və internet yolunu addım-addım yoxlayır</small></span></button>
      ${B.supportsUpdates() ? `<button data-act="check-update">${icon('download')}<span>Tətbiqi yenilə<small>Versiya ${esc(B.version())}</small></span></button>` : ''}
    </div>${logins().length ? `<div><h4>Bu telefonda son girişlər</h4><ul class="notes">${logins().map(x => `<li><button tabindex="-1"><span class="ic">${icon('user')}</span><span><b>${esc(x.name)}</b><span>${esc(roleName(x.role))}${x.out ? ' · çıxdı' : ''}</span><time>${new Date(x.at).toLocaleString('az', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</time></span></button></li>`).join('')}</ul></div>` : ''}</div>`);
}
async function leaveRestaurant() { // the till keeps nothing per phone besides its PIN lockout; the session dies with the pairing
  closeSheet(); if (B.state().session) await rpc('auth.logout'); B.unpair();
  S.pin = ''; S.loginError = ''; S.platformLogin = false; S.myTables = []; S.perms = new Set(); S.carts = {}; S.calls.clear(); S.ready.clear();
  S.features = {};
  for (const key of Object.keys(localStorage)) {
    if (key === 'ps-carts' || key.startsWith('ps-carts:') || key.startsWith('ps-deliveries:') || key.startsWith('ps-refund:') || key.startsWith('ps-receipt-copy:') ||
        ['ps-tables','ps-perms','ps-logins','ps-features'].includes(key)) localStorage.removeItem(key);
  }
}

/* ---------------- guests, payment, split, discount, merge, report (Restoran 1.10.39+) ---------------- */
const guestList = () => S.table?.orderId ? S.guests : (S.table ? cart().guests || [] : []);
const guestName = seat => guestList().find(g => g.seat === seat)?.name || 'Qonaq ' + seat;
const toMinor = v => { const n = Number(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const plain = m => (Math.round(m) / 100).toFixed(2);
const head = (title, sub) => `<header class="sheet-head"><div class="grow"><h2 id="sheet-title">${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ''}</div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>`;
const redraw = html => { const f = sheetRoot.querySelector('.sheet'); if (f) f.innerHTML = html; else sheet(html); };

function vGuests() {
  const list = guestList();
  if (!list.length) return '';
  return `<div class="guests"><span class="seat-label">${icon('users', 'sm')}${list.length} qonaq</span>${list.map(g => `<span class="guest">${esc(g.name)}</span>`).join('')}${can('order.create') ? `<button class="btn-ghost guest-edit" data-act="guests">Dəyiş</button>` : ''}</div>`;
}

/* Guests: name and surname (phone if the guest wants a call back). Seat n on an item = guest n. */
function guestsSheet() {
  S.gEdit = guestList().map(g => ({ name: g.name, phone: g.phone || '' }));
  if (!S.gEdit.length) S.gEdit.push({ name: '', phone: '' });
  drawGuests();
}
function readGuests() { for (const [i, g] of S.gEdit.entries()) { g.name = $('#g-name-' + i)?.value ?? g.name; g.phone = $('#g-phone-' + i)?.value ?? g.phone; } }
function drawGuests() {
  redraw(`${head('Qonaqlar · ' + S.table.label, 'Məhsulu kimin üçün əlavə etdiyinizi seçə və hesabı qonaqlara görə bölə bilərsiniz')}
    <div class="sheet-body"><ol class="guest-rows">${S.gEdit.map((g, i) => `<li><span class="seat-n num">${i + 1}</span>
      <input class="field" id="g-name-${i}" value="${esc(g.name)}" placeholder="Ad soyad" autocomplete="off" maxlength="80" aria-label="Qonaq ${i + 1}: ad soyad">
      <input class="field" id="g-phone-${i}" value="${esc(g.phone)}" placeholder="Telefon (istəyə görə)" inputmode="tel" autocomplete="off" maxlength="30" aria-label="Qonaq ${i + 1}: telefon">
      <button class="icon-btn" data-act="g-del" data-i="${i}" aria-label="Qonaq ${i + 1}-i sil">${icon('trash-2', 'sm')}</button></li>`).join('')}</ol>
      ${S.gEdit.length < 30 ? `<button class="btn btn-quiet btn-block" data-act="g-add">${icon('user-plus')}Qonaq əlavə et</button>` : ''}</div>
    <footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="g-save" ${S.gBusy ? 'disabled' : ''}>Yadda saxla</button></footer>`);
}
async function saveGuestList() {
  readGuests();
  const list = S.gEdit.map(g => ({ name: g.name.trim(), phone: g.phone.trim() })).filter(g => g.name || g.phone);
  if (list.some(g => !g.name)) return toast('Hər qonağın adını yazın', true);
  if (!S.table.orderId) { // no bill yet: kept with the cart, saved with the first order
    cart().guests = list.map((g, i) => ({ seat: i + 1, ...g })); saveCarts();
  } else {
    S.gBusy = true; drawGuests();
    const r = await rpc('phone.guestsSave', { orderId: S.table.orderId, guests: list }); S.gBusy = false;
    if (!r.success) { drawGuests(); return toast(errText(r), true); }
    S.guests = r.data.guests;
  }
  if (S.seat > list.length) S.seat = 0;
  closeSheet(); render(); toast(list.length ? list.length + ' qonaq yadda saxlanıldı' : 'Qonaqlar silindi');
}

/* Payment on the phone: cash with change, or card the guest already paid on the bank terminal. */
async function paySheet(partId) {
  S.pay = { key: uuid(), method: 'cash', amount: '', given: '', part: partId || null, data: null, busy: false };
  redraw(`${head('Ödəniş · ' + S.table.label, 'Yüklənir…')}<div class="sheet-body"><div class="empty">${icon('refresh-cw', 'spin')}<b>Hesab yüklənir</b></div></div>`);
  const r = await rpc('payments.list', { orderId: S.table.orderId });
  if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  S.pay.data = r.data;
  const open = payParts();
  if (open.length && !open.some(x => x.id === S.pay.part)) S.pay.part = open[0].id;
  S.pay.amount = plain(payDue()); drawPay();
}
const payParts = () => (S.pay?.data?.split?.parts || []).filter(x => (x.amountMinor || 0) > (x.paidMinor || 0));
const payDue = () => { const part = payParts().find(x => x.id === S.pay.part); return part ? part.amountMinor - (part.paidMinor || 0) : S.pay.data?.outstandingMinor || 0; };
function payNumbers() {
  const amount = toMinor(S.pay.amount), given = S.pay.method === 'cash' ? (toMinor(S.pay.given) || amount) : amount;
  return { amount, given, change: Math.max(0, given - amount), short: S.pay.method === 'cash' && given < amount };
}
function drawPay() {
  const k = S.pay, due = payDue(), n = payNumbers(), parts = payParts();
  const quick = [...new Set([n.amount, ...[5, 10, 20, 50, 100].map(x => Math.ceil(n.amount / (x * 100)) * x * 100)])].filter(x => x >= n.amount && x > 0).slice(0, 4);
  redraw(`${head('Ödəniş · ' + S.table.label, `Qalıq <span class="num">${money(k.data.outstandingMinor)}</span>`)}
    <div class="sheet-body">
      ${parts.length ? `<div class="group"><h3>Hansı hissə<small>hesab bölünüb</small></h3><div class="opts">${parts.map(x => `<button class="opt radio" role="radio" aria-checked="${k.part === x.id}" data-act="pay-part" data-id="${esc(x.id)}"><span class="box">${icon('check', 'sm')}</span><span>${esc(x.label)}</span><em class="num">${money(x.amountMinor - (x.paidMinor || 0))}</em></button>`).join('')}</div></div>` : ''}
      <div class="seg seg-flat" role="group" aria-label="Ödəniş üsulu"><button aria-pressed="${k.method === 'cash'}" data-act="pay-method" data-id="cash">${icon('banknote')}Nağd</button><button aria-pressed="${k.method === 'card'}" data-act="pay-method" data-id="card">${icon('credit-card')}Kart</button></div>
      <label class="money-field"><span>Məbləğ</span><input class="field num" id="pay-amount" inputmode="decimal" value="${esc(k.amount)}" autocomplete="off"><em>₼</em></label>
      ${k.method === 'cash' ? `<label class="money-field"><span>Qonaq verdi</span><input class="field num" id="pay-given" inputmode="decimal" value="${esc(k.given)}" placeholder="${plain(n.amount)}" autocomplete="off"><em>₼</em></label>
        <div class="quick">${quick.map(x => `<button class="chip num" data-act="pay-given" data-v="${plain(x)}">${plain(x)}</button>`).join('')}</div>
        <div class="change"><span>Qaytarılacaq</span><b class="num" id="pay-change">${money(n.change)}</b></div>`
      : `<div class="hint">${icon('credit-card', 'sm')}<span>Qonaq bank terminalında ödəyəndən və çek çıxandan sonra təsdiqləyin.</span></div>`}
      ${n.amount > due ? `<div class="note-err">${icon('circle-alert', 'sm')}<span>Məbləğ qalıqdan çoxdur (${money(due)}).</span></div>` : ''}
    </div>
    <footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="pay-go" id="pay-go" ${k.busy || !n.amount || n.short || n.amount > due ? 'disabled' : ''}>${payLabel(n)}</button></footer>`);
}
const payLabel = n => S.pay.busy ? icon('refresh-cw', 'spin') + 'Qəbul edilir' : (S.pay.method === 'cash' ? 'Nağd qəbul et · ' : 'Kartla ödənildi · ') + `<span class="num">${money(n.amount)}</span>`;
function payRefresh() { // typing: only the figures change, the field keeps focus
  const n = payNumbers(), due = payDue(), go = $('#pay-go');
  if ($('#pay-change')) $('#pay-change').textContent = money(n.change);
  if (go) { go.disabled = S.pay.busy || !n.amount || n.short || n.amount > due; go.innerHTML = payLabel(n); }
}
async function payGo() {
  const k = S.pay, n = payNumbers(); if (k.busy) return;
  k.busy = true; payRefresh();
  const body = { orderId: S.table.orderId, amountMinor: n.amount, ...(k.part ? { splitPartId: k.part } : {}) };
  const r = k.method === 'cash' ? await rpc('payments.createCash', { ...body, tenderedMinor: n.given }, k.key) : await rpc('payments.createCard', body, k.key);
  k.busy = false;
  if (!r.success) { if (r.error?.code !== 'E_NETWORK') k.key = uuid(); payRefresh(); return toast(errText(r), true); }
  const status = r.data.payment?.status;
  if (k.method === 'card' && status !== 'approved') { k.key = uuid(); payRefresh(); return toast(status === 'declined' ? 'Kart rədd edildi' : 'Kart ödənişi təsdiqlənmədi. Kassada yoxlayın', true); }
  const closed = r.data.order?.status === 'closed';
  navigator.vibrate?.(40);
  toast(r.data.changeMinor > 0 ? 'Qaytarın: ' + money(r.data.changeMinor) : closed ? S.table.label + ' ödənildi, masa boşaldı' : 'Ödəniş qəbul edildi');
  await loadFloor();
  if (closed) { closeSheet(); S.view = S.returnView || 'floor'; S.table = null; S.bill = null; window.scrollTo(0, 0); return render(); }
  S.table = S.floor.tables.find(t => t.id === S.table.id) || S.table; loadBill(); paySheet();
}

/* Split: equal parts, or by guest (each guest's own items, shared items spread evenly). */
async function splitSheet() {
  const b = S.bill; if (!b) return;
  if (b.paidMinor > 0) return toast('Ödəniş başlayıb: hesab artıq bölünə bilməz', true);
  const r = await rpc('payments.list', { orderId: S.table.orderId });
  if (r.success && r.data.split?.parts?.length) { toast('Hesab artıq bölünüb'); return can('payment.take') ? paySheet() : null; }
  S.split = { n: Math.max(2, Math.min(20, guestList().length || b.guestCount || 2)) };
  drawSplit();
}
function seatShares() {
  const b = S.bill, items = (b.items || []).filter(i => i.status !== 'voided'), guests = guestList();
  const seats = [...new Set(items.map(i => i.seat).filter(Boolean))].sort((x, y) => x - y);
  if (!seats.length) return [];
  const shared = items.filter(i => !i.seat).reduce((a, i) => a + i.lineTotalMinor, 0);
  const base = seats.map(seat => items.filter(i => i.seat === seat).reduce((a, i) => a + i.lineTotalMinor, 0) + shared / seats.length);
  const sum = base.reduce((a, x) => a + x, 0) || 1;
  const parts = seats.map((seat, i) => ({ seat, label: guests.find(g => g.seat === seat)?.name || 'Qonaq ' + seat, amountMinor: Math.floor(b.totalMinor * base[i] / sum) }));
  parts[parts.length - 1].amountMinor += b.totalMinor - parts.reduce((a, x) => a + x.amountMinor, 0); // rounding goes to the last guest
  return parts;
}
function drawSplit() {
  const b = S.bill, n = S.split.n, shares = seatShares();
  redraw(`${head('Hesabı böl · ' + S.table.label, `Cəmi <span class="num">${money(b.totalMinor)}</span>`)}
    <div class="sheet-body">
      ${shares.length ? `<div class="group"><h3>Qonaqlara görə<small>hər kəs öz yediyini, ortaq məhsullar bərabər</small></h3><ul class="split-list">${shares.map(x => `<li><span>${esc(x.label)}</span><b class="num">${money(x.amountMinor)}</b></li>`).join('')}</ul>
        <button class="btn btn-primary btn-block" data-act="split-seat">${icon('users')}Qonaqlara görə böl</button></div>` : guestList().length ? `<div class="hint">${icon('info', 'sm')}<span>Qonaqlara görə bölmək üçün məhsulu əlavə edərkən «Kimə» seçin.</span></div>` : ''}
      <div class="group"><h3>Bərabər</h3><div class="qty-row"><b>Neçə hissə</b><span class="stepper quiet"><button data-act="split-dec" aria-label="Azalt">${icon('minus', 'sm')}</button><b class="num">${n}</b><button data-act="split-inc" aria-label="Artır">${icon('plus', 'sm')}</button></span></div>
        <p class="sub-note num">Hər hissə ≈ ${money(b.totalMinor / n)}</p>
        <button class="btn ${shares.length ? 'btn-quiet' : 'btn-primary'} btn-block" data-act="split-equal">${icon('split')}${n} bərabər hissəyə böl</button></div>
    </div>`);
}
async function splitGo(payload) {
  const r = await rpc('payments.splitBill', { orderId: S.table.orderId, ...payload }, 'split:' + S.table.orderId + ':' + Math.floor(Date.now() / 10000));
  if (!r.success) return toast(errText(r), true);
  toast('Hesab bölündü'); loadBill();
  if (can('payment.take')) paySheet(); else closeSheet();
}

/* Discount: a percent or a new total. Without order.discount a manager types their till PIN on this phone. */
function discountSheet() {
  S.disc = { pct: 10, target: '', reason: 'Daimi qonaq' }; drawDiscount();
}
function drawDiscount() {
  const d = S.disc, b = S.bill, reasons = ['Daimi qonaq', 'Kompensasiya', 'Aksiya', 'İşçi yeməyi'];
  redraw(`${head('Endirim · ' + S.table.label, `Məhsullar <span class="num">${money(b.subtotalMinor)}</span>${b.discountMinor ? ` · indiki endirim <span class="num">${money(b.discountMinor)}</span>` : ''}`)}
    <div class="sheet-body">
      <div class="group"><h3>Faiz</h3><div class="quick">${[5, 10, 15, 20, 50].map(x => `<button class="chip num" aria-pressed="${!d.target && d.pct === x}" data-act="disc-pct" data-v="${x}">${x}%</button>`).join('')}</div></div>
      <label class="money-field"><span>və ya yeni məbləğ</span><input class="field num" id="disc-target" inputmode="decimal" value="${esc(d.target)}" placeholder="${plain(b.totalMinor)}" autocomplete="off"><em>₼</em></label>
      <div class="group"><h3>Səbəb</h3><div class="opts">${reasons.map(x => `<button class="opt radio" role="radio" aria-checked="${d.reason === x}" data-act="disc-reason" data-r="${esc(x)}"><span class="box">${icon('check', 'sm')}</span><span>${x}</span></button>`).join('')}</div></div>
      ${can('order.discount') ? '' : `<label class="money-field"><span>Menecerin PIN-i</span><input class="field num" id="disc-pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></label><p class="sub-note">Sizin rolunuzda endirim yoxdur: menecer öz kassa PIN-ini yazsın.</p>`}
    </div>
    <footer class="sheet-foot">${b.discountMinor ? `<button class="btn btn-quiet" data-act="disc-clear">Sil</button>` : ''}<button class="btn btn-primary btn-block" data-act="disc-go">${icon('percent')}Endirimi tətbiq et</button></footer>`);
}
async function discountGo(clear) {
  const d = S.disc, pin = $('#disc-pin')?.value || '', target = toMinor($('#disc-target')?.value);
  if (!can('order.discount') && !/^\d{4}$/.test(pin)) return toast('Menecerin 4 rəqəmli PIN-ini yazın', true);
  const body = clear ? { type: '', value: 0 } : target ? { type: 'target', targetTotalMinor: target } : { type: 'percent', value: d.pct };
  const r = await rpc('orders.applyDiscount', { orderId: S.table.orderId, ...body, reason: d.reason, ...(pin ? { managerPin: pin } : {}) });
  if (!r.success) return toast(errText(r), true);
  closeSheet(); toast(clear ? 'Endirim silindi' : 'Endirim tətbiq olundu'); await loadFloor(); loadBill();
}

/* Merge: other busy tables move into this one (one bill). */
function mergeSheet() {
  const busy = S.floor.tables.filter(t => t.orderId && !t.mergedIntoId && t.id !== S.table.id && t.areaId !== 'area-takeaway');
  S.merge = new Set();
  const draw = () => redraw(`${head(S.table.label + ' ilə birləşdir', 'Seçilən masaların sifarişləri bu hesaba keçir')}
    <div class="sheet-body">${busy.length ? `<div class="opts">${busy.map(t => `<button class="opt" role="checkbox" aria-checked="${S.merge.has(t.id)}" data-act="merge-pick" data-id="${esc(t.id)}"><span class="box">${icon('check', 'sm')}</span><span>${esc(t.label)} <small class="muted">${esc(t.areaName || '')}${t.waiterName ? ' · ' + esc(t.waiterName) : ''}</small></span><em class="num">${money(t.totalMinor)}</em></button>`).join('')}</div>` : empty('layout-grid', 'Başqa dolu masa yoxdur')}</div>
    ${busy.length ? `<footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="merge-go" ${S.merge.size ? '' : 'disabled'}>${icon('combine')}Birləşdir${S.merge.size ? ' · ' + S.merge.size + ' masa' : ''}</button></footer>` : ''}`);
  S.mergeDraw = draw; draw();
}

/* The day at a glance for roles with reports.view; "Mənim bu günüm" for everyone. */
async function reportSheet() {
  redraw(`${head('Bu gün', 'Kassada açıq iş günü')}<div class="sheet-body"><div class="empty">${icon('refresh-cw', 'spin')}<b>Yüklənir</b></div></div>`);
  const r = await rpc('reports.dashboard');
  if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  const d = r.data, sales = d.sales || {}, t = d.tables || {}, k = d.kitchen || {};
  redraw(`${head('Bu gün', 'Kassada açıq iş günü · ' + new Date().toLocaleTimeString('az', { hour: '2-digit', minute: '2-digit' }))}
    <div class="sheet-body">
      <div class="takings"><span>Satış</span><b class="num">${money(sales.todayMinor)}</b><small><span class="num">${sales.orderCount || 0}</span> sifariş · orta çek <span class="num">${money(sales.averageOrderMinor)}</span></small></div>
      <div class="stats">
        <div><span>Dolu masa</span><b class="num">${t.occupied || 0} / ${t.total || 0}</b></div>
        <div><span>Mətbəxdə</span><b class="num">${k.preparing || 0}</b></div>
        <div><span>Hazırdır</span><b class="num">${k.ready || 0}</b></div>
        <div><span>Ödəniş</span><b class="num">${sales.paymentCount || 0}</b></div>
      </div>
      ${d.payments?.unresolved ? `<div class="note-err">${icon('circle-alert', 'sm')}<span>${d.payments.unresolved} kart ödənişi təsdiqlənməyib. Kassada yoxlayın.</span></div>` : ''}
      ${d.printer?.failed ? `<div class="note-err">${icon('circle-alert', 'sm')}<span>${d.printer.failed} çek çap olunmayıb. Printeri yoxlayın.</span></div>` : ''}
      ${(d.recentOrders || []).length ? `<div><h4>Son sifarişlər</h4><ul class="split-list">${d.recentOrders.slice(0, 8).map(o => `<li><span>${esc(o.tableLabel || 'Paket')}${o.waiterName ? ` <small class="muted">· ${esc(o.waiterName)}</small>` : ''}</span><b class="num">${money(o.totalMinor)}</b></li>`).join('')}</ul></div>` : ''}
    </div>`);
}
async function myDay() {
  const r = await rpc('orders.list', { limit: 200 }), box = $('#my-day');
  if (!box) return;
  if (!r.success) { box.remove(); return; }
  const from = new Date().setHours(0, 0, 0, 0), name = me().fullName;
  const mine = (r.data.orders || []).filter(o => o.waiterName === name && Number(o.openedAt) >= from && o.status !== 'voided');
  const sum = mine.reduce((a, o) => a + (o.totalMinor || 0), 0), open = mine.filter(o => o.status !== 'closed').length;
  box.innerHTML = `<div><span>Mənim sifarişlərim</span><b class="num">${mine.length}</b></div><div><span>Cəmi</span><b class="num">${money(sum)}</b></div><div><span>Açıq hesab</span><b class="num">${open}</b></div>`;
}

const MORE = {
  seat: el => { S.seat = +el.dataset.id || 0; render(); },
  guests: guestsSheet,
  'g-add': () => { readGuests(); S.gEdit.push({ name: '', phone: '' }); drawGuests(); setTimeout(() => $('#g-name-' + (S.gEdit.length - 1))?.focus(), 30); },
  'g-del': el => { readGuests(); S.gEdit.splice(+el.dataset.i, 1); drawGuests(); },
  'g-save': saveGuestList,
  'line-hold': el => { const l = cart().lines[+el.dataset.i]; l.hold = !l.hold; saveCarts(); if (sheetRoot.innerHTML) { refreshCartSheet(); render(); } else render(); },
  fire: async el => {
    if (!can('order.create') || !can('order.kitchen.send')) return;
    const s = await rpc('orders.submitFromPhone', { orderId: S.table.orderId, itemIds: [el.dataset.id], releaseHeld: true }, 'fire:' + el.dataset.id);
    if (!s.success) return toast(errText(s), true);
    toast('Mətbəxə göndərildi'); loadBill();
  },
  pay: () => paySheet(),
  'pay-part': el => { S.pay.part = el.dataset.id; S.pay.amount = plain(payDue()); S.pay.given = ''; drawPay(); },
  'pay-method': el => { S.pay.amount = $('#pay-amount')?.value ?? S.pay.amount; S.pay.method = el.dataset.id; drawPay(); },
  'pay-given': el => { S.pay.given = el.dataset.v; const f = $('#pay-given'); if (f) f.value = el.dataset.v; payRefresh(); },
  'pay-go': payGo,
  'pay-ask': async () => {
    const r = await rpc('phone.payRequest', { tableId: S.table.id, tableLabel: S.table.label, amountMinor: (S.bill?.totalMinor || 0) - (S.bill?.paidMinor || 0) });
    if (!r.success) return toast(errText(r), true);
    toast('Kassirə xəbər getdi'); navigator.vibrate?.(30);
  },
  split: splitSheet,
  'split-inc': () => { S.split.n = Math.min(20, S.split.n + 1); drawSplit(); },
  'split-dec': () => { S.split.n = Math.max(2, S.split.n - 1); drawSplit(); },
  'split-equal': () => splitGo({ parts: S.split.n }),
  'split-seat': () => splitGo({ parts: seatShares(), kind: 'by_seat' }),
  discount: discountSheet,
  'disc-pct': el => { S.disc.pct = +el.dataset.v; S.disc.target = ''; drawDiscount(); },
  'disc-reason': el => { S.disc.target = $('#disc-target')?.value || ''; S.disc.reason = el.dataset.r; drawDiscount(); },
  'disc-go': () => discountGo(false),
  'disc-clear': () => discountGo(true),
  merge: mergeSheet,
  'merge-pick': el => { const id = el.dataset.id; S.merge.has(id) ? S.merge.delete(id) : S.merge.add(id); S.mergeDraw(); },
  'merge-go': async () => {
    const ids = [...S.merge], r = await rpc('tables.merge', { sourceTableIds: ids, targetTableId: S.table.id }, 'merge:' + S.table.id + ':' + ids.join(',') + ':' + Math.floor(Date.now() / 10000));
    if (!r.success) return toast(errText(r), true);
    for (const id of ids) if (S.carts[id]?.lines?.length && !S.carts[id].pending) { cart().lines.push(...S.carts[id].lines); delete S.carts[id]; }
    saveCarts(); closeSheet(); toast(ids.length + ' masa birləşdirildi'); await loadFloor(); S.bill = null; render(); loadBill();
  },
  report: () => reportSheet(),
};

/* ---------------- manager: İdarə, reports, X, expenses, staff, roles, journal; kitchen; köməkçi (Restoran 1.10.40+) ---------------- */
const MANAGE = ['reports.view', 'reports.x', 'cash.manage', 'users.manage', 'roles.manage', 'inventory.view'];
// What the köməkçi can act on (same list the till's chat sends to the server).
const ASK = ['inventory.view', 'inventory.manage', 'catalog.manage', 'reports.view', 'cash.accounts', 'order.view', 'recipes.manage', 'tables.layout', 'receipt.print', 'printer.manage', 'reports.x', 'suppliers.view', 'reports.z'];
const kitchenOnly = () => can('kds.view') && !can('order.create');
const canManage = () => modern() && (MANAGE.some(can) || ASK.some(can));
const day0 = () => new Date(new Date().setHours(0, 0, 0, 0)).getTime();
const range = k => { const now = Date.now(), d = new Date(day0()); if (k === 'yesterday') return { from: d.getTime() - 864e5, to: d.getTime() - 1 }; if (k === 'week') { d.setDate(d.getDate() - (d.getDay() + 6) % 7); return { from: d.getTime(), to: now }; } if (k === 'month') { d.setDate(1); return { from: d.getTime(), to: now }; } return { from: d.getTime(), to: now }; };
const METHOD = { cash: 'Nağd', card: 'Kart', mixed: 'Qarışıq', account: 'Nisyə', qr: 'QR ödəniş', online: 'Onlayn' };
const listRows = rows => `<ul class="split-list">${rows.map(([a, b, c]) => `<li><span>${a}${c ? ` <small class="muted">${c}</small>` : ''}</span><b class="num">${b}</b></li>`).join('')}</ul>`;
const loading = (title, sub = '') => redraw(`${head(title, sub)}<div class="sheet-body"><div class="empty">${icon('refresh-cw', 'spin')}<b>Yüklənir</b></div></div>`);

function manageSheet() {
  const item = (act, glyph, title, sub, show) => show ? `<button data-act="${act}">${icon(glyph)}<span>${title}<small>${sub}</small></span></button>` : '';
  redraw(`${head('İdarə', esc([me().fullName, roleName(me().role)].filter(Boolean).join(' · ')))}
    <div class="sheet-body"><div class="menu-list">
      ${item('chat', 'message-square-text', 'Köməkçi', 'Yazın: «bu gün satış», «anbarda nə azalıb», «X hesabat çıxar»', ASK.some(can))}
      ${item('report', 'chart-column', 'Bu gün', 'Satış, dolu masalar, mətbəx', can('reports.view'))}
      ${item('period', 'receipt-text', 'Satış hesabatı', 'Bu gün, dünən, bu həftə, bu ay · ödəniş növləri, kateqoriyalar', can('reports.view'))}
      ${item('top', 'hand-platter', 'Ən çox satılanlar', 'Məhsul, say, məbləğ', can('reports.view'))}
      ${item('xreport', 'receipt-text', 'X hesabat', 'Günü bağlamadan ara hesabat · kassada çap olunur', can('reports.x'))}
      ${item('expenses', 'banknote', 'Xərclər və kassa', 'Bu günün xərcləri, mədaxil, məxaric · yenisini yazın', can('cash.manage'))}
      ${item('lowstock', 'circle-alert', 'Azalan mallar', 'Minimumdan az qalan anbar malları', can('inventory.view'))}
      ${item('kitchen', 'chef-hat', 'Mətbəx', 'Hazırlanan və hazır yeməklər', can('kds.view'))}
      ${item('staff', 'users', 'İşçilər və telefonlar', 'PIN vermək, telefonda ödəniş, girişi bağlamaq', can('users.manage'))}
      ${item('roles', 'settings', 'Rollar və səlahiyyətlər', 'Kim nə edə bilər', can('roles.manage'))}
      ${item('journal', 'clock', 'Girişlər', 'Kim, hansı telefonla, nə vaxt girib', can('users.manage'))}
    </div></div>`);
}

async function periodSheet(k = S.periodKey || 'today') {
  S.periodKey = k; const names = { today: 'Bu gün', yesterday: 'Dünən', week: 'Bu həftə', month: 'Bu ay' };
  loading('Satış hesabatı', names[k]);
  const r = await rpc('reports.period', range(k)); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  const d = r.data, sa = d.sales || {}, o = d.orders || {};
  redraw(`${head('Satış hesabatı', names[k])}
    <div class="sheet-body">
      <div class="seg seg-flat" role="group" aria-label="Dövr">${Object.entries(names).map(([id, n]) => `<button aria-pressed="${k === id}" data-act="period-k" data-id="${id}">${n}</button>`).join('')}</div>
      <div class="takings"><span>Xalis satış</span><b class="num">${money(sa.netMinor)}</b><small><span class="num">${o.count || 0}</span> sifariş · orta çek <span class="num">${money(o.averageMinor)}</span></small></div>
      <div class="stats"><div><span>Ümumi</span><b class="num">${money(sa.grossMinor)}</b></div><div><span>Qaytarılan</span><b class="num">${money(sa.refundMinor)}</b></div><div><span>Bəxşiş</span><b class="num">${money(sa.tipsMinor)}</b></div><div><span>Kassada nağd</span><b class="num">${money(d.cashDrawer?.expectedCashMinor)}</b></div></div>
      ${(sa.byMethod || []).length ? `<div><h4>Ödəniş növləri</h4>${listRows(sa.byMethod.map(m => [esc(METHOD[m.method] || m.method), money(m.totalMinor), (m.count || 0) + ' ödəniş']))}</div>` : ''}
      ${(d.byCategory || []).length ? `<div><h4>Kateqoriyalar</h4>${listRows(d.byCategory.slice(0, 12).map(c => [esc(c.name || c.categoryName || '—'), money(c.totalMinor ?? c.revenueMinor), c.quantity ? c.quantity + ' ədəd' : '']))}</div>` : ''}
    </div>`);
}
async function topSheet() {
  loading('Ən çox satılanlar');
  const r = await rpc('reports.topProducts', { limit: 15 }); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  const list = r.data.products || [];
  redraw(`${head('Ən çox satılanlar', 'Bütün dövr')}<div class="sheet-body">${list.length ? listRows(list.map((p, i) => [`<span class="seat-n num">${i + 1}</span> ${esc(p.name)}`, money(p.revenueMinor), (p.quantity || 0) + ' ədəd'])) : empty('hand-platter', 'Hələ satış yoxdur')}</div>`);
}
function xSheet() {
  redraw(`${head('X hesabat', 'Günü bağlamır')}<div class="sheet-body"><div class="hint">${icon('info', 'sm')}<span>X hesabat bu anın satışını göstərir, kassada qeydə alınır və kassanın printerində çap olunur. İş günü açıq qalır.</span></div></div>
    <footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="x-go">${icon('receipt-text')}X hesabatı çıxar</button></footer>`);
}
async function xGo() {
  loading('X hesabat');
  const r = await rpc('reports.x', { businessDayId: '' }, 'x:' + uuid()); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  const c = r.data.canonical || r.data.snapshot?.canonical || {}, sa = c.sales || {}, o = c.orders || {}, cash = c.cashDrawer || c.cash || {};
  redraw(`${head('X hesabat №' + (r.data.sequenceNo ?? '—'), esc(c.businessDate || '') + ' · ' + new Date().toLocaleTimeString('az', { hour: '2-digit', minute: '2-digit' }))}
    <div class="sheet-body">
      <div class="takings"><span>Xalis satış</span><b class="num">${money(sa.netMinor)}</b><small><span class="num">${o.count || 0}</span> sifariş · açıq masalar <span class="num">${c.openTableCount || 0}</span> · <span class="num">${money(c.openTablesTotalMinor)}</span></small></div>
      <div class="stats"><div><span>Ümumi</span><b class="num">${money(sa.grossMinor)}</b></div><div><span>Qaytarılan</span><b class="num">${money(sa.refundMinor)}</b></div><div><span>Endirim</span><b class="num">${money(sa.discountMinor)}</b></div><div><span>Kassada olmalı</span><b class="num">${money(cash.expectedCashMinor)}</b></div></div>
      ${(sa.byMethod || []).length ? `<div><h4>Ödəniş növləri</h4>${listRows(sa.byMethod.map(m => [esc(METHOD[m.method] || m.method), money(m.totalMinor), (m.count || 0) + ' ödəniş']))}</div>` : ''}
      <div class="hint">${icon('circle-check', 'sm')}<span>Hesabat kassada qeydə alındı və printerə göndərildi.</span></div>
    </div>`);
}

/* Expenses: cash movements of today (xərc, mədaxil, məxaric) and a new one. */
const KIND = { expense: 'Xərc', cash_in: 'Mədaxil', cash_out: 'Məxaric' };
async function expensesSheet() {
  loading('Xərclər və kassa');
  const [r, a] = await Promise.all([rpc('cash.list', {}), can('cash.accounts') ? rpc('cashAccounts.list', {}) : null]); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  S.exp = { kind: 'expense', reason: 'Bazarlıq', accounts: a?.success ? (a.data.accounts || []).filter(x => x.active !== 0 && x.active !== false) : [], account: '', list: (r.data.movements || r.data || []).filter(m => Number(m.createdAt) >= day0() && KIND[m.kind]) };
  drawExpenses();
}
function drawExpenses() {
  const e = S.exp, sum = k => e.list.filter(m => m.kind === k).reduce((x, m) => x + (m.amountMinor || 0), 0);
  const reasons = { expense: ['Bazarlıq', 'Kommunal', 'Nəqliyyat', 'Təmir', 'Maaş avansı', 'Digər'], cash_in: ['Kassaya pul qoyuldu', 'Borc qaytarıldı', 'Digər'], cash_out: ['Bank', 'Sahibkara verildi', 'Digər'] }[e.kind];
  redraw(`${head('Xərclər və kassa', 'Bu gün')}
    <div class="sheet-body">
      <div class="stats"><div><span>Xərc</span><b class="num">${money(sum('expense'))}</b></div><div><span>Mədaxil</span><b class="num">${money(sum('cash_in'))}</b></div><div><span>Məxaric</span><b class="num">${money(sum('cash_out'))}</b></div><div><span>Qeyd</span><b class="num">${e.list.length}</b></div></div>
      ${e.list.length ? listRows(e.list.slice(0, 30).map(m => [esc(KIND[m.kind]) + ' · ' + esc(m.reason || ''), (m.kind === 'cash_in' ? '+' : '−') + money(m.amountMinor), esc([m.note, m.accountName, new Date(Number(m.createdAt)).toLocaleTimeString('az', { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · '))])) : ''}
      <div class="group"><h3>Yenisini yazın</h3>
        <div class="seg seg-flat" role="group" aria-label="Növ">${Object.entries(KIND).map(([k, n]) => `<button aria-pressed="${e.kind === k}" data-act="exp-kind" data-id="${k}">${n}</button>`).join('')}</div></div>
      <label class="money-field"><span>Məbləğ</span><input class="field num" id="exp-amount" inputmode="decimal" autocomplete="off"><em>₼</em></label>
      <div class="group"><h3>Səbəb</h3><div class="quick">${reasons.map(x => `<button class="chip" aria-pressed="${e.reason === x}" data-act="exp-reason" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
      <input class="field" id="exp-note" placeholder="Qeyd (məs.: göyərti, 3 kq pomidor)" maxlength="200" autocomplete="off" aria-label="Qeyd">
      ${e.accounts.length > 1 ? `<div class="group"><h3>Kassa</h3><div class="quick">${e.accounts.map(x => `<button class="chip" aria-pressed="${e.account === x.id}" data-act="exp-acc" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div></div>` : ''}
    </div>
    <footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="exp-go">${icon('banknote')}Yaz</button></footer>`);
}
async function expenseGo() {
  const e = S.exp, amount = toMinor($('#exp-amount')?.value), note = ($('#exp-note')?.value || '').trim();
  if (!amount) return toast('Məbləği yazın', true);
  const r = await rpc('cash.movement', { kind: e.kind, amountMinor: amount, reason: e.reason, note, accountId: e.account }, 'cash:' + uuid());
  if (!r.success) return toast(errText(r), true);
  toast(KIND[e.kind] + ' yazıldı · ' + money(amount)); navigator.vibrate?.(30); expensesSheet();
}
async function lowStockSheet() {
  loading('Azalan mallar');
  const r = await rpc('inventory.lowStock', {}); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  const q = m => (m / 1000).toLocaleString('az', { maximumFractionDigits: 3 }), list = (r.data.ingredients || []).filter(i => i.minQtyMilli > 0); // dishes with no minimum are not stock
  redraw(`${head('Azalan mallar', list.length + ' mal minimumdan azdır')}<div class="sheet-body">${list.length ? listRows(list.map(i => [esc(i.name), q(i.qtyMilli) + ' ' + esc(i.unit || ''), 'minimum ' + q(i.minQtyMilli)])) : empty('circle-check', 'Hamısı yetərlidir')}</div>`);
}

/* Staff: phone PIN (new one shown once), phone payment, close phone access. */
async function staffSheet(note) {
  if (!note) loading('İşçilər və telefonlar');
  const r = await rpc('phone.staff', {}); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  S.staff = r.data.staff;
  redraw(`${head('İşçilər və telefonlar', S.staff.length + ' işçi')}
    <div class="sheet-body">${note || ''}<ul class="staff">${S.staff.map(u => `<li><div class="staff-head"><span class="seat-n">${esc(initials(u.fullName))}</span><span class="grow"><b>${esc(u.fullName)}</b><small>${esc(roleName(u.role))}${u.phones.length ? ' · ' + esc(u.phones.join(', ')) : u.hasPin ? ' · PIN var' : ' · telefon girişi yoxdur'}</small></span></div>
      <div class="staff-tools"><button class="btn btn-quiet" data-act="st-pin" data-id="${esc(u.id)}">${icon('log-in', 'sm')}${u.hasPin ? 'Yeni PIN' : 'PIN ver'}</button>
      ${u.hasPin && !['kitchen', 'storekeeper'].includes(u.role) ? `<button class="btn btn-quiet" aria-pressed="${u.pay}" data-act="st-pay" data-id="${esc(u.id)}">${icon(u.pay ? 'circle-check' : 'banknote', 'sm')}${u.pay ? 'Ödəniş alır' : 'Ödəniş almır'}</button>` : ''}${u.hasPin ? `<button class="btn btn-quiet red" data-act="st-off" data-id="${esc(u.id)}">${icon('x', 'sm')}Bağla</button>` : ''}</div></li>`).join('')}</ul></div>`);
}
async function staffAct(action, id, extra = {}) {
  const u = S.staff.find(x => x.id === id);
  if (action === 'remove' && !S.confirmOff?.[id]) { S.confirmOff = { [id]: 1 }; return toast('Bağlamaq üçün bir də basın'); }
  const r = await rpc('phone.staff', { action, userId: id, ...extra }); S.confirmOff = null;
  if (!r.success) return toast(errText(r), true);
  if (action === 'pin') return staffSheet(`<div class="pin-shown"><span>${esc(u.fullName)} üçün yeni PIN</span><b class="num">${esc(r.data.pin.replace(/(\d{3})(\d{3})/, '$1 $2'))}</b><small>Yalnız indi görünür. İşçiyə deyin; köhnə PIN artıq işləmir.</small></div>`);
  toast(action === 'pay' ? (extra.pay ? 'Telefonda ödəniş açıldı' : 'Telefonda ödəniş bağlandı') : 'Telefon girişi bağlandı'); staffSheet(' ');
}

/* Roles: the permissions that matter on the floor, toggled per role (the rest of the role stays as it is). */
const RIGHTS = [['Sifariş', [['order.create', 'Sifariş qəbul etmək'], ['order.serve', 'Hazır yeməyi servis etmək'], ['order.void', 'Ləğv etmək'], ['order.transfer', 'Masanı köçürmək, birləşdirmək'], ['order.discount', 'Endirim etmək'], ['receipt.print', 'Hesab çap etmək']]],
  ['Ödəniş', [['payment.take', 'Ödəniş almaq'], ['payment.split', 'Hesabı bölmək'], ['payment.refund', 'Nağd ödənişi geri qaytarmaq'], ['payment.refund', 'Pulu qaytarmaq']]],
  ['Hesabat və kassa', [['reports.view', 'Hesabatlara baxmaq'], ['reports.x', 'X hesabat'], ['reports.z', 'Z hesabat (günü bağlamaq)'], ['cash.manage', 'Xərc, mədaxil, məxaric']]],
  ['Mətbəx və anbar', [['kds.view', 'Mətbəx ekranına baxmaq'], ['kds.operate', 'Yeməyi hazır etmək'], ['inventory.view', 'Anbara baxmaq'], ['inventory.manage', 'Anbarı idarə etmək'], ['catalog.manage', 'Menyunu dəyişmək']]],
  ['İdarə', [['users.manage', 'İşçiləri idarə etmək'], ['roles.manage', 'Səlahiyyət vermək'], ['settings.manage', 'Parametrlər']]]];
async function rolesSheet(id) {
  loading('Rollar və səlahiyyətlər');
  const r = await rpc('roles.list', {}); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  S.roles = r.data.roles; const role = S.roles.find(x => x.id === id) || S.roles.find(x => x.name === 'waiter') || S.roles[0];
  S.role = { ...role, permissions: new Set(role.permissions) }; drawRole();
}
function drawRole() {
  const k = S.role, locked = k.name === 'administrator';
  redraw(`${head('Rollar və səlahiyyətlər', locked ? 'Administratorun səlahiyyətləri dəyişmir' : 'Dəyişiklik bu roldakı hər kəsə aiddir')}
    <div class="sheet-body"><nav class="quick" aria-label="Rollar">${S.roles.map(x => `<button class="chip" aria-pressed="${x.id === k.id}" data-act="role-pick" data-id="${esc(x.id)}">${esc(roleName(x.name))}<span class="c num">${x.staffCount || 0}</span></button>`).join('')}</nav>
      ${RIGHTS.map(([g, list]) => `<div class="group"><h3>${g}</h3><div class="opts">${list.map(([p, n]) => `<button class="opt" role="checkbox" aria-checked="${k.permissions.has(p)}" data-act="role-perm" data-id="${p}" ${locked ? 'disabled' : ''}><span class="box">${icon('check', 'sm')}</span><span>${n}</span></button>`).join('')}</div></div>`).join('')}
    </div>${locked ? '' : `<footer class="sheet-foot"><button class="btn btn-primary btn-block" data-act="role-save">Yadda saxla · ${esc(roleName(k.name))}</button></footer>`}`);
}
async function journalSheet() {
  loading('Girişlər');
  const r = await rpc('phone.journal', {}); if (!sheetRoot.innerHTML) return;
  if (!r.success) { closeSheet(); return toast(errText(r), true); }
  const when = at => new Date(/^\d+$/.test(at) ? Number(at) : at).toLocaleString('az', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  redraw(`${head('Girişlər', 'Son ' + r.data.journal.length + ' qeyd')}<div class="sheet-body"><ul class="split-list journal">${r.data.journal.map(e => `<li class="${e.ok ? '' : 'bad'}"><span><b>${esc(e.name || (e.ok ? '—' : 'Naməlum'))}</b> <small class="muted">${esc([roleName(e.role), e.model, e.via === 'internet' ? 'internet' : e.via ? 'Wi-Fi' : ''].filter(Boolean).join(' · '))}</small><small class="${e.ok ? 'muted' : ''}">${esc(e.reason || (e.out ? 'Çıxdı' : 'Girdi'))}</small></span><time class="num">${when(e.at)}</time></li>`).join('')}</ul></div>`);
}

/* Kitchen: tickets by table; new → Başla → Hazır. */
async function loadKitchen() {
  const r = await rpc('kds.list', {});
  if (r.success) S.jobs = r.data.jobs || [];
  if (S.view === 'kitchen' && !sheetRoot.innerHTML) render();
}
function vKitchen() {
  const priority = group => group.some(job => job.late && job.status !== 'ready') ? 0 : group.some(job => job.status === 'preparing') ? 1 : group.every(job => job.status === 'ready') ? 3 : 2;
  const groups = [...(S.jobs || []).reduce((m, j) => m.set(j.orderId, [...(m.get(j.orderId) || []), j]), new Map()).values()].sort((a, b) => priority(a) - priority(b) || a[0].createdAt - b[0].createdAt);
  const next = { new: ['preparing', 'Başla'], accepted: ['preparing', 'Başla'], preparing: ['ready', 'Hazır'] };
  const label = { new: 'Yeni', accepted: 'Qəbul', preparing: 'Hazırlanır', ready: 'Hazırdır' };
  return `<main class="screen floor-screen"><header class="bar floor-bar">${brand('Mətbəx')}<button class="connection" data-act="diag"><span class="dot ${S.online ? '' : 'off'}"></span>${S.online ? 'Canlı' : 'Bağlantı yoxdur'}</button></header>
    <div class="floor-content"><div class="floor-intro"><h1>Mətbəx</h1><span class="floor-user">${icon('user')}${esc(me().fullName || '')} · ${esc(roleName(me().role))}</span></div>
    <div class="floor">${groups.length ? `<div class="tickets">${groups.map(g => `<section class="ticket ${priority(g) === 3 ? 'done' : priority(g) === 0 ? 'ticket-late' : ''}"><header><b>${esc(g[0].tableLabel || 'Paket')}</b><span class="muted">${priority(g) === 0 ? 'Gecikir · ' : ''}<span class="num">${mins(g[0].createdAt)}</span></span></header>
      <ul>${g.map(j => `<li><span class="grow"><b><span class="num">${j.quantity > 1 ? j.quantity + '× ' : ''}</span>${esc(j.itemName)}</b>${j.note ? `<small>${esc(String(j.note).replace(/^(Ofisiant|QR):\s*(·\s*)?/, ''))}</small>` : ''}${(j.modifiers || []).length ? `<small>${esc(j.modifiers.map(m => m.name).join(', '))}</small>` : ''}</span>
        ${next[j.status] ? `<button class="btn ${j.status === 'preparing' ? 'btn-primary' : 'btn-quiet'}" data-act="kds" data-id="${esc(j.id)}" data-s="${next[j.status][0]}">${next[j.status][1]}</button>` : `<span class="st ready">${icon('chef-hat', 'sm')}${label[j.status] || esc(j.status)}</span>`}</li>`).join('')}</ul>
      ${g.some(j => j.status !== 'ready') ? `<button class="btn btn-quiet btn-block" data-act="kds-all" data-id="${esc(g[0].orderId)}">${icon('check-check')}Hamısı hazırdır</button>` : ''}</section>`).join('')}</div>`
      : empty('chef-hat', S.jobs ? 'Hazırlanacaq yemək yoxdur' : 'Yüklənir…', S.jobs ? 'Yeni sifariş gələndə burada görünəcək' : '')}</div></div>
    <nav class="dock" aria-label="Əsas menyu">
      <button class="dock-item current" aria-current="page" data-act="kitchen-home">${icon('chef-hat')}<span>Mətbəx</span></button>
      <button class="dock-item" data-act="notes">${icon(S.unread ? 'bell-ring' : 'bell')}<span>Bildirişlər</span>${S.unread ? `<span class="badge">${S.unread > 9 ? '9+' : S.unread}</span>` : ''}</button>
      ${canManage() ? `<button class="dock-item" data-act="manage">${icon('layout-grid')}<span>İdarə</span></button>` : ''}
      <button class="dock-item" data-act="account">${icon('user')}<span>Profil</span></button>
    </nav></main>`;
}
async function kdsSet(id, status) {
  const j = (S.jobs || []).find(x => x.id === id); if (!j) return;
  if (status === 'ready' && (j.status === 'new' || j.status === 'accepted')) await rpc('kds.setStatus', { jobId: id, status: 'preparing' }, 'kds:' + id + ':p');
  const r = await rpc('kds.setStatus', { jobId: id, status }, 'kds:' + id + ':' + status);
  if (!r.success) return toast(errText(r), true);
  j.status = status; render();
}

/* Köməkçi: the till asks possistem.az and runs the tools as you; the phone keeps the conversation. */
const chatKey = () => 'ps-chat:' + (me().id || '');
function chatSheet() {
  S.chat = JSON.parse(localStorage.getItem(chatKey()) || '[]'); drawChat();
  setTimeout(() => { $('#chat-in')?.focus(); const b = $('.chat-body'); if (b) b.scrollTop = b.scrollHeight; }, 60);
}
function drawChat() {
  const msgs = S.chat || [];
  const html = `${head('Köməkçi', 'Kassanın məlumatı ilə, sizin səlahiyyətinizlə')}
    <div class="sheet-body chat-body" aria-live="polite">${msgs.length ? msgs.map(m => `<article class="msg ${m.me ? 'me' : ''}"><p>${esc(m.body)}</p>
      ${(m.cards || []).length ? `<div class="quick">${m.cards.map(c => c.value.startsWith('nav:') ? `<span class="chip" aria-disabled="true">${esc(c.title)} <small class="muted">· kassada</small></span>` : `<button class="chip ${c.tone === 'primary' ? 'chip-primary' : ''}" data-act="chat-card" data-v="${esc(c.value)}" data-t="${esc(c.title)}" ${S.chatBusy ? 'disabled' : ''}>${esc(c.title)}</button>`).join('')}</div>` : ''}
      ${(m.files || []).length ? `<small class="muted">${icon('download', 'sm')} PDF kassa kompüterində saxlandı: ${esc(m.files.map(f => f.name).join(', '))}</small>` : ''}</article>`).join('')
      : `<div class="empty">${icon('message-square-text')}<b>Nə bilmək istəyirsiniz?</b><span>Məs.: «bu gün satış nə qədərdir», «dünən ən çox nə satılıb», «anbarda nə azalıb», «X hesabat çıxar»</span></div>`}
      ${S.chatBusy ? `<div class="hint">${icon('refresh-cw', 'spin sm')}<span>Düşünürəm…</span></div>` : ''}</div>
    <footer class="sheet-foot chat-foot">${msgs.length ? `<button class="icon-btn" data-act="chat-new" aria-label="Yeni söhbət">${icon('trash-2')}</button>` : ''}<textarea id="chat-in" rows="1" maxlength="4000" placeholder="Mesaj yazın" aria-label="Mesaj" ${S.chatBusy ? 'disabled' : ''}>${esc(S.chatDraft || '')}</textarea><button class="btn btn-primary" data-act="chat-send" ${S.chatBusy ? 'disabled' : ''} aria-label="Göndər">${icon('send')}</button></footer>`;
  redraw(html); const b = $('.chat-body'); if (b) b.scrollTop = b.scrollHeight;
}
async function chatSend(text, shown = text) {
  text = String(text || '').trim(); if (!text || S.chatBusy) return;
  S.chat.push({ me: true, body: shown }); S.chatDraft = ''; S.chatBusy = true; drawChat();
  const r = await rpc('phone.assistant', { text });
  S.chatBusy = false;
  S.chat.push(r.success ? { body: r.data.body, cards: r.data.cards, files: r.data.files } : { body: errText(r) });
  S.chat = S.chat.slice(-60); localStorage.setItem(chatKey(), JSON.stringify(S.chat));
  if (sheetRoot.innerHTML && $('.chat-body')) drawChat();
}

const MORE2 = {
  manage: manageSheet,
  chat: chatSheet,
  'chat-send': () => chatSend($('#chat-in')?.value),
  'chat-card': el => chatSend(el.dataset.v, el.dataset.t),
  'chat-new': async () => { await rpc('phone.assistantReset', {}); S.chat = []; localStorage.removeItem(chatKey()); drawChat(); },
  period: () => periodSheet(),
  'period-k': el => periodSheet(el.dataset.id),
  top: topSheet,
  xreport: xSheet,
  'x-go': xGo,
  expenses: expensesSheet,
  'exp-kind': el => { S.exp.kind = el.dataset.id; S.exp.reason = { expense: 'Bazarlıq', cash_in: 'Kassaya pul qoyuldu', cash_out: 'Bank' }[el.dataset.id]; const a = $('#exp-amount')?.value, n = $('#exp-note')?.value; drawExpenses(); $('#exp-amount').value = a || ''; $('#exp-note').value = n || ''; },
  'exp-reason': el => { S.exp.reason = el.dataset.v; const a = $('#exp-amount')?.value, n = $('#exp-note')?.value; drawExpenses(); $('#exp-amount').value = a || ''; $('#exp-note').value = n || ''; },
  'exp-acc': el => { S.exp.account = S.exp.account === el.dataset.id ? '' : el.dataset.id; const a = $('#exp-amount')?.value, n = $('#exp-note')?.value; drawExpenses(); $('#exp-amount').value = a || ''; $('#exp-note').value = n || ''; },
  'exp-go': expenseGo,
  lowstock: lowStockSheet,
  staff: () => staffSheet(),
  'st-pin': el => staffAct('pin', el.dataset.id),
  'st-pay': el => staffAct('pay', el.dataset.id, { pay: el.getAttribute('aria-pressed') !== 'true' }),
  'st-off': el => staffAct('remove', el.dataset.id),
  roles: () => rolesSheet(),
  'role-pick': el => rolesSheet(el.dataset.id),
  'role-perm': el => { const p = el.dataset.id, set = S.role.permissions; set.has(p) ? set.delete(p) : set.add(p); drawRole(); },
  'role-save': async () => {
    const k = S.role, r = await rpc('roles.save', { id: k.id, name: k.name, description: k.description || '', rank: k.rank, permissions: [...k.permissions] }, 'role:' + uuid());
    if (!r.success) return toast(errText(r), true);
    toast(roleName(k.name) + ': səlahiyyətlər yadda saxlanıldı. Telefonlarda 30 saniyəyə yenilənir'); loadMe(); rolesSheet(k.id);
  },
  journal: journalSheet,
  kitchen: () => { closeSheet(); S.view = 'kitchen'; S.jobs = S.jobs || null; render(); loadKitchen(); },
  'kitchen-home': () => { if (!kitchenOnly()) { S.view = startView(); render(); void loadHome(); } else loadKitchen(); },
  kds: el => kdsSet(el.dataset.id, el.dataset.s),
  'kds-all': async el => { for (const j of (S.jobs || []).filter(x => x.orderId === el.dataset.id && x.status !== 'ready')) await kdsSet(j.id, 'ready'); toast('Ofisianta xəbər getdi'); },
};

/* ---------------- service desk ---------------- */
const workflowTime = at => at ? new Date(/^\d+$/.test(at) ? Number(at) : at).toLocaleString('az', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const workflowLink = (action, glyph, label, detail = '') => `<button type="button" data-act="${action}">${icon(glyph)}<span><b>${label}</b>${detail ? `<small>${detail}</small>` : ''}</span></button>`;
const workflowStatus = (label, tone = '') => `<span class="wf-state ${tone}">${esc(label)}</span>`;
const waitingCount = () => Object.values(S.carts).filter(c => c.pending).length;
const canHistory = () => S.features.history && can('payment.view') && can('order.view');
const canAlerts = () => S.features.alerts && can('reports.view');
const canServe = () => S.features.service && can('order.serve');

async function loadFeatures() {
  const r = await rpc('phone.workflowCapabilities');
  if (!r.success && r.error?.code === 'E_NETWORK') return;
  S.features = r.success ? r.data : {};
  localStorage.setItem('ps-features', JSON.stringify(S.features));
  if (S.view === 'home') void loadHome();
  if (canServe()) void openReady(false);
}

function beginWorkflow(panel, title, subtitle = '') {
  S.workflowPanel = panel;
  redraw(head(title, subtitle) + `<div class="sheet-body">${empty('refresh-cw', 'Yüklənir')}</div>`);
}
function workflowBody(panel, title, content, subtitle = '', foot = '') {
  if (S.workflowPanel !== panel || !sheetRoot.firstElementChild) return;
  const old = $('.sheet-body', sheetRoot)?.scrollTop || 0;
  redraw(head(title, subtitle) + `<div class="sheet-body wf-sheet">${content}</div>` + foot);
  $('.sheet-body', sheetRoot).scrollTop = old;
}
function openQueue() { beginWorkflow('queue', 'Sifariş növbəsi'); drawQueue(); }
function drawQueue() {
  const old = JSON.parse(localStorage.getItem('ps-carts') || '{}');
  const recovered = S.floor.tables.filter(t => old[t.id]?.lines?.length && !S.carts[t.id] &&
    (isMine(t) || can('reports.view'))).map(t => `<article class="wf-card">
      <div class="wf-row"><b>${esc(t.label)}</b>${workflowStatus('Əvvəlki səbət')}</div>
      <button class="btn btn-quiet" data-act="queue-restore" data-id="${esc(t.id)}">Səbəti bərpa et</button>
    </article>`).join('');
  const pending = Object.entries(S.carts).filter(([, c]) => c.pending).sort((a, b) => b[1].pending.at - a[1].pending.at);
  const history = deliveries();
  const order = value => value ? ' · Sifariş №' + esc(value) : '';
  const rows = pending.map(([tableId, { pending: p }]) => `<article class="wf-card">
    <div class="wf-row"><b>${esc(p.label || 'Masa')}</b>${p.blocked ? workflowStatus('Müdaxilə lazımdır', 'warn') : p.orderId ? workflowStatus('Kassa qəbul etdi', 'brand') : workflowStatus('Gözləyir')}</div>
    <p>Son cəhd ${workflowTime(p.at)}${order(p.orderNumber)}</p>
    ${p.error ? `<p class="wf-error">${esc(p.error)}</p>` : ''}
    <div class="wf-actions">
      ${p.canReview && !p.orderId ? `<button class="btn btn-quiet" data-act="queue-review" data-id="${esc(tableId)}" ${S.sending ? 'disabled' : ''}>Qiyməti yoxla</button>` : ''}
      <button class="btn btn-quiet" data-act="queue-retry" data-id="${esc(tableId)}" ${S.sending ? 'disabled' : ''}>Yenidən yoxla</button>
    </div></article>`).join('');
  const done = history.map(h => {
    const status = h.destination === 'cashier' ? 'Kassaya çatdı' : h.held ? 'Saxlanıldı' : 'Mətbəxə çatdı';
    return `<article class="wf-card"><div class="wf-row"><b>${esc(h.label)}</b>${workflowStatus(status, 'good')}</div><p>${workflowTime(h.at)}${order(h.orderNumber)}</p></article>`;
  }).join('');
  workflowBody('queue', 'Sifariş növbəsi', rows || done || recovered
    ? rows + recovered + (done ? `<h3>Son təsdiqlər</h3>${done}` : '') : empty('check-check', 'Növbədə sifariş yoxdur'),
    S.online ? 'Bu telefondan göndərilənlər' : 'Bağlantı yoxdur · sifarişlər saxlanılıb');
}
function restoreCart(el) {
  const tableId = el.dataset.id;
  const table = S.floor.tables.find(t => t.id === tableId);
  if (!table || S.carts[tableId] || (!isMine(table) && !can('reports.view'))) return;
  const old = JSON.parse(localStorage.getItem('ps-carts') || '{}');
  if (!old[tableId]?.lines?.length) return;
  S.carts[tableId] = { ...old[tableId], pending: null, queued: false };
  saveCarts();
  delete old[tableId];
  if (Object.keys(old).length) localStorage.setItem('ps-carts', JSON.stringify(old));
  else localStorage.removeItem('ps-carts');
  openTableFromWorkflow(el);
}
async function reviewQueue(tableId) {
  const c = S.carts[tableId];
  if (S.sending || !c?.pending?.canReview || c.pending.orderId) return;
  S.sending = true; drawQueue();
  try {
    const check = await rpc('waiter.status', { externalId: c.pending.id });
    if (!check.success || check.data?.accepted) return toast('Sifarişin vəziyyətini yenidən yoxlayın', true);
    if (!(await loadMenu())) return toast('Cari menyu yüklənmədi', true);
    const lines = await Promise.all(c.lines.map(repriceLine));
    const changed = lines.some(line => !line);
    c.lines = c.lines.map((line, i) => lines[i] || line);
    c.queued = false; c.pending = null; saveCarts();
    openTableFromWorkflow({ dataset: { id: tableId } });
    toast(changed ? 'Bəzi məhsullar dəyişib. Göndərməzdən əvvəl onları səbətdə dəyişin' : 'Cari qiymətləri yoxlayın və sifarişi yenidən göndərin', changed);
  } finally {
    S.sending = false;
    if (S.workflowPanel === 'queue') drawQueue();
    else if (S.view === 'table' && S.table?.id === tableId) render();
  }
}

async function openReady(initial = true) {
  if (initial) beginWorkflow('ready', 'Hazır yeməklər');
  const r = await rpc('orders.serviceReady');
  const rows = r.success ? r.data.items || [] : [];
  if (r.success) {
    S.ready = new Set(rows.map(item => item.tableId).filter(Boolean));
    if (S.view === 'floor' && !sheetRoot.firstElementChild) render();
  }
  workflowBody('ready', 'Hazır yeməklər', !r.success ? empty('circle-alert', errText(r))
    : rows.length ? rows.map(item => `<article class="wf-card">
      <div class="wf-row"><b>${esc(item.tableLabel)}</b>${workflowStatus('Hazır', 'good')}</div>
      <p class="wf-product">${esc(item.quantity)} × ${esc(item.itemName)}${item.seat ? ` · Qonaq ${esc(item.seat)}` : ''}</p>
      <div class="wf-row"><small>Hazır olub ${workflowTime(item.readyAt)}</small>
      <button class="btn btn-primary" data-act="serve-item" data-order="${esc(item.orderId)}" data-id="${esc(item.itemId)}">Servis edildi</button></div>
    </article>`).join('') : empty('chef-hat', 'Hazır yemək yoxdur'), r.success ? rows.length + ' hazır məhsul' : '');
}
async function serveItem(el) {
  if (el.disabled || !canServe()) return;
  el.disabled = true;
  const r = await rpc('orders.markServed', { orderId: el.dataset.order, itemId: el.dataset.id });
  if (!r.success) toast(errText(r), true);
  else if (!r.data.alreadyServed) toast('Servis edildi', false, true);
  else toast('Bu yemək artıq servis edilib');
  void openReady(false);
}

const historyKind = o => o.status === 'closed' ? 'closed' : o.paidMinor > 0 ? 'partial' : 'open';
const historyLabels = { open: 'Açıq', partial: 'Qismən ödənib', closed: 'Bağlanıb' };
async function openPaymentHistory(reload = true) {
  if (reload) {
    beginWorkflow('history', 'Ödəniş tarixçəsi');
    const r = await rpc('orders.list', { limit: 200 });
    if (S.workflowPanel !== 'history') return;
    if (!r.success) return workflowBody('history', 'Ödəniş tarixçəsi', empty('circle-alert', errText(r)));
    S.historyRows = (r.data.orders || []).filter(o => o.status !== 'voided');
  }
  const filter = S.historyFilter || 'open';
  const visible = (S.historyRows || []).filter(o => historyKind(o) === filter);
  const tabs = `<nav class="wf-tabs" aria-label="Hesab vəziyyəti">${Object.entries(historyLabels).map(([k, label]) =>
    `<button data-act="history-filter" data-id="${k}" aria-pressed="${k === filter}">${label}</button>`).join('')}</nav>`;
  const rows = visible.map(o => `<button class="wf-card wf-history" data-act="payment-detail" data-id="${esc(o.id)}">
    <span class="wf-row"><b>${esc(o.tableLabel || 'Paket')}</b><b class="num">${money(o.totalMinor)}</b></span>
    <span class="wf-row"><small>№${esc(o.orderNumber)} · ${workflowTime(o.openedAt)}</small><small>${filter === 'closed' ? 'Hesaba bax' : 'Qalıq ' + money(Math.max(0, o.totalMinor - o.paidMinor))}</small></span></button>`).join('');
  workflowBody('history', 'Ödəniş tarixçəsi', tabs + (rows || empty('receipt-text', 'Bu vəziyyətdə hesab yoxdur')), 'Son 200 hesab');
}
const paymentName = p => p.qrPaymentId ? 'QR ödəniş' : METHOD[p.method] || p.method;
const paymentState = { approved: 'Qəbul edilib', refunded: 'Qaytarılıb', cancelled: 'Ləğv edilib', declined: 'Rədd edilib', unknown: 'Təsdiq gözləyir', pending: 'Gözləyir' };
const canRefundCash = p => can('payment.refund') && p.method === 'cash' && !p.qrPaymentId && p.refundableMinor > 0;
async function paymentDetail(id) {
  S.historyOrderId = id;
  beginWorkflow('payment', 'Hesab');
  const [order, result] = await Promise.all([rpc('orders.get', { orderId: id }), rpc('payments.list', { orderId: id })]);
  if (S.workflowPanel !== 'payment' || S.historyOrderId !== id) return;
  if (!order.success || !result.success) return workflowBody('payment', 'Hesab', empty('circle-alert', errText(order.success ? result : order)));
  const o = order.data.order || order.data;
  const list = result.data.payments || [];
  S.historyPayments = list;
  const rows = list.map(p => `<article class="wf-card"><div class="wf-row"><b>${esc(paymentName(p))}</b><b class="num">${money(p.amountMinor)}</b></div>
    <p>${esc(paymentState[p.status] || p.status)} · ${workflowTime(p.createdAt)}${p.cashierName ? ' · ' + esc(p.cashierName) : ''}</p>
    ${p.refundedMinor > 0 ? `<p>Qaytarılan məbləğ <b class="num">${money(p.refundedMinor)}</b></p>` : ''}
    ${p.refundableMinor > 0 && (p.method !== 'cash' || p.qrPaymentId) ? '<p>Kart və QR qaytarması kassada tamamlanır</p>' : ''}
    ${canRefundCash(p) || pendingRefund(p.id) ? `<button class="btn btn-quiet" data-act="refund-open" data-id="${esc(p.id)}">Nağd geri qaytar</button>` : ''}
    </article>`).join('');
  const copy = o.status === 'closed' && can('receipt.print') ? `<button class="btn btn-quiet" data-act="receipt-copy" data-id="${esc(id)}">${localStorage.getItem(receiptCopyKey(id)) ? 'Çapın nəticəsini yoxla' : 'Çekin surətini çap et'}</button>` : '';
  const open = o.status !== 'closed' && S.floor.tables.some(t => t.orderId === id) ? `<button class="btn btn-primary" data-act="history-open-table" data-id="${esc(S.floor.tables.find(t => t.orderId === id).id)}">Masaya keç</button>` : '';
  workflowBody('payment', 'Hesab №' + (o.orderNumber || '—'), `<div class="wf-total"><span>${o.status === 'closed' ? 'Hesabın məbləği' : 'Qalıq'}</span><b class="num">${money(o.status === 'closed' ? o.totalMinor : result.data.outstandingMinor)}</b></div>`
    + (rows || empty('banknote', 'Ödəniş qeydə alınmayıb'))
    + `<div class="wf-actions"><button class="btn btn-quiet" data-act="payment-history">Tarixçəyə qayıt</button>${copy}${open}</div>`, esc(o.tableLabel || ''));
}
const refundKey = paymentId => 'ps-refund:' + (me().id || '') + ':' + paymentId;
const pendingRefund = paymentId => JSON.parse(localStorage.getItem(refundKey(paymentId)) || 'null');
function refundForm(id) {
  const p = S.historyPayments?.find(x => x.id === id);
  const pending = pendingRefund(id);
  if (!p || (!canRefundCash(p) && !pending)) return;
  S.refundPayment = p;
  beginWorkflow('refund', 'Nağd geri qaytarma');
  workflowBody('refund', 'Nağd geri qaytarma', `
    <label class="money-field"><span>Məbləğ</span><input class="field num" id="refund-amount" inputmode="decimal" value="${esc(plain(pending?.body.amountMinor ?? p.refundableMinor))}" ${pending ? 'readonly' : ''}><em>₼</em></label>
    <label class="wf-field"><span>Səbəb</span><textarea id="refund-reason" maxlength="240" rows="2" ${pending ? 'readonly' : ''}>${esc(pending?.body.reason || '')}</textarea></label>
    <p class="wf-error" id="refund-error" role="alert"></p>
    <button class="btn btn-quiet" data-act="refund-back">Hesaba qayıt</button>`,
    pending ? 'Əvvəlki cəhdin nəticəsini yoxlayın' : 'Qaytarıla bilən məbləğ ' + money(p.refundableMinor),
    `<footer class="sheet-foot"><button class="btn btn-danger btn-block" data-act="refund-send">${pending ? 'Nəticəni yoxla' : 'Nağd qaytarmanı təsdiqlə'}</button></footer>`);
}
async function submitRefund(el) {
  const p = S.refundPayment;
  if (!p || el.disabled) return;
  const previous = pendingRefund(p.id);
  const raw = $('#refund-amount').value.trim();
  const minor = /^\d{1,9}([.,]\d{1,2})?$/.test(raw) ? toMinor(raw) : 0;
  const reason = $('#refund-reason').value.trim();
  if (!previous && (!minor || minor > p.refundableMinor || !reason || new TextEncoder().encode(reason).length > 240)) {
    $('#refund-error').textContent = 'Qaytarıla bilən məbləğ daxilində dəyər və qısa səbəb yazın';
    return;
  }
  const ownerKey = refundKey(p.id);
  const orderId = S.historyOrderId;
  const attempt = previous || { key: 'phone-refund:' + uuid(), body: { paymentId: p.id, amountMinor: minor, reason } };
  localStorage.setItem(ownerKey, JSON.stringify(attempt));
  el.disabled = true;
  const r = await rpc('payments.refundCashOnPhone', attempt.body, attempt.key);
  const ambiguous = !r.success && ['E_NETWORK', 'E_UNAUTHORIZED', 'E_TIMEOUT'].includes(r.error?.code);
  if (!ambiguous) localStorage.removeItem(ownerKey);
  if (r.success) {
    if (S.workflowPanel === 'refund' && S.refundPayment?.id === p.id) await paymentDetail(orderId);
    toast('Nağd qaytarma qeydə alındı');
    void loadFloor();
  } else if (S.workflowPanel === 'refund') {
    if (ambiguous) refundForm(p.id);
    el.disabled = false;
    $('#refund-error').textContent = ambiguous ? 'Cavab alınmadı. Eyni qaytarmanın nəticəsini yoxlayın' : errText(r);
  }
}
const receiptCopyKey = orderId => 'ps-receipt-copy:' + (me().id || '') + ':' + orderId;
async function receiptCopy(el) {
  if (el.disabled || !can('receipt.print')) return;
  el.disabled = true;
  const orderId = el.dataset.id;
  const storageKey = receiptCopyKey(orderId);
  const key = localStorage.getItem(storageKey) || 'receipt-copy:' + uuid();
  localStorage.setItem(storageKey, key);
  const r = await rpc('phone.reprintReceipt', { orderId }, key);
  const uncertain = !r.success && ['E_NETWORK', 'E_TIMEOUT', 'E_UNAUTHORIZED'].includes(r.error?.code);
  if (!uncertain) localStorage.removeItem(storageKey);
  const job = r.data || {};
  const failed = job.status === 'failed' || job.status === 'retrying';
  const message = !r.success ? errText(r) : failed ? 'Çek surəti çap olunmadı'
    : job.status === 'completed' ? job.printer === 'virtual' ? 'Çek surəti test faylına yazıldı' : 'Çek surəti çap edildi'
    : 'Çek surəti çap növbəsinə əlavə olundu';
  toast(message, !r.success || failed);
  el.disabled = false;
  el.textContent = uncertain ? 'Çapın nəticəsini yoxla' : 'Çekin surətini çap et';
}

async function fetchAlerts() {
  const r = await rpc('phone.workflowAlerts');
  if (!r.success) return r;
  if (can('inventory.view')) {
    const stock = await rpc('inventory.lowStock', { limit: 100 });
    r.data.stock = stock.success ? (stock.data.ingredients || []).filter(i => i.minQtyMilli > 0) : null;
  }
  return r;
}
async function openAlerts(kind = '') {
  beginWorkflow('alerts', 'Diqqət tələb edənlər');
  const r = await fetchAlerts();
  if (!r.success) return workflowBody('alerts', 'Diqqət tələb edənlər', empty('circle-alert', errText(r)));
  S.alerts = r.data;
  drawAlerts(kind);
}
function drawAlerts(kind = '') {
  const { late, failed, closing, stock } = S.alerts || {};
  const rows = [
    ['late', 'Gecikən yeməklər', (late || []).length, 'chef-hat'],
    ['print', 'Uğursuz çaplar', (failed || []).length, 'receipt-text'],
    ['shift', 'Son növbənin fərqi', closing ? money(closing.varianceMinor) : 'Növbə bağlanmayıb', 'banknote'],
    ...(can('inventory.view') ? [['stock', 'Azalan mallar', Array.isArray(stock) ? stock.length : 'Məlumat yoxdur', 'circle-alert']] : []),
  ];
  if (!kind) return workflowBody('alerts', 'Diqqət tələb edənlər', `<div class="menu-list">${rows.map(([k, title, n, glyph]) =>
    `<button data-act="alerts-detail" data-id="${k}">${icon(glyph)}<span>${title}</span><b class="num wf-right">${esc(n)}</b></button>`).join('')}</div>`);
  const stockQty = minor => (minor / 1000).toLocaleString('az', { maximumFractionDigits: 3 });
  const cards = kind === 'stock' ? (stock || []).map(x => `<article class="wf-card"><b>${esc(x.name)}</b><p>${stockQty(x.qtyMilli)} ${esc(x.unit || '')} · minimum ${stockQty(x.minQtyMilli)}</p></article>`).join('')
    : kind === 'late' ? (late || []).map(x => `<article class="wf-card"><div class="wf-row"><b>${esc(x.tableLabel)}</b>${workflowStatus(mins(x.createdAt), 'warn')}</div><p>${esc(x.itemName)} · hədd ${esc(x.targetMinutes)} dəq</p></article>`).join('')
    : kind === 'print' ? (failed || []).map(x => `<article class="wf-card"><b>${esc(x.printer || 'Printer')}</b><p>${esc(x.lastError || 'Çap alınmadı')} · ${workflowTime(x.createdAt)}</p></article>`).join('')
    : closing ? `<div class="wf-card"><p>${workflowTime(closing.closedAt)}</p><div class="wf-row"><span>Gözlənilən</span><b>${money(closing.expectedMinor)}</b></div><div class="wf-row"><span>Sayılan</span><b>${money(closing.countedMinor)}</b></div><div class="wf-row"><span>Fərq</span><b>${money(closing.varianceMinor)}</b></div></div>` : '';
  workflowBody('alerts', rows.find(row => row[0] === kind)?.[1] || 'Məlumat',
    (cards || empty('circle-check', kind === 'shift' ? 'Növbə bağlanmayıb' : 'Siyahı boşdur'))
    + '<button class="btn btn-quiet" data-act="alerts-back">Xəbərdarlıqlara qayıt</button>');
}

async function loadHome() {
  if (S.homeLoading || S.view !== 'home' || !can('reports.view')) return;
  const session = me().id;
  S.homeLoading = true;
  try {
    const [report, alerts] = await Promise.all([rpc('reports.dashboard'), canAlerts() ? fetchAlerts() : null]);
    if (session !== me().id) return;
    if (report.success) S.homeStats = report.data;
    if (alerts?.success) {
      const d = alerts.data;
      S.homeAlertCount = (d.late?.length || 0) + (d.failed?.length || 0) + (d.stock?.length || 0) + Number(!!d.closing?.varianceMinor);
    }
    if (S.view === 'home' && !sheetRoot.firstElementChild) render();
  } finally { S.homeLoading = false; }
}
function vRoleHome() {
  const role = roleView();
  const stats = S.homeStats;
  const name = me().fullName || '';
  const open = S.floor.tables.filter(t => t.orderId && !t.mergedIntoId);
  const title = { cashier: 'Kassa', manager: 'Növbənin idarəsi', administrator: 'Administrator', owner: 'Restoranın icmalı' }[role] || 'İş ekranı';
  const primary = role === 'cashier'
    ? `<section class="wf-total"><span>Açıq hesablar</span><b class="num">${S.floorLoaded ? open.length : '—'}</b></section>`
    : stats && (role === 'owner' || role === 'manager') ? `<section class="wf-total"><span>${role === 'owner' ? 'Bu gün satış' : 'Mətbəxdə hazırlanır'}</span><b class="num">${role === 'owner' ? money(stats.sales?.todayMinor) : stats.kitchen?.preparing ?? '—'}</b><small>${role === 'owner' ? (stats.sales?.paymentCount || 0) + ' ödəniş' : (stats.kitchen?.ready || 0) + ' hazır'}</small></section>` : '';
  const links = {
    history: canHistory() && workflowLink('payment-history', 'receipt-text', 'Ödəniş tarixçəsi'),
    alerts: canAlerts() && workflowLink('workflow-alerts', 'circle-alert', 'Diqqət tələb edənlər', S.homeAlertCount == null ? '' : S.homeAlertCount + ' qeyd'),
    sales: can('reports.view') && workflowLink('period', 'chart-column', 'Satış hesabatı'),
    cash: can('cash.manage') && workflowLink('expenses', 'banknote', 'Xərclər və kassa'),
    kitchen: can('kds.view') && workflowLink('kitchen', 'chef-hat', 'Mətbəx'),
    staff: can('users.manage') && workflowLink('staff', 'users', 'İşçilər və telefonlar'),
    roles: can('roles.manage') && workflowLink('roles', 'settings', 'Rollar və səlahiyyətlər'),
    journal: can('users.manage') && workflowLink('journal', 'clock', 'Girişlər'),
    ready: canServe() && workflowLink('service-ready', 'hand-platter', 'Hazır yeməklər'),
  };
  const priority = {
    cashier: ['history'],
    manager: ['kitchen', 'ready', 'alerts', 'staff', 'cash', 'sales', 'history'],
    administrator: ['staff', 'roles', 'journal', 'history', 'alerts', 'kitchen', 'ready'],
    owner: ['alerts', 'sales', 'cash', 'history', 'staff', 'kitchen'],
  };
  const tools = (priority[role] || []).map(key => links[key]).filter(Boolean).join('');
  return `<main class="screen floor-screen" data-role-home>
    <header class="bar floor-bar">${brand(B.state().restaurant || 'Restoran POS')}<button class="connection" data-act="diag"><span class="dot ${S.online ? '' : 'off'}"></span>${S.online ? 'Qoşulub' : 'Bağlantı yoxdur'}</button></header>
    <section class="wf-home"><div class="wf-intro"><h1>${esc(title)}</h1><p>${esc(name)}</p></div>${primary}
    <div class="wf-links">${tools || workflowLink('floor-home', 'layout-grid', 'Masalar')}</div>
    ${role === 'cashier' ? `<h2>Ödəniş üçün masalar</h2>${open.length ? open.slice(0, 12).map(t => `<button class="wf-card wf-history" data-act="open" data-id="${esc(t.id)}">
      <span class="wf-row"><b>${esc(t.label)}</b><b class="num">${money(Math.max(0, t.totalMinor - (t.paidMinor || 0)))}</b></span><small>${esc(t.areaName || '')} · Qalıq</small></button>`).join('') : empty('receipt-text', S.floorLoaded ? 'Açıq hesab yoxdur' : 'Hesablar yüklənir')}` : ''}</section>
    <nav class="dock" aria-label="Əsas menyu"><button class="dock-item current" aria-current="page" data-act="role-home">${icon('layout-grid')}<span>İş ekranı</span></button>
    <button class="dock-item" data-act="floor-home">${icon('service-table')}<span>Masalar</span></button>
    ${canManage() ? `<button class="dock-item" data-act="manage">${icon('chart-column')}<span>İdarə</span></button>` : ''}
    <button class="dock-item" data-act="notes">${icon('bell')}<span>Bildirişlər</span>${S.unread ? `<span class="badge">${Math.min(9,S.unread)}</span>` : ''}</button>
    <button class="dock-item" data-act="account">${icon('user')}<span>Profil</span></button></nav>
  </main>`;
}

/* ---------------- data ---------------- */
async function loadMe(first) { // the owner may hand over tables or grant permissions mid-shift
  const r = await rpc('phone.me');
  if (!r.success) return;
  const tables = r.data.tables || [], perms = [...(r.data.permissions || [])].sort();
  if (r.data.user?.role && r.data.user.role !== me().role) {
    const before = startView();
    B.session(B.state().session, { ...me(), role: r.data.user.role });
    if (['floor','home','kitchen'].includes(S.view) && S.view === before) {
      S.view = startView();
      if (S.view === 'kitchen') void loadKitchen();
    }
  }
  const changed = JSON.stringify(tables) !== JSON.stringify(S.myTables) || JSON.stringify(perms) !== JSON.stringify([...S.perms].sort());
  S.myTables = tables; S.perms = new Set(perms);
  localStorage.setItem('ps-tables', JSON.stringify(tables)); localStorage.setItem('ps-perms', JSON.stringify(perms));
  if (changed && !first) { toast('Masalarınız və ya səlahiyyətləriniz yeniləndi'); if (!sheetRoot.innerHTML && document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.id !== 'q') render(); }
}
async function loadFloor() {
  const r = await rpc('tables.list');
  if (r.success) {
    S.floorLoaded = true;
    S.floor = { tables: (r.data.tables || []).filter(t => t.areaId !== 'area-delivery') };
    const ids = new Set(S.floor.tables.filter(t => t.orderId).map(t => t.id));
    for (const id of [...S.ready]) if (!ids.has(id)) S.ready.delete(id);
    if (S.table) { const t = S.floor.tables.find(x => x.id === S.table.id); if (t) S.table = t; }
  }
  if (['floor','home','table'].includes(S.view) && !sheetRoot.innerHTML && document.activeElement?.id !== 'q' && document.activeElement?.tagName !== 'TEXTAREA') render();
}
async function loadMenu() {
  const [c, p, g] = await Promise.all([rpc('catalog.categories'), rpc('catalog.products'), rpc('catalog.modifierGroups')]);
  if (c.success) S.cats = c.data.categories || [];
  if (p.success) S.products = (p.data.products || []).filter(x => x.active !== 0 && !x.archived).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.nameAz.localeCompare(b.nameAz, 'az'));
  if (g.success) S.allGroups = g.data.groups || [];
  S.groups.clear();
  if (p.success && g.success) S.menuAt = Date.now();
  return p.success && g.success;
}
async function groupsFor(id) {
  if (S.groups.has(id)) return S.groups.get(id);
  const r = await rpc('catalog.modifierGroups', { productId: id });
  const list = r.success ? r.data.groups || [] : [];
  S.groups.set(id, list); return list;
}
async function loadBill() {
  if (!S.table?.orderId) { S.bill = null; return; }
  const [r, g] = await Promise.all([rpc('orders.get', { orderId: S.table.orderId }), modern() ? rpc('phone.guests', { orderId: S.table.orderId }) : null]);
  S.bill = r.success ? (r.data.order || r.data) : null;
  if (g?.success) S.guests = g.data.guests || [];
  if (S.bill && !(S.bill.items || []).some(i => i.status === 'ready')) { S.ready.delete(S.table.id); }
  if (S.view === 'table') render();
}

/** The pending cart is an immutable retry payload until the till acknowledges it. */
async function send(tableId = S.table?.id, quiet = false, destination = null) {
  const c = S.carts[tableId];
  const staff = me().id;
  if (!staff || !can('order.create') || !c?.lines.length || S.sending || (quiet && c.pending?.blocked)) return;
  const target = destination || c.pending?.destination || 'cashier';
  if (target === 'kitchen' && !can('order.kitchen.send')) {
    if (c.pending) {
      c.pending.blocked = true;
      c.pending.error = 'Mətbəxə birbaşa göndərmək üçün səlahiyyət lazımdır. Sifarişi kassaya göndərə bilərsiniz.';
      saveCarts();
    }
    if (!quiet) toast('Mətbəxə göndərmək üçün səlahiyyət lazımdır.', true);
    return;
  }
  const here = () => S.view === 'table' && S.table?.id === tableId;
  const current = () => staff === me().id && S.carts[tableId] === c;
  const resumed = !!c.pending;
  if (here() && !resumed) {
    const note = $('#order-note')?.value;
    if (note != null) c.note = note;
  }
  const id = c.pending?.id || uuid();
  c.pending = { ...c.pending, id, destination: target, stage: c.pending?.stage || 'accept',
    label: c.pending?.label || S.floor.tables.find(t => t.id === tableId)?.label || 'Masa',
    at: Date.now(), error: '', blocked: false };
  const p = c.pending;
  c.queued = true;
  S.sending = true;
  S.sendError = '';
  saveCarts();
  if (here()) { render(); if ($('#cart-body')) refreshCartSheet(); }

  const fail = (result, retryable = ['E_NETWORK', 'E_TIMEOUT'].includes(result.error?.code)) => {
    if (!current()) return;
    p.error = errText(result);
    p.blocked = !retryable;
    saveCarts();
    if (here()) {
      S.sendError = p.error;
      render();
      if ($('#cart-body')) refreshCartSheet();
    }
    if (!quiet || !retryable) toast(retryable ? 'Sifariş növbədə saxlanıldı' : p.error, true);
  };
  try {
    const hasSend = target === 'kitchen' && c.lines.some(l => !l.hold);
    let confirmed = false;
    if (resumed) {
      const status = await rpc('waiter.status', { externalId: id });
      if (!current()) return;
      if (!status.success && status.error?.code !== 'E_UNKNOWN_METHOD') return fail(status);
      if (status.data?.accepted) {
        if (!p.orderId) p.stage = 'details';
        Object.assign(p, { orderId: status.data.orderId, itemIds: status.data.itemIds, orderNumber: status.data.orderNumber });
        const items = new Map((status.data.items || []).map(item => [item.id, item.status]));
        confirmed = p.stage === 'submit' && (items.size ? c.lines.every((line, index) => {
          const state = items.get(p.itemIds[index]);
          return line.hold ? ['held','sent','ready','served'].includes(state) : ['sent','ready','served'].includes(state);
        }) : hasSend && status.data.kitchenSent && c.lines.every(l => !l.hold));
        saveCarts();
      }
    }
    if (!p.orderId) {
      const lines = c.lines.map(l => ({ productId: l.productId, qty: l.qty, modifiers: l.modifiers, note: l.note, unitPriceMinor: l.unitPriceMinor, modifierPriceMinor: l.modifierPriceMinor }));
      const r = await rpc('waiter.accept', { externalId: id, tableId, note: String(c.note || '').slice(0, 1400), lines }, 'waiter:' + id);
      if (!current()) return;
      if (!r.success) {
        if (/qiymət/i.test(r.error?.message || '') && r.error?.code !== 'E_NETWORK') p.canReview = true;
        return fail(r);
      }
      Object.assign(p, { stage: 'details', orderId: r.data.orderId, itemIds: r.data.itemIds || [], orderNumber: r.data.orderNumber });
      saveCarts();
    }
    if (p.stage === 'details') {
      for (const [i, l] of c.lines.entries()) {
        const itemId = p.itemIds?.[i];
        if (!itemId) continue;
        for (const [method, fields] of [
          ...(l.seat ? [['orders.setItemSeat', { seat: l.seat }]] : []),
          ...(l.hold ? [['orders.holdItem', { held: true }]] : []),
        ]) {
          const r = await rpc(method, { orderId: p.orderId, itemId, ...fields }, method + ':' + id + ':' + i);
          if (!current()) return;
          if (!r.success) return fail(r);
        }
      }
      if (c.guests?.length) {
        const r = await rpc('phone.guestsSave', { orderId: p.orderId, guests: c.guests });
        if (!current()) return;
        if (!r.success) return fail(r);
      }
      p.stage = 'submit';
      saveCarts();
    }
    if (hasSend && !confirmed) {
      const itemIds = c.lines.flatMap((line, index) => !line.hold && p.itemIds?.[index] ? [p.itemIds[index]] : []);
      const r = await rpc('orders.submitFromPhone', { orderId: p.orderId, itemIds }, 'waiter-kitchen:' + id);
      if (!current()) return;
      if (!r.success) return fail(r);
      p.orderNumber ||= r.data?.order?.orderNumber ?? r.data?.orderNumber;
    }
    if (S.features.queue) {
      rememberDelivery({ id, label: p.label, orderId: p.orderId, orderNumber: p.orderNumber, at: Date.now(), destination: target, held: !hasSend });
    }
    delete S.carts[tableId];
    saveCarts();
    if (S.workflowPanel === 'queue') drawQueue();
    if (here() && S.workflowPanel !== 'queue') {
      closeSheet();
      S.table = { ...S.table, orderId: p.orderId };
      S.seat = 0; S.tab = 'bill'; S.sideTab = 'bill'; S.bill = null;
      render();
      void loadBill();
    }
    const message = target === 'cashier' ? 'Sifariş kassaya göndərildi' : !hasSend ? 'Sonra göndərmək üçün saxlanıldı' : c.lines.some(l => l.hold)
      ? 'Mətbəxə göndərildi · saxlanmış məhsullar gözləyir' : 'Sifariş mətbəxə göndərildi';
    toast(message, false, S.features.queue);
    navigator.vibrate?.(40);
    void loadFloor();
    if (S.online) setTimeout(retryQueued, 250);
  } finally {
    S.sending = false;
    if (S.workflowPanel === 'queue') drawQueue();
    else if (here()) render();
  }
}
function retryQueued() {
  if (S.sending || !B.state().session || !S.online || !can('order.create')) return;
  const id = Object.keys(S.carts).find(k => S.carts[k].pending && !S.carts[k].pending.blocked && S.carts[k].lines?.length);
  if (id) void send(id, true);
}
async function repriceLine(line) {
  const product = S.products.find(p => p.id === line.productId && p.available && !p.soldOut);
  if (!product) return null;
  const groups = (await rpc('catalog.modifierGroups', { productId: product.id }));
  if (!groups.success) return null;
  const modifiers = (groups.data.groups || []).flatMap(group => group.modifiers || []);
  const selected = line.modifiers.map(id => modifiers.find(m => m.id === id && m.available !== 0));
  if (selected.some(m => !m)) return null;
  return { ...line, unitPriceMinor: product.priceMinor,
    modifierPriceMinor: selected.reduce((total, m) => total + (m.priceDeltaMinor || 0), 0) };
}

/* ---------------- events (tables, kitchen, guests) ---------------- */
function absorbNotes(list) { // after a restart the floor still shows what rang in the last minutes
  for (const n of list) { if (!n.tableId) continue; const age = Date.now() - n.at;
    if (n.kind === 'ready' && age < 20 * 60e3) S.ready.add(n.tableId);
    if ((n.kind === 'call' || n.kind === 'bill') && age < 10 * 60e3) S.calls.set(n.tableId, n.kind);
    if (n.kind === 'paid') S.calls.delete(n.tableId); }
  S.unread = list.filter(n => !n.seen).length;
}
function onEvent(e) {
  if (!e) return;
  if (e.event === 'session.ended') {
    if (!B.state().session && ['floor', 'home', 'table', 'kitchen'].includes(S.view)) {
      returnToPin('Kassa sessiyanı bağladı. Növbəyə davam etmək üçün PIN-i yazın.');
    }
    return;
  }
  if (e.event === 'kds.updated' && S.view === 'kitchen') { clearTimeout(S.kdsT); S.kdsT = setTimeout(loadKitchen, 300); }
  if (e.event === 'kds.updated' && canServe()) {
    clearTimeout(S.serviceRefresh);
    S.serviceRefresh = setTimeout(() => void openReady(false), 350);
  }
  if (['tables.updated','kds.updated','orders.updated','print.updated'].includes(e.event) && S.view === 'home') {
    clearTimeout(S.homeT); S.homeT = setTimeout(loadHome, 350);
  }
  if (e.event === 'tables.updated' || e.event === 'kds.updated') { clearTimeout(S.floorT); S.floorT = setTimeout(() => { loadFloor(); if (S.view === 'table' && (S.tab === 'bill' || S.sideTab === 'bill')) loadBill(); }, 300); }
  if (e.event === 'waiter.notify') {
    const n = e.payload;
    if (n.kind === 'ready' && n.tableId && !canServe()) S.ready.add(n.tableId);
    if (n.kind === 'paid' && n.tableId) S.calls.delete(n.tableId);
    if ((n.kind === 'call' || n.kind === 'bill') && n.tableId) { S.calls.set(n.tableId, n.kind); setTimeout(() => { S.calls.delete(n.tableId); if (S.view === 'floor') render(); }, 10 * 60e3); }
    S.unread += 1;
    if (!native) { const list = web.notes(); list.unshift(n); localStorage.setItem('ps-notes', JSON.stringify(list.slice(0, 50))); toast(n.title); }
    if (!sheetRoot.innerHTML && ['floor','home','table'].includes(S.view)) render();
  }
}
async function webPoll() { // desktop stand-in for the Android service's long-poll
  while (!native && B.state().session) {
    const r = await B.call('/events?since=' + S.seq);
    if (r && typeof r.seq === 'number') { if (S.seq >= 0) for (const e of r.events || []) onEvent(e); S.seq = r.seq; } else await new Promise(f => setTimeout(f, 3000));
  }
}

/* ---------------- QR scan ---------------- */
let stream, scanTimer;
async function startScan() {
  const video = $('#cam');
  try {
    const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
    if ($('#cam') !== video) { next.getTracks().forEach(t => t.stop()); return; }
    stream = next;
    video.srcObject = stream; await video.play();
  } catch {
    if ($('#cam') !== video) return;
    stopScan();
    actions['pair-back']();
    return toast('Kamera icazəsini telefonun parametrlərində açın.', true);
  }
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  const tick = () => {
    if (!stream) return;
    if (video.readyState >= 2 && window.jsQR) {
      const w = canvas.width = Math.min(720, video.videoWidth), h = canvas.height = Math.round(video.videoHeight * w / video.videoWidth);
      ctx.drawImage(video, 0, 0, w, h);
      const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
      if (code?.data) return paired(code.data);
    }
    scanTimer = setTimeout(tick, 160);
  };
  tick();
}
function stopScan() { clearTimeout(scanTimer); stream?.getTracks().forEach(t => t.stop()); stream = null; }
function paired(text) {
  stopScan();
  const r = B.pair(text);
  if (!r.ok) { actions['pair-back'](); return toast(r.error || 'QR kod tanınmadı.', true); }
  sessionVersion += 1;
  S.online = true; S.pin = ''; S.loginError = ''; S.pairError = '';
  navigator.vibrate?.(60); S.view = 'login'; render(); toast('Telefon kassaya qoşuldu');
}

/* ---------------- actions ---------------- */
function openTableFromWorkflow(el) {
  if (!S.floor.tables.some(table => table.id === el.dataset.id)) return;
  closeSheet(true);
  actions.open(el, true);
}
async function platformLogin(pin) {
  const adminKey = B.state().platformAdminKey;
  if (!adminKey || !crypto.subtle) return { success: false, error: { message: 'Kassadakı yeni qoşulma QR kodunu skan edin.' } };
  try {
    const key = await crypto.subtle.importKey(
      'spki', Uint8Array.from(atob(adminKey), c => c.charCodeAt(0)),
      { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'],
    );
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
    const encoder = new TextEncoder();
    const claim = encoder.encode(JSON.stringify({ pin, nonce, at: Date.now() }));
    let encrypted;
    try {
      encrypted = await crypto.subtle.encrypt({ name: 'RSA-OAEP', label: encoder.encode('possistem-phone-platform-pin-v1') }, key, claim);
    } finally { claim.fill(0); }
    const envelope = btoa(String.fromCharCode(...new Uint8Array(encrypted)));
    const result = await rpc('auth.phonePlatformPin', { envelope });
    if (result.success && result.data?.proof !== nonce) {
      return { success: false, error: { message: 'Kassanın POSSİSTEM giriş cavabı təsdiqlənmədi.' } };
    }
    if (result.error?.code === 'E_UNAUTHORIZED') {
      return { success: false, error: { message: 'POSSİSTEM girişi üçün Restoran POS-u yeniləyin.' } };
    }
    return result;
  } catch {
    return { success: false, error: { message: 'Təhlükəsiz giriş alınmadı. Qoşulma QR kodunu yeniləyin.' } };
  }
}
async function login() {
  const platform = S.platformLogin;
  if (S.loggingIn || S.pin.length !== (platform ? 10 : 6)) return;
  const pin = S.pin;
  const attempt = ++loginAttempt;
  S.loggingIn = true; S.loginError = ''; render();
  const r = platform ? await platformLogin(pin) : await rpc('auth.phonePin', { pin });
  if (attempt !== loginAttempt || S.view !== 'login') return;
  S.loggingIn = false; S.pin = '';
  if (!r.success) {
    S.loginError = r.error?.message || (r.error?.code === 'E_NETWORK' ? 'Kassaya qoşulmaq olmur.' : 'Daxil olmaq alınmadı.');
    S.pinShake = true; render(); navigator.vibrate?.([30, 40, 30]); setTimeout(() => { S.pinShake = false; }, 450); return;
  }
  if (platform) { render(); return adminSheet(); }
  S.myTables = r.data.tables || []; localStorage.setItem('ps-tables', JSON.stringify(S.myTables));
  S.perms = new Set(r.data.permissions || []); localStorage.setItem('ps-perms', JSON.stringify([...S.perms]));
  S.filter = S.myTables.length ? 'mine' : 'all';
  logLogin({ name: r.data.user.fullName, role: r.data.user.role });
  sessionVersion += 1;
  B.session(r.data.token, r.data.user); loadCarts(); S.view = startView(); render(); if (S.view === 'kitchen') loadKitchen(); toast(r.data.user.fullName + (r.data.user.role ? ' · ' + roleName(r.data.user.role) : ''));
  await Promise.all([loadFloor(), loadMenu(), loadFeatures()]); render(); retryQueued(); S.seq = -1; webPoll(); refresher();
}
let loginAttempt = 0;
function resetPin() {
  loginAttempt += 1;
  S.loggingIn = false; S.pin = ''; S.loginError = ''; S.pinShake = false;
}
/** This phone's own record of who signed in (super admin sees it); the till keeps the full journal. */
const logins = () => JSON.parse(localStorage.getItem('ps-logins') || '[]');
const logLogin = x => localStorage.setItem('ps-logins', JSON.stringify([{ at: Date.now(), ...x }, ...logins()].slice(0, 20)));
function pinKey(d) {
  if (S.view !== 'login' || S.loggingIn || sheetRoot.firstElementChild) return;
  if (S.platformLogin && !B.state().platformAdminKey) return;
  const length = S.platformLogin ? 10 : 6;
  if (d === 'del') S.pin = S.pin.slice(0, -1); else if (S.pin.length < length) S.pin += String(d);
  S.loginError = ''; navigator.vibrate?.(8); render();
  if (S.pin.length === length) login();
}

/* ---------------- connection check + self-update banner ---------------- */
async function diagSheet() {
  const check = {};
  S.connectionCheck = check;
  const draw = r => sheet(`<header class="sheet-head"><div class="grow"><h2 id="sheet-title">Bağlantı yoxlaması</h2><p>${r ? esc(r.verdict || '') : 'Wi-Fi və internet yolu yoxlanılır…'}</p></div><button class="icon-btn" data-act="close-sheet" aria-label="Bağla">${icon('x')}</button></header>
    <div class="sheet-body">${r ? `<ol class="diag">${(r.steps || []).map(x => `<li class="${x.ok === true ? 'ok' : x.ok === false ? 'bad' : 'info'}">${icon(x.ok === true ? 'circle-check' : x.ok === false ? 'circle-alert' : 'info', 'sm')}<div><b>${esc(x.title)}</b><span>${esc(x.detail)}</span></div></li>`).join('')}</ol>
      <button class="btn btn-ghost btn-block" data-act="diag">${icon('refresh-cw')}Yenidən yoxla</button>` : `<div class="empty">${icon('refresh-cw', 'spin')}<b>Yoxlanılır</b><span>Bir neçə saniyə çəkir.</span></div>`}</div>`);
  draw(null);
  const r = await B.diagnose();
  if (S.connectionCheck === check && sheetRoot.querySelector('#sheet-title')?.textContent === 'Bağlantı yoxlaması') draw(r);
}
window.psUpdate = text => {
  let bar = document.getElementById('update-bar');
  if (!text) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'update-bar'; bar.setAttribute('role', 'status'); document.body.appendChild(bar); }
  bar.innerHTML = icon('download', 'sm') + '<span>' + esc(text) + '</span>';
};
document.addEventListener('keydown', ev => { if (S.view !== 'login') return; if (/^[0-9]$/.test(ev.key)) pinKey(ev.key); else if (ev.key === 'Backspace') pinKey('del'); });

const actions = {
  scan: () => {
    if (S.view !== 'code') S.scanFrom = S.view === 'login' ? 'login' : 'pair';
    S.pairError = ''; resetPin();
    if (!native && location.search.includes('pair=auto')) return fetch('/__pairing').then(r => r.text()).then(paired);
    S.view = 'scan'; render();
  },
  'pair-back': () => { stopScan(); S.view = S.scanFrom; render(); },
  code: () => {
    if (S.view !== 'scan') S.scanFrom = S.view === 'login' ? 'login' : 'pair';
    stopScan(); S.code = ''; S.codeError = ''; S.codeBusy = false; S.view = 'code'; render();
  },
  'code-key': el => codeKey(el.dataset.d),
  'code-del': () => codeKey('del'),
  'pin-mode': () => { S.platformLogin = !S.platformLogin; resetPin(); render(); },
  login,
  'order-queue': openQueue,
  'queue-retry': el => send(el.dataset.id),
  'queue-restore': restoreCart,
  'queue-review': el => reviewQueue(el.dataset.id),
  'service-ready': () => openReady(),
  'serve-item': serveItem,
  'payment-history': () => openPaymentHistory(),
  'history-filter': el => { S.historyFilter = el.dataset.id; void openPaymentHistory(false); },
  'payment-detail': el => paymentDetail(el.dataset.id),
  'history-open-table': openTableFromWorkflow,
  'receipt-copy': receiptCopy,
  'refund-open': el => refundForm(el.dataset.id),
  'refund-back': () => paymentDetail(S.historyOrderId),
  'refund-send': submitRefund,
  'workflow-alerts': () => openAlerts(),
  'alerts-detail': el => drawAlerts(el.dataset.id),
  'alerts-back': () => drawAlerts(),
  'floor-home': () => { S.view = 'floor'; render(); window.scrollTo(0, 0); },
  'role-home': () => { S.view = startView(); render(); window.scrollTo(0, 0); void loadHome(); },
  area: el => { S.area = el.dataset.id; render(); },
  filter: el => { S.filter = el.dataset.id; render(); },
  takeaway: async () => {
    if (S.takeawayBusy) return; S.takeawayBusy = true; render();
    const r = await rpc('takeaway.start', {}); S.takeawayBusy = false;
    if (!r.success) { render(); return toast(r.error?.message || 'Paket sifarişi açılmadı', true); }
    await loadFloor(); const t = S.floor.tables.find(x => x.id === r.data.tableId);
    if (!t) return render();
    const el = document.createElement('i'); el.dataset.id = t.id; actions.open(el); S.tab = 'menu'; S.sideTab = 'cart'; render();
  },
  open: (el, replaceHistory) => { const selected = S.floor.tables.find(t => t.id === el.dataset.id); if (!selected) return; S.returnView = S.view; S.table = selected; S.seat = 0; S.guests = []; S.tab = S.table.orderId && !cart().lines.length ? 'bill' : 'menu'; S.sideTab = cart().lines.length || !S.table.orderId ? 'cart' : 'bill'; S.bill = null; S.q = ''; S.sendError = ''; S.calls.delete(S.table.id); history[replaceHistory === true ? 'replaceState' : 'pushState']({ table: 1 }, ''); S.view = 'table'; render(); window.scrollTo(0, 0); loadBill(); if (Date.now() - (S.menuAt || 0) > 120000) loadMenu().then(render); },
  back: () => history.back(),
  refresh: async () => { await Promise.all([loadMenu(), loadFloor()]); await loadBill(); toast('Yeniləndi'); },
  tab: el => { S.tab = el.dataset.id; render(); if (S.tab === 'bill') loadBill(); },
  side: el => { S.sideTab = el.dataset.id; render(); if (S.sideTab === 'bill') loadBill(); },
  cat: el => { S.cat = el.dataset.id; render(); },
  'clear-search': () => { S.q = ''; render(); $('#q')?.focus({ preventScroll: true }); },
  product: async el => { const p = S.products.find(x => x.id === el.dataset.id); if (!p) return; const tableId = S.table?.id; const g = await groupsFor(p.id); if (tableId !== S.table?.id || S.carts[tableId]?.pending) return; if (!g.length) { addLine(p, 1, [], [], 0, ''); navigator.vibrate?.(15); render(); } else productSheet(p); },
  inc: el => { const p = S.products.find(x => x.id === el.dataset.id); addLine(p, 1, [], [], 0, ''); render(); },
  dec: el => { const c = cart(), i = c.lines.findLastIndex(l => l.productId === el.dataset.id && !l.modifiers.length && !l.note); if (i < 0) return; if (--c.lines[i].qty <= 0) c.lines.splice(i, 1); saveCarts(); render(); },
  opt: el => { const k = S.pick, g = k.groups.find(x => x.id === el.dataset.g), set = k.sel.get(g.id), id = el.dataset.id; k.note = $('#pick-note')?.value || ''; if ((g.maxSelect || 1) <= 1) { const had = set.has(id); set.clear(); if (!had || Math.max(g.minSelect || 0, g.required ? 1 : 0)) set.add(id); } else if (set.has(id)) set.delete(id); else if (set.size < g.maxSelect) set.add(id); else return toast('Ən çox ' + g.maxSelect + ' seçim olar', true); drawPick(); },
  'pick-inc': () => { S.pick.note = $('#pick-note')?.value || ''; S.pick.qty = Math.min(20, S.pick.qty + 1); drawPick(); },
  'pick-dec': () => { S.pick.note = $('#pick-note')?.value || ''; S.pick.qty = Math.max(1, S.pick.qty - 1); drawPick(); },
  'pick-add': () => { const k = S.pick, t = pickTotals(); addLine(k.p, k.qty, t.ids, t.names, t.delta, ($('#pick-note')?.value || '').trim().slice(0, 200)); closeSheet(); navigator.vibrate?.(15); render(); },
  cart: cartSheet,
  'line-inc': el => { const l = cart().lines[+el.dataset.i]; l.qty = Math.min(20, l.qty + 1); saveCarts(); sheetRoot.innerHTML ? refreshCartSheet() : render(); if (sheetRoot.innerHTML) render(); },
  'line-dec': el => { const c = cart(), i = +el.dataset.i; if (--c.lines[i].qty <= 0) c.lines.splice(i, 1); saveCarts(); if (sheetRoot.innerHTML) { refreshCartSheet(); render(); } else render(); },
  'line-note': el => { cart().note = $('#order-note')?.value ?? cart().note; closeSheet(); setTimeout(() => noteSheet(+el.dataset.i), 150); },
  'line-note-save': el => { const c = cart(), l = c.lines[+el.dataset.i]; l.note = ($('#line-note')?.value || '').trim().slice(0, 200); l.key = l.productId + '|' + l.modifiers.slice().sort().join(',') + '|' + l.note + '|' + (l.seat || 0); saveCarts(); closeSheet(); render(); },
  send: () => send(S.table?.id, false, 'cashier'),
  'send-kitchen': () => send(S.table?.id, false, 'kitchen'),
  void: el => { const item = (S.bill?.items || []).find(i => i.id === el.dataset.id); if (item) voidSheet(item); },
  'void-inc': () => { S.voidItem.qty = Math.min(S.voidItem.item.quantity, S.voidItem.qty + 1); S.voidDraw(); },
  'void-dec': () => { S.voidItem.qty = Math.max(1, S.voidItem.qty - 1); S.voidDraw(); },
  'void-reason': el => { S.voidItem.reason = el.dataset.r; S.voidDraw(); },
  'void-go': async () => { const v = S.voidItem; const r = await rpc('orders.voidItem', { orderId: S.table.orderId, itemId: v.item.id, quantity: v.qty, reason: v.reason }, 'void:' + v.item.id + ':' + v.qty + ':' + Date.now()); if (!r.success) return toast(errText(r), true); closeSheet(); toast('Ləğv edildi, mətbəxə xəbər getdi'); await loadFloor(); loadBill(); },
  'print-bill': async () => { S.printing = true; render(); const r = await rpc('print.enqueue', { kind: 'customer_bill', orderId: S.table.orderId }, 'bill:' + S.table.orderId + ':' + Math.floor(Date.now() / 10000)); S.printing = false; if (!r.success) { render(); return toast(errText(r), true); } toast('Hesab kassada çap olunur'); await loadFloor(); render(); },
  transfer: transferSheet,
  'transfer-go': async el => { const to = el.dataset.id, from = S.table; if (S.carts[to]?.lines?.length) return toast('Hədəf masada saxlanılmış səbət var', true); const r = await rpc('tables.transfer', { fromTableId: from.id, toTableId: to }, 'transfer:' + from.id + ':' + to + ':' + Math.floor(Date.now() / 10000)); if (!r.success) return toast(errText(r), true); closeSheet(); if (S.carts[from.id]) { S.carts[to] = S.carts[from.id]; delete S.carts[from.id]; saveCarts(); } await loadFloor(); S.table = S.floor.tables.find(t => t.id === to) || S.table; S.bill = null; render(); loadBill(); toast(from.label + ' → ' + S.table.label + ' köçürüldü'); },
  notes: notesSheet,
  'note-open': el => { const id = el.dataset.id; closeSheet(); if (!id) return; const t = S.floor.tables.find(x => x.id === id); if (t) { const b = document.createElement('button'); b.dataset.id = id; actions.open(b); } },
  account: accountSheet,
  pin: el => pinKey(el.dataset.d),
  'pin-del': () => pinKey('del'),
  diag: diagSheet,
  'check-update': () => { closeSheet(); B.update(); },
  'test-alert': () => B.test(),
  'notif-settings': () => B.settings(),
  logout: () => {
    const u = me();
    if (u.fullName) logLogin({ name: u.fullName, role: u.role, out: true });
    void rpc('auth.logout');
    returnToPin();
  },
  ...MORE, ...MORE2,
  'admin-switch': async () => { await leaveRestaurant(); toast('Restorandan çıxıldı. Yeni kassanın QR kodunu skan edin'); actions.scan(); },
  'admin-unpair': async () => { await leaveRestaurant(); S.view = 'pair'; render(); toast('Telefon restorandan ayrıldı'); },
  'close-sheet': (el, ev) => { if (el.classList.contains('scrim') && ev.target !== el) return; closeSheet(); },
};
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return;
  if (S.view === 'table' && S.carts[S.table?.id]?.pending &&
      /^(product|inc|dec|pick-add|line-inc|line-dec|line-note|line-note-save|line-hold|guests|guest-save|guests-save|transfer|transfer-go|merge|merge-go)$/.test(el.dataset.act)) {
    toast('Sifariş növbədədir. Dəyişməzdən əvvəl nəticəni yoxlayın', true);
    return;
  }
  const fn = actions[el.dataset.act]; if (fn) { if (el.dataset.act !== 'close-sheet') ev.stopPropagation(); fn(el, ev); }
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'q' && !ev.isComposing) {
    S.q = ev.target.value;
    renderSearch();
  }
  if (ev.target.id === 'order-note' && !cart().pending) { cart().note = ev.target.value; saveCarts(); }
  if (ev.target.id === 'pay-amount' || ev.target.id === 'pay-given') { S.pay[ev.target.id === 'pay-amount' ? 'amount' : 'given'] = ev.target.value; payRefresh(); }
  if (ev.target.id === 'disc-target') S.disc.target = ev.target.value;
  if (ev.target.id === 'chat-in') S.chatDraft = ev.target.value;
});
document.addEventListener('compositionend', ev => {
  if (ev.target.id === 'q') {
    S.q = ev.target.value;
    renderSearch();
  }
});
function renderSearch() {
  const field = $('#q'), menu = field?.closest('.menu');
  if (!menu) return;
  const updated = document.createElement('template');
  updated.innerHTML = vMenu();
  const next = updated.content.querySelector('.menu');
  const search = field.parentElement;
  const clear = next.querySelector('[data-act="clear-search"]');
  search.querySelector('[data-act="clear-search"]')?.remove();
  if (clear) search.append(clear);
  while (search.nextSibling) search.nextSibling.remove();
  search.after(...Array.from(next.children).slice(1));
}
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeSheet(); if (ev.key === 'Enter' && !ev.shiftKey && ev.target.id === 'chat-in' && !ev.isComposing) { ev.preventDefault(); chatSend(ev.target.value); } });
window.addEventListener('popstate', () => {
  if (S.skipPop) { S.skipPop = false; return; }
  if (sheetRoot.innerHTML) return closeSheet(true);
  if (S.view === 'table') { S.view = S.returnView || 'floor'; S.table = null; render(); loadFloor(); }
});
window.psBack = () => { // Android back button
  if (sheetRoot.innerHTML) { closeSheet(); return true; }
  if (S.view === 'table') { history.back(); return true; }
  if (S.view === 'scan' || S.view === 'code') { actions['pair-back'](); return true; }
  return false;
};
window.psResume = () => { if (S.view === 'kitchen') loadKitchen(); if (['floor','home','table'].includes(S.view)) { retryQueued(); S.notes = B.notes(); absorbNotes(S.notes); loadMe(); loadFloor(); } };
window.psOpenTable = id => { const t = S.floor.tables.find(x => x.id === id); if (t && S.view !== 'login') { closeSheet(); const b = document.createElement('button'); b.dataset.id = id; actions.open(b); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) window.psResume(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => B.bars(e.matches));

/* ---------------- boot ---------------- */
function refresher() { if (S.refreshing) return; S.refreshing = setInterval(() => { if (document.hidden) return; if (S.view === 'kitchen') { loadKitchen(); loadMe(); } if (['floor','home','table'].includes(S.view)) { loadFloor(); loadMe(); retryQueued(); if (S.view === 'home') loadHome(); } }, 20000); }
(async () => {
  const sprite = await fetch('icons.svg').then(r => r.text()).catch(() => '');
  document.body.insertAdjacentHTML('afterbegin', sprite);
  B.bars(matchMedia('(prefers-color-scheme: dark)').matches);
  const st = B.state();
  if (!st.paired) { S.view = 'pair'; return render(); }
  if (!st.session) { S.view = 'login'; return render(); }
  loadCarts(); S.view = startView(); render(); if (S.view === 'kitchen') loadKitchen();
  S.notes = B.notes(); absorbNotes(S.notes);
  await Promise.all([loadFloor(), loadMenu(), loadMe(true), loadFeatures()]); if (!S.myTables.length) S.filter = 'all'; render(); retryQueued(); webPoll();
  refresher();
})();
})();
