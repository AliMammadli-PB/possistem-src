'use strict';
// NBA e-kassa token + NBA bank terminal for both tills: IPC "possistem:nba", outbox timer, status push.
const path = require('node:path');
const fs = require('node:fs');
const { createNbaService } = require('./service.cjs');
const { NbaError } = require('./fiscal.cjs');

const MANAGER_ROLES = ['manager', 'administrator', 'admin', 'owner', 'super_admin', 'superadmin'];
const MANAGER_COMMANDS = new Set(['openShift', 'closeShift', 'deposit', 'withdraw', 'correction', 'toLogout']);
const COMMANDS = new Set([...MANAGER_COMMANDS, 'getInfo', 'getShiftStatus', 'getLastDocument', 'getXReport', 'getPeriodicZReport', 'getControlTape', 'zCopy', 'saleCopy']);
const CARD_CALLS = new Set(['payments.createCard', 'payments.createMixed', 'payments.refund', 'sale.complete', 'bank.refund']);
const MANAGER_BANK = new Set(['settlement', 'void', 'check']);
const BANK = new Set([...MANAGER_BANK, 'info', 'prereport', 'settlementCopy', 'transactionCopy', 'journal']);

/** Restaurant: the core prints the lines itself. Market: the core builds bytes, Market's printer prints them. */
const corePrinter = (invoke, printRaw) => async (lines, opts = {}) => {
  const r = await invoke('receipt.renderExternal', { document: {}, lines, qrPayload: opts.qr || '', openCashDrawer: !!opts.openCashDrawer, deliver: !printRaw, deliverAuto: true });
  if (!r?.success) throw new NbaError('NBA_PRINT', r?.error?.message || 'Çek hazırlanmadı');
  if (r.data?.printed) return { printed: true };
  if (printRaw && r.data?.bytes) { await printRaw(Buffer.from(String(r.data.bytes), 'base64')); return { printed: true }; }
  return { printed: false, error: r.data?.error || 'Çek çap olunmadı' };
};

function registerNba({ ipcMain, app, safeStorage, assertTrusted, actor, invoke, getDbPath, print, setLocalCopy, notify, discoverFiscal }) {
  const root = () => path.dirname(getDbPath());
  const core = async (method, payload) => { const r = await invoke(method, payload); if (!r?.success) throw new NbaError(r?.error?.code || 'NBA_CORE', r?.error?.message || 'Yerli baza cavab vermədi.'); return r.data; };
  const sunmiEnabled = () => { try { return !!JSON.parse(fs.readFileSync(path.join(root(), 'sunmi', 'config.json'), 'utf8')).enabled; } catch { return false; } };
  const push = (value) => { try { if (notify) notify(value); else for (const w of require('electron').BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('possistem:nba-status', value); } catch { /* a closed window cannot affect registration */ } };
  const service = createNbaService({
    getRoot: root, discoverFiscal,
    secretBox: { available: () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text', encrypt: (v) => safeStorage.encryptString(v).toString('base64'), decrypt: (v) => safeStorage.decryptString(Buffer.from(v, 'base64')) },
    source: { pending: (since) => core('sunmi.pending', { since }), finish: (id, status, result) => core('sunmi.finish', { id, status, result }) },
    print: print || corePrinter(invoke),
    // The fiscal receipt replaces the plain one; both providers share the core's outbox switch.
    beforeSave: (cfg) => (setLocalCopy ? setLocalCopy(cfg.enabled && cfg.printReceipts, cfg) : Promise.resolve()),
    conflict: () => (sunmiEnabled() ? 'Caspos (SUNMI) e-kassası aktivdir. Əvvəl onu söndürün: bir kassada yalnız bir vergi kassası işləyə bilər.' : ''),
    notify: (health) => push({ health }),
  });
  const manager = (u) => u?.superAdmin || MANAGER_ROLES.includes(u?.role);
  let running = null;
  const process = () => (running ||= service.process().then((out) => {
    if (out.results?.some((x) => x.state !== 'done')) push({ state: 'error', message: out.results.find((x) => x.state !== 'done')?.error?.message || 'NBA e-kassa: çek göndərilmədi. Parametrlər → NBA bölməsini yoxlayın.' });
    else if (out.results?.length) push({ state: 'done', message: 'NBA e-kassa: fiskal çek qeydə alındı.' });
    return out;
  }).catch((e) => { push({ state: 'error', message: e.message }); throw e; }).finally(() => { running = null; }));
  const key = (k) => String(k || '');
  const handle = async (input, user) => {
    const action = String(input.action || '');
    if (['save', 'connect', 'discover', 'pair', 'retry'].includes(action) && !manager(user)) throw new NbaError('NBA_FORBIDDEN', 'NBA ayarları üçün müdir icazəsi tələb olunur.');
    switch (action) {
      case 'config': return { config: service.get() };
      case 'get': return { config: service.get(), jobs: service.history(), canManage: !!manager(user), status: await service.status({}).catch((e) => ({ health: { warnings: [{ level: 'danger', message: e.message }] } })) };
      case 'status': return service.status({ refresh: !!input.refresh });
      case 'save': return service.save(input.data || {});
      case 'connect': return service.connect();
      case 'discover': return service.discover();
      case 'pair': return service.pair(input.data || {});
      case 'process': return process();
      case 'retry': await service.retry(String(input.id || '')); return process();
      case 'command': {
        const op = String(input.operation || '');
        if (!COMMANDS.has(op)) throw new NbaError('NBA_ACTION', 'Satış və qaytarma POS-un öz ekranından aparılır.');
        if (MANAGER_COMMANDS.has(op) && !manager(user)) throw new NbaError('NBA_FORBIDDEN', 'Bu kassa əməliyyatı üçün müdir icazəsi tələb olunur.');
        if (op === 'closeShift') await process().catch(() => {}); // a Z report never overtakes a paid receipt
        return service.command(op, { ...input.data, cashier: user.name || user.fullName || 'Kassir' }, key(input.key));
      }
      case 'bank': {
        const op = String(input.operation || '');
        if (!BANK.has(op)) throw new NbaError('NBA_ACTION', 'Bank əməliyyatı tanınmır.');
        if (MANAGER_BANK.has(op) && !manager(user)) throw new NbaError('NBA_FORBIDDEN', 'Bu bank əməliyyatı üçün müdir icazəsi tələb olunur.');
        return service.bankCommand(op, input.data || {});
      }
      case 'bankRefund': {
        if (!manager(user)) throw new NbaError('NBA_FORBIDDEN', 'Kart qaytarması üçün müdir icazəsi tələb olunur.');
        // Card refund of a payment this till charged through the NBA terminal; anything else is refunded by hand.
        const e = input.paymentId ? service.bankEntryForPayment(String(input.paymentId)) : null;
        const rrn = e?.rrn || (/^\d{12}$/.test(String(input.rrn || '')) ? String(input.rrn) : '');
        if (!rrn) return { skipped: true };
        return service.bankReturn({ rrn, amountMinor: Number(input.amountMinor), key: key(input.key) });
      }
      default: throw new NbaError('NBA_ACTION', 'Əməliyyat tanınmır.');
    }
  };
  const safeKey = (k) => { const v = String(k || '').replace(/[^-a-zA-Z0-9:]/g, '-').slice(-100); return v.length >= 8 ? v : (v + '--------').slice(0, 8); };
  const cardAmount = (method, p) => (method === 'payments.createMixed'
    ? (Array.isArray(p.tenders) ? p.tenders : []).filter((x) => x?.method === 'card').reduce((n, x) => n + (Number(x.amountMinor) || 0), 0)
    : (Number(p.amountMinor) || 0) + (Number(p.tipMinor) || 0));
  const fail = (e) => ({ success: false, data: null, error: { code: e.code || 'NBA_BANK', message: e.message, retryable: false } });
  /** One card charge on the NBA terminal while the cashier sees the waiting window. */
  async function charge({ key: k, amountMinor }) {
    push({ bank: { state: 'waiting', amountMinor } });
    try { const entry = await service.bankCharge({ key: safeKey(k || 'card:' + Date.now()), amountMinor }); push({ bank: { state: 'done' } }); return entry; }
    catch (err) { push({ bank: { state: 'error', message: err.message } }); throw err; }
  }
  /**
   * Wraps a till's own payment call: charge the NBA terminal first, hand the RRN to the POS,
   * void the charge when the POS refuses it (AutoVoid). `call(payload)` resolves { success, data, error }.
   * Card methods: Restaurant payments.createCard/createMixed, Market sale.complete (amountMinor given).
   */
  async function around(method, payload, idemKey, call, { amountMinor } = {}) {
    const c = service.get(); if (!c.bankEnabled || !CARD_CALLS.has(method)) return call(payload);
    if (method === 'payments.refund' || method === 'bank.refund') {
      const e = payload.paymentId ? service.bankEntryForPayment(String(payload.paymentId)) : null;
      if (e) {
        push({ bank: { state: 'waiting', amountMinor: Number(payload.amountMinor) || e.amountMinor, refund: true } });
        try { await service.bankReturn({ rrn: e.rrn, amountMinor: Number(payload.amountMinor) || e.amountMinor, key: safeKey('refund:' + (idemKey || `${payload.paymentId}:${payload.amountMinor}`)) }); }
        catch (err) { push({ bank: { state: 'error', message: err.message } }); return fail(err); }
        push({ bank: { state: 'done' } });
        // ponytail: the bank refund is not undone if the POS then refuses the refund; the bank journal shows it.
      }
      return call(payload);
    }
    // Restaurant charges here; Market charged already in market:terminal:pay and brings the RRN.
    const amount = method === 'sale.complete' ? 0 : amountMinor ?? cardAmount(method, payload);
    let next = payload;
    if (amount > 0 && !/^\d{12}$/.test(String(payload.rrn || ''))) {
      let entry;
      try { entry = await charge({ key: idemKey || `card:${payload.orderId}:${payload.splitPartId || ''}:${amount}`, amountMinor: amount }); }
      catch (err) { return fail(err); }
      next = { ...payload, rrn: entry.rrn };
    }
    try { service.beforePosCall(method, next); } catch (err) { return fail(err); }
    let result;
    try { result = await call(next); } catch (err) { await service.afterPosCall(method, next, { success: false, error: { code: 'E_TIMEOUT' } }).catch(() => {}); throw err; }
    await service.afterPosCall(method, next, result).catch(() => {});
    return result;
  }
  ipcMain.handle('possistem:nba', async (event, input = {}) => {
    assertTrusted(event);
    try {
      const user = actor(); if (!user) throw new NbaError('NBA_AUTH', 'Giriş tələb olunur.');
      return { ok: true, data: await handle(input, user) };
    } catch (error) {
      return { ok: false, error: { code: error.code || 'NBA_ERROR', message: error instanceof NbaError ? error.message : String(error?.message || 'NBA əməliyyatı tamamlanmadı.'), uncertain: !!error.uncertain } };
    }
  });
  // The outbox is re-read after a crash or restart: no renderer callback is trusted to trigger it.
  const timer = setInterval(() => {
    try { actor(); } catch { return; }
    const c = service.get(); if (!c.enabled) return;
    void process().catch(() => {});
    void service.status({}).catch(() => {});
  }, 15000);
  timer.unref?.(); app.once('before-quit', () => clearInterval(timer));
  return { service, process, around, charge, enabled: () => !!service.get().enabled, bankEnabled: () => !!service.get().bankEnabled };
}

module.exports = { registerNba, corePrinter };
