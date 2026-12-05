'use strict';
/**
 * Waiter phones (Android "POSSİSTEM Ofisiant") on the restaurant LAN.
 *
 * Same transport as the PC terminals: POST /rpc and GET /events on port 43180,
 * signed HMAC-SHA256(ts + "." + body) in x-ps-ts / x-ps-sig. The key is not
 * the customer's LAN key: it is a phone key the owner shows as a QR in
 * Parametrlər → Ofisiant telefonları, and it opens only the methods below.
 *
 * Sign-in is the 6-digit PIN the owner gave each waiter on that page (stored as
 * an HMAC under a till-only key; a phone is locked for 5 minutes after 5 misses,
 * the whole till for 2 minutes after 20). Every call after it runs as that waiter
 * (x-ps-session), so a lost phone can neither act as the manager nor reach
 * reports, cash or settings. "Açarı yenilə" unpairs every phone.
 *
 * Off the restaurant Wi-Fi the phone sends the same signed request through
 * possistem.az: the server queues it as a licence-signed "waiter.phone" command,
 * the till answers it here (relay) and checks the phone's signature itself, so
 * the server can carry calls but cannot make them.
 *
 * The owner also hands tables to waiters (Masa 1–10 → Elvin): a table's dish
 * ready at the pass, a guest calling or paying from its QR ring the waiters it
 * belongs to; tables with no waiter ring everyone.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');

// The core still checks every call against the employee's role: void, transfer, discount, payment,
// split and reports only work once the owner grants that permission to the role (İşçilər → Rollar).
// Settings, staff, stock, refunds, Z close and data wipe stay on the computer.
const STAFF = new Set(['tables.list', 'catalog.categories', 'catalog.products', 'catalog.modifierGroups',
  'orders.get', 'waiter.identity', 'staff.identity', 'waiter.accept', 'waiter.status', 'orders.submitFromPhone',
  'orders.voidItem', 'tables.transfer', 'print.enqueue', 'takeaway.start',
  'orders.setGuestCount', 'orders.setItemSeat', 'orders.holdItem', 'orders.applyDiscount', 'tables.merge',
  'payments.list', 'payments.createCash', 'payments.createCard', 'payments.splitBill',
  'orders.list', 'reports.dashboard',
  // Manager on the phone (each still needs its permission at the core): period sales, best sellers, X report,
  // expenses (cash movements), roles, kitchen tickets, low stock.
  'reports.period', 'reports.topProducts', 'reports.x', 'cash.list', 'cash.movement', 'cashAccounts.list',
  'roles.list', 'roles.save', 'kds.list', 'kds.setStatus', 'inventory.lowStock']);
// Money on the phone: the role needs payment.take, and the owner switches it on per person
// ("Telefonda ödəniş alsın"; off for the waiter role unless switched on, so a waiter asks the cashier).
const PAY = new Set(['payments.createCash', 'payments.createCard', 'payments.splitBill']);
const FORWARD = new Set(['tables.updated', 'kds.updated', 'orders.updated', 'print.updated']);
const SESSION_MS = 16 * 3600e3;
const FRESH_MS = 5 * 60e3;
const PIN = /^\d{6}$/;
const PLATFORM_PIN = /^\d{10}$/;
const PLATFORM_ENVELOPE_LABEL = Buffer.from('possistem-phone-platform-pin-v1');
const PLATFORM_MAX_AGE = 120_000;
const PLATFORM_LOCK_MS = 300_000;
/** 111111, 123456, 987654 … are the first PINs anyone tries. */
const weakPin = p => /^(\d)\1{5}$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);

const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

function phones({ file, invoke, log = () => {}, assistant = null, verifyPlatformPin = null, onOrder = null }) {
  let cfg = { enabled: false, key: '', name: '', staff: {}, pinKey: '', cloud: null, journal: [], guests: {} };
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  cfg.staff ||= {}; cfg.journal ||= []; cfg.guests ||= {};
  if (!cfg.pinKey) cfg.pinKey = crypto.randomBytes(32).toString('hex');
  const pinTag = pin => crypto.createHmac('sha256', cfg.pinKey).update('pin:' + pin).digest('hex');
  let tillMisses = [], tillLockUntil = 0;
  let platformFailures = [], platformChecking = false;
  const platformNonces = new Map();
  const tokenHash = token => crypto.createHash('sha256').update(token).digest('hex');
  const sessions = new Map();
  for (const [hash, saved] of Object.entries(cfg.phoneSessions || {})) {
    if (/^[0-9a-f]{64}$/.test(hash) && saved?.expires > Date.now() && cfg.staff[saved.userId]) {
      sessions.set(hash, { ...saved, perms: null });
    }
  }
  delete cfg.phoneSessions;
  const events = [];
  const waiters = [];
  const notified = new Set();
  const pending = new Map();
  const misses = new Map();
  const labels = new Map(); // tableId -> label, refreshed whenever a phone reads the floor
  let seq = 0;

  /** Who signed in on which phone, and every wrong PIN: Parametrlər → Personal telefonları → Girişlər. */
  const journal = e => { cfg.journal.unshift({ at: Date.now(), ...e }); cfg.journal.length = Math.min(cfg.journal.length, 300); save(); };
  const save = () => {
    const phoneSessions = Object.create(null);
    for (const [hash, s] of sessions) {
      if (s.expires <= Date.now()) {
        sessions.delete(hash);
        continue;
      }
      const { userId, fullName, device, model, via, expires } = s;
      phoneSessions[hash] = { userId, fullName, device, model, via, expires };
    }
    const temporary = file + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify({ ...cfg, phoneSessions }), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporary, file);
    } catch (e) { log('phones_save_failed', e.message); }
  };
  const sign = (ts, body) => crypto.createHmac('sha256', cfg.key).update(ts + '.' + body).digest('hex');
  const json = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) }); res.end(b); };
  const fail = (code, message) => ({ success: false, data: null, error: { code, message, retryable: false } });
  const ok = data => ({ success: true, data, error: null });

  function signed(headers, body) {
    const ts = headers['x-ps-ts'], sig = headers['x-ps-sig'];
    if (!cfg.enabled || !cfg.key || typeof ts !== 'string' || typeof sig !== 'string') return false;
    if (Math.abs(Date.now() - Number(ts)) > 120000) return false;
    const want = sign(ts, body);
    return want.length === sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig));
  }

  function session(headers) {
    const token = String(headers['x-ps-session'] || '');
    if (!/^[0-9a-f]{48}$/.test(token)) return null;
    const hash = tokenHash(token), s = sessions.get(hash);
    if (!s || s.expires <= Date.now() || !cfg.staff[s.userId]) { sessions.delete(hash); return null; }
    return s;
  }
  const payOn = (userId, role) => cfg.staff[userId]?.pay ?? role !== 'waiter';
  const phonePerms = (userId, role, perms) => (perms || []).filter(p => payOn(userId, role) || (p !== 'payment.take' && p !== 'payment.split' && p !== 'payment.refund'));
  const dropSessions = userId => { for (const [t, s] of sessions) if (s.userId === userId) sessions.delete(t); };

  function push(event, payload) {
    events.push({ seq: ++seq, event, payload });
    if (events.length > 300) events.splice(0, events.length - 300);
    for (const f of waiters.splice(0)) f();
  }

  /** Who rings for a table: its waiters, else the fallback (the order's waiter), else every phone (null). */
  function recipients(tableId, fallback) {
    const assigned = Object.entries(cfg.staff).filter(([, s]) => (s.tables || []).includes(tableId)).map(([id]) => id);
    if (assigned.length) return assigned;
    if (fallback && cfg.staff[fallback]) return [fallback];
    return null;
  }

  function notify(key, to, kind, title, body, tableId) {
    if (notified.has(key)) return;
    notified.add(key);
    if (notified.size > 2000) notified.delete(notified.values().next().value);
    push('waiter.notify', { id: key, to, kind, title, body, tableId: tableId || null, at: Date.now() });
  }

  async function pinLogin(payload, ip) {
    const pin = String(payload.pin || ''), device = String(payload.device || '').replace(/[^\w-]/g, '').slice(0, 64) || ip;
    const phone = { device: device.slice(0, 8), model: clip(payload.model, 60) || 'Telefon', via: ip === 'cloud' ? 'internet' : 'wifi' };
    const lockKey = 'd:' + device, miss = misses.get(lockKey), now = Date.now();
    if (miss && miss.until > now) return fail('E_PIN_LOCKED', 'Çox səhv PIN. ' + Math.ceil((miss.until - now) / 60000) + ' dəqiqə sonra yenidən yoxlayın.');
    if (tillLockUntil > now) return fail('E_PIN_LOCKED', 'Bu kassaya çox səhv PIN yazılıb. ' + Math.ceil((tillLockUntil - now) / 60000) + ' dəqiqə gözləyin.');
    const tag = PIN.test(pin) ? pinTag(pin) : '';
    const entry = tag ? Object.entries(cfg.staff).find(([, x]) => x.pinTag && x.pinTag.length === tag.length && crypto.timingSafeEqual(Buffer.from(x.pinTag), Buffer.from(tag))) : null;
    if (!entry) {
      const n = (miss?.n || 0) + 1;
      misses.set(lockKey, { n, until: n >= 5 ? now + 5 * 60e3 : 0 });
      if (misses.size > 500) misses.delete(misses.keys().next().value);
      tillMisses = tillMisses.filter(t => now - t < 10 * 60e3).concat(now);
      if (tillMisses.length >= 20) { tillLockUntil = now + 2 * 60e3; tillMisses = []; }
      journal({ ok: false, ...phone, reason: n >= 5 ? 'Səhv PIN · telefon 5 dəq bağlandı' : 'Səhv PIN' });
      return fail('E_AUTH', n >= 5 ? 'PIN səhvdir. Telefon 5 dəqiqəlik bağlandı.' : 'PIN səhvdir.');
    }
    misses.delete(lockKey);
    const userId = entry[0];
    // The till still decides: an archived employee cannot sign in from a phone.
    const who = await invoke('staff.identity', {}, { actor: { userId } });
    if (!who?.success) { journal({ ok: false, userId, ...phone, reason: 'Hesab kassada aktiv deyil' }); return fail('E_FORBIDDEN', 'Bu hesab kassada aktiv deyil. Sahibkara müraciət edin.'); }
    const token = crypto.randomBytes(24).toString('hex');
    const perms = phonePerms(userId, who.data.role, who.data.permissions);
    sessions.set(tokenHash(token), { userId, fullName: who.data.fullName, role: who.data.role, perms, ...phone, expires: Date.now() + SESSION_MS });
    journal({ ok: true, userId, name: who.data.fullName, role: who.data.role, ...phone });
    return ok({ token, user: { id: userId, fullName: who.data.fullName, role: who.data.role }, tables: entry[1].tables || [], permissions: perms, restaurant: cfg.name || '', cloud: cfg.cloud || null });
  }

  // A separate QR-pinned public key protects the website PIN even when the phone uses HTTP on the LAN.
  // The nonce is only revealed after successful verification, so an intermediary cannot forge a success.
  async function platformLogin(payload, ip) {
    const key = cfg.platformAdminKey;
    if (!verifyPlatformPin || !key) {
      return fail('E_PLATFORM_PIN_UNAVAILABLE', 'Kassada POSSİSTEM PIN-i əlçatan deyil. POS-u və qoşulma QR kodunu yeniləyin.');
    }
    const now = Date.now();
    platformFailures = platformFailures.filter(at => now - at < PLATFORM_LOCK_MS);
    if (platformFailures.length >= 5) return fail('E_PIN_LOCKED', 'Çox səhv POSSİSTEM PIN-i. Bir neçə dəqiqə sonra yenidən yoxlayın.');
    if (platformChecking) return fail('E_BUSY', 'POSSİSTEM girişi yoxlanılır. Bir az sonra yenidən yoxlayın.');
    const envelope = payload.envelope;
    if (typeof envelope !== 'string' || !/^[A-Za-z0-9+/]{342}==$/.test(envelope)) {
      return fail('E_VALIDATION', 'POSSİSTEM giriş sorğusu düzgün deyil.');
    }
    let claim;
    try {
      const decoded = crypto.privateDecrypt({
        key, oaepHash: 'sha256', oaepLabel: PLATFORM_ENVELOPE_LABEL,
      }, Buffer.from(envelope, 'base64'));
      try { claim = JSON.parse(decoded.toString('utf8')); } finally { decoded.fill(0); }
    } catch {
      return fail('E_AUTH', 'Təhlükəsiz giriş yoxlanılmadı. Kassadakı yeni qoşulma QR kodunu skan edin.');
    }
    if (!PLATFORM_PIN.test(claim?.pin || '') || !/^[a-f0-9]{64}$/.test(claim?.nonce || '') ||
        !Number.isSafeInteger(claim.at) || Math.abs(now - claim.at) > PLATFORM_MAX_AGE) {
      return fail('E_VALIDATION', 'POSSİSTEM giriş sorğusunun vaxtı bitib.');
    }
    for (const [nonce, expires] of platformNonces) if (expires <= now) platformNonces.delete(nonce);
    if (platformNonces.has(claim.nonce)) return fail('E_AUTH', 'Bu giriş sorğusu yoxlanılıb. PIN-i yenidən yazın.');
    platformNonces.set(claim.nonce, now + PLATFORM_MAX_AGE * 2);
    if (platformNonces.size > 128) platformNonces.delete(platformNonces.keys().next().value);
    platformChecking = true;
    try {
      const result = await verifyPlatformPin(claim.pin);
      if (!cfg.enabled || key !== cfg.platformAdminKey) return fail('E_PLATFORM_PIN_UNAVAILABLE', 'Telefonun kassa bağlantısı dəyişdi.');
      if (!result?.success) {
        if (result?.error?.code === 'E_AUTH') {
          platformFailures.push(Date.now());
          journal({ ok: false, admin: true, via: ip === 'cloud' ? 'internet' : 'wifi', reason: 'Səhv POSSİSTEM PIN-i' });
        }
        return fail(result?.error?.code || 'E_PLATFORM_PIN_UNAVAILABLE', result?.error?.message || 'POSSİSTEM girişi əlçatan deyil.');
      }
      platformFailures = [];
      journal({ ok: true, admin: true, name: 'POSSİSTEM', via: ip === 'cloud' ? 'internet' : 'wifi', reason: 'Telefonun super admin paneli açıldı' });
      return ok({ proof: claim.nonce });
    } finally {
      claim.pin = '';
      platformChecking = false;
    }
  }

  /** Guests at a table (name, phone): kept on the till so every phone sees them; seat n = guest n. */
  async function saveGuests(who, payload) {
    const orderId = clip(payload.orderId, 80);
    if (!orderId) return fail('E_VALIDATION', 'Əvvəl masaya sifariş açın.');
    const list = (Array.isArray(payload.guests) ? payload.guests : []).slice(0, 30).map((g, i) => ({ seat: i + 1, name: clip(g?.name, 80), phone: clip(g?.phone, 30).replace(/[^\d+ ()-]/g, '') }));
    if (list.some(g => !g.name)) return fail('E_VALIDATION', 'Hər qonağın adını yazın.');
    // The core's own check: a guest count edit needs order.create on an open bill.
    const r = await invoke('orders.setGuestCount', { orderId, guestCount: Math.max(1, list.length) }, { actor: { userId: who.userId } });
    if (!r?.success) return r;
    const cut = Date.now() - 3 * 864e5;
    for (const [id, g] of Object.entries(cfg.guests)) if (g.at < cut) delete cfg.guests[id];
    cfg.guests[orderId] = { at: Date.now(), list }; save();
    push('tables.updated', { orderIds: [orderId] });
    return ok({ guests: list });
  }

  /** The owner's staff page on the phone (users.manage): who has a phone PIN, phone payment, a new PIN, removal. */
  async function staffAdmin(who, payload) {
    if (!who.perms.includes('users.manage')) return fail('E_FORBIDDEN', 'İşçiləri idarə etmək icazəniz yoxdur.');
    const users = await invoke('auth.listUsers', {}, { actor: { userId: who.userId } }); // active staff incl. the built-in admin; no PIN data
    if (!users?.success) return users;
    const active = (users.data.users || []).filter(u => u.id !== 'possistem-admin' && u.active !== 0 && u.active !== false);
    const userId = clip(payload.userId, 80), target = active.find(u => u.id === userId), action = String(payload.action || 'list');
    if (action !== 'list' && !target) return fail('E_VALIDATION', 'İşçi tapılmadı.');
    if (action === 'pin') { // a fresh random PIN, shown once on the owner's phone
      let pin; do pin = String(crypto.randomInt(100000, 1000000)); while (weakPin(pin) || Object.values(cfg.staff).some(x => x.pinTag === pinTag(pin)));
      cfg.staff[userId] = { tables: [], ...cfg.staff[userId], pinTag: pinTag(pin) }; dropSessions(userId);
      journal({ ok: true, admin: true, userId, name: target.fullName, role: target.role, reason: 'Yeni PIN verildi · ' + who.fullName });
      return ok({ pin, fullName: target.fullName });
    }
    if (action === 'pay') { if (!cfg.staff[userId]) return fail('E_VALIDATION', 'Əvvəl bu işçiyə PIN verin.'); cfg.staff[userId].pay = !!payload.pay; save(); dropSessions(userId); }
    if (action === 'remove') { delete cfg.staff[userId]; dropSessions(userId); journal({ ok: true, admin: true, userId, name: target.fullName, role: target.role, reason: 'Telefon girişi bağlandı · ' + who.fullName }); }
    const live = [...sessions.values()].filter(s => s.expires > Date.now());
    return ok({ staff: active.map(u => ({ id: u.id, fullName: u.fullName, role: u.role, hasPin: !!cfg.staff[u.id]?.pinTag, pay: payOn(u.id, u.role), tables: (cfg.staff[u.id]?.tables || []).length,
      phones: live.filter(s => s.userId === u.id).map(s => s.model + ' · ' + (s.via === 'internet' ? 'internet' : 'Wi-Fi')) })) });
  }

  /** "Ödəniş istə": rings everyone on a phone who may take payment (the cashier), not the waiter's own phone. */
  async function payRequest(who, payload) {
    const tableId = clip(payload.tableId, 120), label = labels.get(tableId) || clip(payload.tableLabel, 60) || 'Masa';
    const sum = Number(payload.amountMinor) > 0 ? ' · ' + (Number(payload.amountMinor) / 100).toFixed(2) + ' ₼' : '';
    const how = payload.method === 'card' ? 'kartla' : payload.method === 'cash' ? 'nağd' : '';
    const cashiers = [...new Set([...sessions.values()].filter(s => s.expires > Date.now() && s.userId !== who.userId && (s.perms || []).includes('payment.take')).map(s => s.userId))];
    if (!cashiers.length) return fail('E_NO_CASHIER', 'Telefonda növbədə kassir yoxdur. Hesabı kassaya göndərin.');
    notify('pay-ask:' + tableId + ':' + Date.now(), cashiers, 'bill', label + ' — ödəniş' + (how ? ' ' + how : '') + sum, who.fullName + ' ödəniş almağı xahiş edir.', tableId);
    return ok({ sent: cashiers.length });
  }

  async function rpc(q, headers, ip) {
    const method = String(q.method || '');
    const payload = q.payload && typeof q.payload === 'object' ? q.payload : {};
    if (method === 'auth.phonePlatformPin') return platformLogin(payload, ip);
    if (method === 'auth.phonePin') return pinLogin(payload, ip);
    if (method === 'auth.phoneLogin') return fail('E_UPDATE', 'Tətbiqi yeniləyin: giriş indi 6 rəqəmli PIN ilədir.');
    if (method === 'phone.ping') return ok({ restaurant: cfg.name || '', at: Date.now(), cloud: cfg.cloud || null });
    const who = session(headers);
    if (!who) return fail('E_UNAUTHORIZED', 'Yenidən daxil olun.');
    if (method === 'auth.logout') { sessions.delete(tokenHash(String(headers['x-ps-session']))); journal({ ok: true, out: true, userId: who.userId, name: who.fullName, role: who.role, device: who.device, model: who.model, via: who.via }); return ok({ ok: true }); }
    // Restored tokens keep the original expiry. Refresh the employee's role before any RPC uses it.
    if (method === 'phone.me' || who.perms === null) {
      const id = await invoke('staff.identity', {}, { actor: { userId: who.userId } });
      if (!id?.success) {
        if (['E_UNAUTHORIZED', 'E_NOT_FOUND'].includes(id?.error?.code)) {
          dropSessions(who.userId);
          save();
          return fail('E_UNAUTHORIZED', 'Bu hesab kassada artıq aktiv deyil.');
        }
        return id?.error ? id : fail('E_CORE_DOWN', 'Kassa hazır deyil. Bir az sonra yenidən yoxlayın.');
      }
      who.role = id.data.role; who.perms = phonePerms(who.userId, id.data.role, id.data.permissions);
      return ok({ user: { id: who.userId, fullName: who.fullName, role: id.data.role }, tables: cfg.staff[who.userId]?.tables || [], permissions: who.perms, restaurant: cfg.name || '', cloud: cfg.cloud || null });
    }
    if (method === 'phone.guests') return ok({ guests: cfg.guests[clip(payload.orderId, 80)]?.list || [] });
    if (method === 'phone.guestsSave') return saveGuests(who, payload);
    if (method === 'phone.payRequest') return payRequest(who, payload);
    if (method === 'phone.staff') return staffAdmin(who, payload);
    if (method === 'phone.journal') return who.perms.includes('users.manage') ? ok({ journal: cfg.journal.slice(0, 80) }) : fail('E_FORBIDDEN', 'Buna icazəniz yoxdur.');
    if (method === 'phone.assistant') {
      if (!assistant) return fail('E_UPDATE', 'Köməkçi üçün Restoran POS-u yeniləyin.');
      try { return ok(await assistant.talk({ token: String(headers['x-ps-session']), userId: who.userId, perms: who.perms, text: payload.text })); }
      catch (e) { return fail('E_ASSISTANT', e.message || 'Köməkçi cavab vermədi.'); }
    }
    if (method === 'phone.assistantReset') { assistant?.reset(String(headers['x-ps-session'])); return ok({ ok: true }); }
    // New capabilities are queried from the actual core, so older tills leave the new controls hidden.
    const actor = { userId: who.userId };
    const key = typeof q.idempotencyKey === 'string' ? q.idempotencyKey.slice(0, 120) : undefined;
    const call = (name, data) => invoke(name, data, { actor, idempotencyKey: key, timeoutMs: 15000 });
    if (method === 'phone.workflowCapabilities') return call(method, {});
    if (method === 'orders.serviceReady' || method === 'orders.markServed') {
      if (!who.perms.includes('order.serve')) return fail('E_FORBIDDEN', 'Servis əməliyyatına icazəniz yoxdur.');
      return call(method, { orderId: clip(payload.orderId, 80), itemId: clip(payload.itemId, 80), scope: cfg.staff[who.userId]?.tables || [] });
    }
    if (method === 'payments.refundCashOnPhone') {
      if (!who.perms.includes('payment.refund') || !payOn(who.userId, who.role)) return fail('E_FORBIDDEN', 'Telefonda geri qaytarmağa icazəniz yoxdur.');
      if (!key) return fail('E_VALIDATION', 'Qaytarma identifikatoru tələb olunur.');
      return call(method, { paymentId: clip(payload.paymentId, 80), amountMinor: payload.amountMinor, reason: clip(payload.reason, 240) });
    }
    if (method === 'phone.reprintReceipt') {
      if (!who.perms.includes('receipt.print')) return fail('E_FORBIDDEN', 'Çek çap etməyə icazəniz yoxdur.');
      return call('print.enqueue', { orderId: clip(payload.orderId, 80), kind: 'customer_receipt', snapshotCopy: true });
    }
    if (method === 'phone.workflowAlerts') return call(method, {});
    // 2026-11-26 owner: deleting or reducing a line happens at the till only, never on a phone (old APKs included).
    if (method === 'orders.voidItem') return fail('E_FORBIDDEN', 'Silmək və azaltmaq yalnız kassada olur. Kassirə deyin.');
    if (method === 'orders.submit') return fail('E_UPDATE', 'Mətbəxə göndərmək üçün Personal tətbiqini yeniləyin. Sifarişi kassadan göndərə bilərsiniz.');
    if (!STAFF.has(method)) return fail('E_FORBIDDEN', 'Bu əməliyyat telefonda açıq deyil.');
    if (PAY.has(method) && !payOn(who.userId, who.role)) return fail('E_FORBIDDEN', 'Telefonda ödəniş almaq sizə açılmayıb. Kassirdən ödəniş istəyin.');
    if (method === 'print.enqueue' && payload.kind !== 'customer_bill') return fail('E_FORBIDDEN', 'Telefondan yalnız hesab çap edilir.');
    const r = await invoke(method, payload, {
      actor: { userId: who.userId },
      idempotencyKey: typeof q.idempotencyKey === 'string' ? q.idempotencyKey.slice(0, 120) : undefined,
      // No terminal of its own: the main process stamps this computer's, so a phone order lands in this till's kassa
      // (a phone is not a sales point the owner has to bind under İdarə → Anbar → Kassalar). The actor still names the waiter.
      timeoutMs: 15000,
    });
    if (method === 'orders.submitFromPhone' && r?.error?.code === 'E_FORBIDDEN') {
      return fail('E_FORBIDDEN', 'Telefondan birbaşa mətbəxə göndərmək üçün səlahiyyət lazımdır.');
    }
    if (method === 'tables.list' && r?.success) for (const t of r.data.tables || []) labels.set(t.id, t.label);
    // A phone order waits at the till as unsent lines: tell the cashier to accept it and send it to the kitchen.
    if (method === 'waiter.accept' && r?.success && onOrder) {
      try { onOrder({ tableId: payload.tableId, label: labels.get(payload.tableId) || 'Masa', waiter: who.fullName || '', count: (payload.lines || []).length }); } catch {}
    }
    return r;
  }

  /** One signed phone call, from the LAN port or the internet relay. wait=false: /events answers at once (relay). */
  async function handle({ method, path, headers, body, ip, wait }) {
    const url = new URL(path || '/', 'http://lan');
    if (method === 'POST' && url.pathname === '/rpc') return { status: 200, json: await rpc(JSON.parse(body || '{}'), headers, ip) };
    if (method === 'GET' && url.pathname === '/events') {
      const who = session(headers);
      if (!who) return { status: 401, json: { error: 'session' } };
      const since = Number(url.searchParams.get('since'));
      if (!(since >= 0) || since > seq) return { status: 200, json: { seq, events: [] } };
      const pick = () => events.filter(e => e.seq > since && (e.event !== 'waiter.notify' || !e.payload.to || e.payload.to.includes(who.userId)));
      if (pick().length || !wait) return { status: 200, json: { seq, events: pick() } };
      await new Promise(resolve => {
        let done = false;
        const finish = () => { if (done) return; done = true; const i = waiters.indexOf(finish); if (i >= 0) waiters.splice(i, 1); resolve(); };
        waiters.push(finish);
        setTimeout(finish, 20000);
      });
      return { status: 200, json: { seq, events: pick() } };
    }
    return { status: 404, json: { error: 'not found' } };
  }

  // Pair by code: the 6 digits under the QR. A phone on the same Wi-Fi types them, asks each address of its
  // network for POST /pair and gets the QR text back. A code lives 10 minutes; the settings page shows a fresh one.
  let codes = [], lastPairing = '', pairMissAll = 0;
  const pairMiss = new Map();
  function pairCode() {
    const now = Date.now();
    codes = codes.filter(c => c.until > now);
    if (!codes.length || codes[codes.length - 1].until - now < 4 * 60e3) codes.push({ code: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), until: now + 10 * 60e3 });
    return codes[codes.length - 1].code;
  }
  function pairByCode(body, ip) {
    const now = Date.now(), miss = pairMiss.get(ip);
    if (!cfg.enabled || !lastPairing) return [404, { error: 'off' }];
    if (miss && miss.until > now) return [429, { error: 'locked', minutes: Math.ceil((miss.until - now) / 60e3) }];
    let code = ''; try { code = String(JSON.parse(body || '{}').code || ''); } catch {}
    if (/^\d{6}$/.test(code) && codes.some(c => c.until > now && c.code === code)) {
      pairMiss.delete(ip);
      journal({ ok: true, model: 'Telefon', via: 'wifi', reason: 'Kodla qoşuldu' });
      return [200, { pairing: lastPairing }];
    }
    const n = (miss?.n || 0) + 1;
    pairMiss.set(ip, { n: n >= 5 ? 0 : n, until: n >= 5 ? now + 5 * 60e3 : 0 });
    if (pairMiss.size > 500) pairMiss.delete(pairMiss.keys().next().value);
    // 20 wrong codes from anywhere: that code is burnt, the page shows a new one on its next refresh.
    if (++pairMissAll >= 20) { codes = []; pairMissAll = 0; }
    return [403, { error: 'code' }];
  }

  /** Called by the LAN server first; false = not a phone call, let the PC path judge it. */
  function serve(req, res, body) {
    if (req.method === 'POST' && req.url === '/pair') {
      const [code, out] = pairByCode(body, req.socket?.remoteAddress || '');
      json(res, code, out);
      return true;
    }
    if (!signed(req.headers, body)) return false;
    handle({ method: req.method, path: req.url, headers: req.headers, body, ip: req.socket?.remoteAddress || '', wait: true })
      .then(r => json(res, r.status, r.json))
      .catch(e => { try { json(res, 200, fail('E_INTERNAL', e.message || String(e))); } catch {} });
    return true;
  }

  /** A "waiter.phone" command: the same signed call, carried by possistem.az. The answer is deflated (results travel as JSON rows). */
  async function relay(a) {
    const str = (v, max) => typeof v === 'string' && v.length <= max ? v : '';
    const method = a?.method === 'POST' ? 'POST' : 'GET', path = str(a?.path, 64), body = str(a?.body, 65536);
    const headers = { 'x-ps-ts': str(a?.ts, 20), 'x-ps-sig': str(a?.sig, 64), 'x-ps-session': str(a?.session, 96) };
    const r = !/^\/(rpc|events\?since=-?\d{1,12})$/.test(path) ? { status: 404, json: { error: 'not found' } }
      : !signed(headers, method === 'POST' ? body : '') ? { status: 401, json: { error: 'key' } }
      : await handle({ method, path, headers, body, ip: 'cloud', wait: false });
    return { status: r.status, z: require('node:zlib').deflateRawSync(Buffer.from(JSON.stringify(r.json), 'utf8')).toString('base64') };
  }

  /** Every core event of the host. Kitchen "ready" becomes a notification for the table's waiter. */
  function onCore(r) {
    if (!cfg.enabled || !r || !FORWARD.has(r.event)) return;
    push(r.event, r.payload);
    if (r.event !== 'kds.updated' || !sessions.size) return;
    const actor = sessions.values().next().value.userId;
    // The pass bumps a ticket per dish: wait a moment so one order rings once.
    for (const orderId of r.payload?.orderIds || []) {
      clearTimeout(pending.get(orderId));
      pending.set(orderId, setTimeout(() => { pending.delete(orderId); void ready(orderId, actor).catch(() => {}); }, 1500));
    }
  }

  async function ready(orderId, actor) {
    const r = await invoke('orders.get', { orderId }, { actor: { userId: actor } });
    if (!r?.success) return;
    const order = r.data.order || r.data;
    const fresh = (order.items || []).filter(i => i.status === 'ready' && !notified.has('ready:' + i.id));
    if (!fresh.length) return;
    for (const i of fresh) notified.add('ready:' + i.id);
    notify('ready-set:' + fresh.map(i => i.id).join(','), recipients(order.tableId, order.userId), 'ready',
      (order.tableLabel ? order.tableLabel + ' — ' : '') + 'yemək hazırdır',
      fresh.map(i => (i.quantity > 1 ? i.quantity + '× ' : '') + (i.name || i.nameSnapshot)).join(', ') + '. Mətbəxdən götürün.', order.tableId);
  }

  /** The till's QR inbox answer: new guest orders and guest calls ring the table's waiters. */
  function inbox(data) {
    if (!cfg.enabled || !data) return;
    const recent = at => Date.now() - new Date(at).getTime() < FRESH_MS;
    for (const o of data.orders || []) if (o.status === 'pending' && recent(o.createdAt)) {
      const n = (o.lines || []).reduce((a, l) => a + (Number(l.qty) || 1), 0);
      notify('qr:' + o.id, recipients(o.tableId), 'qr', (o.tableLabel || 'Masa') + ' — yeni QR sifariş', n + ' məhsul · ' + (o.subtotalMinor / 100).toFixed(2) + ' ₼. Kassada qəbul edilməlidir.', o.tableId);
    }
    for (const c of data.calls || []) if (recent(c.createdAt))
      notify('call:' + c.id, recipients(c.tableId), c.kind === 'bill' ? 'bill' : 'call', (c.tableLabel || 'Masa') + (c.kind === 'bill' ? ' — hesab istəyir' : ' — ofisiant çağırır'), c.kind === 'bill' ? 'Qonaq hesabı istəyir. Hesabı kassadan götürüb masaya aparın.' : 'Qonaq masaya yaxınlaşmağınızı xahiş edir.', c.tableId);
  }

  /** Table QR pay: the guest pressed "Hesabı ödə" (open) or paid (paid). */
  function payment(kind, { tableId, tableLabel, amountMinor, id }) {
    if (!cfg.enabled) return;
    const table = tableId || [...labels].find(([, l]) => l === tableLabel)?.[0] || null;
    const label = tableLabel || labels.get(table) || 'Masa';
    const sum = ((Number(amountMinor) || 0) / 100).toFixed(2) + ' ₼';
    if (kind === 'open') notify('pay-open:' + (id || table + ':' + Math.floor(Date.now() / 60000)), recipients(table), 'bill', label + ' — ödəniş istəyir', 'Qonaq QR ilə ödəməyə başladı' + (amountMinor ? ' · ' + sum : '') + '.', table);
    else notify('pay-done:' + (id || table + ':' + Date.now()), recipients(table), 'paid', label + ' — ödənildi', sum + ' QR ilə ödənildi.', table);
  }

  /** Parametrlər → Ofisiant telefonları. `extra.waiters` = active waiters from the till. */
  function config(action, extra = {}) {
    if (action === 'enable' || action === 'rotate') {
      if (action === 'rotate' || !cfg.key) {
        cfg.key = crypto.randomBytes(32).toString('hex');
        delete cfg.platformAdminKey;
        platformNonces.clear();
        sessions.clear();
      }
      cfg.enabled = true;
    } else if (action === 'disable') { cfg.enabled = false; sessions.clear(); }
    if (action === 'enable' || action === 'rotate' || action === 'disable') codes = [];
    if (action === 'staff') {
      const s = extra.staff || {}, userId = String(s.userId || '');
      if (!(extra.waiters || []).some(w => w.id === userId)) throw Error('İşçi tapılmadı.');
      const prev = cfg.staff[userId] || {};
      const next = { pinTag: prev.pinTag || '', tables: [...new Set((s.tables || []).map(String))].slice(0, 500), ...(typeof s.pay === 'boolean' ? { pay: s.pay } : prev.pay !== undefined ? { pay: prev.pay } : {}) };
      if (s.pin !== undefined && s.pin !== '') {
        const pin = String(s.pin);
        if (!PIN.test(pin)) throw Error('PIN 6 rəqəm olsun.');
        if (weakPin(pin)) throw Error('Bu PIN çox asandır (111111, 123456 kimi). Başqa PIN seçin.');
        const tag = pinTag(pin);
        if (Object.entries(cfg.staff).some(([id, x]) => id !== userId && x.pinTag === tag)) throw Error('Bu PIN artıq başqa işçidədir. Başqa PIN seçin.');
        next.pinTag = tag; dropSessions(userId);
      }
      if (!next.pinTag) throw Error('6 rəqəmli PIN yazın.');
      // A table belongs to one waiter: handing it to Elvin takes it from whoever had it.
      for (const [id, x] of Object.entries(cfg.staff)) if (id !== userId) x.tables = (x.tables || []).filter(t => !next.tables.includes(t));
      cfg.staff[userId] = next;
    }
    if (action === 'unstaff') { delete cfg.staff[String(extra.userId || '')]; dropSessions(String(extra.userId || '')); }
    if (typeof extra.name === 'string' && extra.name) cfg.name = extra.name.slice(0, 80);
    // The internet relay needs to know which till this is (the phone learns it at sign-in).
    if (extra.cloud?.customerId && extra.cloud?.deviceId && JSON.stringify(extra.cloud) !== JSON.stringify(cfg.cloud)) cfg.cloud = { customerId: String(extra.cloud.customerId), deviceId: String(extra.cloud.deviceId) };
    // Waiters archived at the till lose their phone login.
    if (extra.waiters) for (const id of Object.keys(cfg.staff)) if (!extra.waiters.some(w => w.id === id)) { delete cfg.staff[id]; dropSessions(id); }
    const canPair = cfg.enabled && extra.addresses?.length;
    let platformPublicKey = '';
    if (canPair && verifyPlatformPin) {
      if (!cfg.platformAdminKey) {
        cfg.platformAdminKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
        save();
      }
      platformPublicKey = crypto.createPublicKey(cfg.platformAdminKey).export({ type: 'spki', format: 'der' }).toString('base64');
    }
    if (action !== 'get' || extra.waiters) save();
    lastPairing = canPair ? JSON.stringify({ t: 'possistem-waiter', v: 2, n: cfg.name || '', a: extra.addresses, k: cfg.key, ...(platformPublicKey ? { ak: platformPublicKey } : {}), ...(cfg.cloud ? { c: cfg.cloud.customerId, d: cfg.cloud.deviceId } : {}) }) : '';
    const live = [...sessions.values()].filter(s => s.expires > Date.now()), online = new Set(live.map(s => s.userId));
    return {
      enabled: cfg.enabled,
      staff: Object.fromEntries(Object.entries(cfg.staff).map(([id, x]) => [id, { hasPin: !!x.pinTag, tables: x.tables || [], pay: x.pay, online: online.has(id), phones: live.filter(s => s.userId === id).map(s => ({ model: s.model, via: s.via })) }])),
      journal: cfg.journal.slice(0, 100),
      cloud: !!cfg.cloud,
      pairing: lastPairing,
      pairCode: canPair ? pairCode() : '',
    };
  }

  // First run of this version: keep the new pinKey (existing PIN tags would not match a fresh one).
  try { if (!JSON.parse(fs.readFileSync(file, 'utf8')).pinKey) save(); } catch { save(); }
  /** Floor tiles at the till: which waiter looks after each table (Masa 1–10 → Elvin). Names via the public sign-in list. */
  async function tableWaiters() {
    const users = await invoke('auth.listUsers', {});
    const names = new Map((users?.data?.users || []).map(u => [u.id, u.fullName]));
    const out = {};
    for (const [id, x] of Object.entries(cfg.staff)) for (const t of x.tables || []) if (names.has(id)) out[t] = names.get(id);
    return out;
  }

  return { serve, relay, onCore, inbox, payment, config, tableWaiters, enabled: () => cfg.enabled && !!cfg.key, sign };
}

module.exports = phones;
