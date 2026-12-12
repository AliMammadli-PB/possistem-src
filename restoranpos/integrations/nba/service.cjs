'use strict';
// NBA e-kassa token + NBA bank terminal for Restoran POS and Market POS.
// Fiscal documents come from the same native outbox as SUNMI (sale:<id> / refund:<id>);
// only one fiscal provider can be enabled at a time.
const fs = require('node:fs');
const path = require('node:path');
const { atomic } = require('../sunmi/service.cjs');
const { createJournalStore } = require('../sunmi/journal.cjs');
const { FiscalClient, fiscalDateInput, NbaError, BLOCKING, VAT_PERCENTS, endpoint, buildDocument, buildRollback, sameDocument, healthOf, qrOf, money } = require('./fiscal.cjs');
const { BankTerminal, receiptText } = require('./bank.cjs');
const forms = require('./forms.cjs');
const { discoverFiscal: findFiscal, fiscalDevice, bankAddresses } = require('./discovery.cjs');

function read(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw new NbaError('NBA_STORAGE', 'NBA faylı oxunmadı. Faylı silməyin; ehtiyat nüsxədən bərpa edin.'); }
}
const DEFAULTS = { enabled: false, endpoint: '127.0.0.1:9898', factoryNumber: '', vatPercent: 18, vatOverrides: {}, printReceipts: true, openCashDrawer: true, width: 48,
  bankEnabled: false, bankEndpoint: '', bankAmountUnit: 'minor', bankTimeoutSec: 180, activatedAt: 0 };
const safeError = (e) => ({ code: e?.code || 'NBA_ERROR', message: e instanceof NbaError ? e.message : 'NBA əməliyyatı tamamlanmadı. Bağlantını yoxlayın.', uncertain: !!e?.uncertain });
const READ_ONLY = new Set(['getInfo', 'getShiftStatus', 'getXReport', 'getPeriodicZReport', 'getControlTape', 'getLastDocument']);

function createNbaService({ getRoot, secretBox, source, print = async () => ({ printed: false }), clientFactory = (c) => new FiscalClient(c),
  bankFactory = (c, o) => new BankTerminal(c, o), discoverFiscal = findFiscal, clock = Date.now, beforeSave = async () => {}, conflict = () => '', notify = () => {}, bankOptions = {} }) {
  const scope = () => path.join(getRoot(), 'nba');
  const config = () => ({ ...DEFAULTS, ...read(path.join(scope(), 'config.json'), {}) });
  const publicConfig = (c) => { const { secret, bankSecret, ...safe } = c; return { ...safe, hasPin: !!secret, hasBankKey: !!bankSecret }; };
  const withSecrets = (c) => ({ ...c, pin: c.secret ? secretBox.decrypt(c.secret) : '', bankApiKey: c.bankSecret ? secretBox.decrypt(c.bankSecret) : '' });
  const client = (c) => clientFactory(withSecrets(c));
  const journal = (root = scope()) => createJournalStore(root, { read, atomic });
  const bankFile = () => path.join(scope(), 'bank.json');
  const bankBook = () => read(bankFile(), { entries: [], lastSettlementAt: 0 });
  const saveBank = (book) => { book.entries = book.entries.slice(-1000); atomic(bankFile(), book); };
  let running = null, terminal = null, terminalKey = '', health = null, healthAt = 0, unsent = null, unsentAt = 0;
  let discovery = null;

  const exclusive = (fn) => { const root = scope(); const run = (running || Promise.resolve()).catch(() => {}).then(() => { if (root !== scope()) throw new NbaError('NBA_SCOPE', 'Filial dəyişdi. Əməliyyatı yenidən açın.'); return fn(); }); running = run; run.finally(() => { if (running === run) running = null; }).catch(() => {}); return run; };
  const bank = () => {
    const c = withSecrets(config());
    if (!c.bankEnabled) throw new NbaError('NBA_BANK_OFF', 'NBA bank terminalı aktiv deyil.');
    const key = [c.bankEndpoint, c.bankApiKey, c.bankAmountUnit, c.bankTimeoutSec].join('|');
    if (!terminal || key !== terminalKey) { terminal = bankFactory(c, { logDir: path.join(scope(), 'logs'), ...bankOptions }); terminalKey = key; }
    return terminal;
  };

  // ------------------------------------------------------------ settings
  const applySettings = (c, input) => {
    const next = { ...c };
    if (typeof input.endpoint === 'string') next.endpoint = endpoint(input.endpoint);
    if (typeof input.factoryNumber === 'string') next.factoryNumber = input.factoryNumber.trim().slice(0, 64);
    if (input.pin) { if (!secretBox.available()) throw new NbaError('NBA_SECRET', 'Qorunan şifrə yaddaşı əlçatan deyil.'); next.secret = secretBox.encrypt(String(input.pin)); }
    if (input.vatPercent !== undefined) { if (!VAT_PERCENTS.includes(Number(input.vatPercent))) throw new NbaError('NBA_CONFIG', 'Vergi faizini seçin.'); next.vatPercent = Number(input.vatPercent); }
    if (input.vatOverrides !== undefined) {
      const entries = Object.entries(input.vatOverrides || {});
      if (entries.length > 5000 || entries.some(([k, v]) => !k.trim() || k.length > 100 || ['__proto__', 'constructor', 'prototype'].includes(k) || !VAT_PERCENTS.includes(v))) throw new NbaError('NBA_CONFIG', 'Məhsul kodunu və vergi faizini yoxlayın.');
      next.vatOverrides = Object.fromEntries(entries);
    }
    for (const k of ['printReceipts', 'openCashDrawer', 'bankEnabled']) if (input[k] !== undefined) next[k] = input[k] === true;
    if (input.width !== undefined) next.width = Number(input.width) === 32 ? 32 : 48;
    if (typeof input.bankEndpoint === 'string') next.bankEndpoint = input.bankEndpoint.trim() ? endpoint(input.bankEndpoint, '8885') : '';
    if (input.bankApiKey) { if (!secretBox.available()) throw new NbaError('NBA_SECRET', 'Qorunan şifrə yaddaşı əlçatan deyil.'); next.bankSecret = secretBox.encrypt(String(input.bankApiKey)); }
    if (input.bankAmountUnit !== undefined) next.bankAmountUnit = input.bankAmountUnit === 'major' ? 'major' : 'minor';
    if (input.bankTimeoutSec !== undefined) { if (![180, 600, 900].includes(Number(input.bankTimeoutSec))) throw new NbaError('NBA_CONFIG', 'Bank gözləmə müddəti 3, 10 və ya 15 dəqiqə olmalıdır.'); next.bankTimeoutSec = Number(input.bankTimeoutSec); }
    if (next.bankEndpoint !== c.bankEndpoint) {
      delete next.bankIdentity;
      delete next.bankFollowsFiscal;
    }
    if (next.bankEnabled && (!next.bankEndpoint || !next.bankSecret)) throw new NbaError('NBA_CONFIG', 'Bank terminalının ünvanını və API açarını yazın.');
    return next;
  };

  async function saveSettings(root, current, next) {
    if (root !== scope()) throw new NbaError('NBA_SCOPE', 'Filial dəyişdi. Əməliyyatı yenidən açın.');
    try {
      await beforeSave(publicConfig(next));
      if (root !== scope()) throw new NbaError('NBA_SCOPE', 'Filial dəyişdi. Əməliyyatı yenidən açın.');
      atomic(path.join(root, 'config.json'), next);
    } catch (e) {
      if (root === scope()) await beforeSave(publicConfig(current)).catch(() => {});
      throw e;
    }
  }

  const save = (input = {}) => exclusive(async () => {
    const root = scope(), c = config(), next = applySettings(c, input);
    const identityChanged = next.endpoint !== c.endpoint || next.factoryNumber !== c.factoryNumber || !!input.pin;
    if (identityChanged) { next.enabled = false; next.verifiedAt = 0; }
    if (input.enabled === true) {
      if (!next.verifiedAt || !next.deviceId || identityChanged) throw new NbaError('NBA_CONFIG', 'Əvvəl saxlayın və bağlantını yoxlayın.');
      const other = conflict(); if (other) throw new NbaError('NBA_CONFLICT', other);
      next.enabled = true; if (!next.activatedAt) next.activatedAt = clock();
    } else if (input.enabled === false) next.enabled = false;
    await saveSettings(root, c, next);
    return publicConfig(next);
  });

  const connect = () => exclusive(async () => {
    const c = config(), api = client(c);
    const info = (await api.call('getInfo')).data;
    const id = String(info.cashbox_factory_number || '');
    if (!id) throw new NbaError('NBA_DEVICE', 'Token seriya nömrəsini qaytarmadı.');
    if (c.activatedAt && c.deviceId && id !== c.deviceId) throw new NbaError('NBA_DEVICE', 'Bu, əvvəl qoşulmuş token deyil. Gözləyən çeklər başqa tokenə köçürülmür.');
    const shift = (await api.call('getShiftStatus')).data; // also proves PIN + factory number
    const next = { ...c, deviceId: id, verifiedAt: clock(), info, connectionBlocked: false, lastConnectionError: null };
    atomic(path.join(scope(), 'config.json'), next);
    return { config: publicConfig(next), info, shift, health: healthOf(info, { now: clock() }) };
  });

  const discover = async () => {
    const root = scope(), c = config();
    const devices = (await discoverFiscal(c.endpoint)).filter((d) => !c.activatedAt || !c.deviceId || d.id === c.deviceId);
    if (root !== scope()) throw new NbaError('NBA_SCOPE', 'Filial dəyişdi. Əməliyyatı yenidən açın.');
    discovery = { root, devices, expiresAt: clock() + 5 * 60000 };
    return { devices };
  };

  async function verifyBank(current, next, explicitAddress) {
    if (!next.bankSecret) return 'key-required';
    const followsFiscal = !next.bankEndpoint || (!explicitAddress && current.bankFollowsFiscal === true);
    const addresses = bankAddresses(next.endpoint, next.bankEndpoint, followsFiscal ? current.endpoint : '');
    const key = secretBox.decrypt(next.bankSecret);
    for (const address of addresses) {
      let info;
      try { info = await bankFactory({ ...next, bankEndpoint: address, bankApiKey: key }, bankOptions).info(); }
      catch { continue; }
      if (!info?.terminalId || !info?.serialNumber) continue;
      const identity = `${info.terminalId}:${info.serialNumber}`;
      if (current.bankIdentity && current.bankIdentity !== identity) continue;
      Object.assign(next, { bankEndpoint: address, bankEnabled: true, bankIdentity: identity, bankFollowsFiscal: followsFiscal });
      return 'verified';
    }
    if (current.bankEnabled) throw new NbaError('NBA_BANK_PAIR', 'Əvvəl qoşulmuş bank terminalı təsdiqlənmədi. Mövcud ayarlar saxlanıldı.');
    return 'unavailable';
  }

  const pair = (input = {}) => exclusive(async () => {
    const root = scope(), c = config();
    const selected = discovery?.root === root && clock() <= discovery.expiresAt && discovery.devices.find((d) => d.endpoint === input.endpoint);
    if (!selected) throw new NbaError('NBA_DISCOVERY', 'NBA cihazını yenidən axtarıb seçin.');
    if (c.activatedAt && c.deviceId && c.deviceId !== selected.id) throw new NbaError('NBA_DEVICE', 'Gözləyən çeklər başqa tokenə köçürülmür. Əvvəl qoşulmuş tokeni seçin.');
    const other = conflict(); if (other) throw new NbaError('NBA_CONFLICT', other);
    const factory = String(input.factoryNumber || '').trim();
    const factoryNumber = factory || c.factoryNumber || selected.factoryNumber;
    if (!factoryNumber) throw new NbaError('NBA_CONFIG', 'NBA kassanın zavod nömrəsini göstərmədi. Zavod nömrəsini daxil edin.');
    if (c.activatedAt && c.factoryNumber && c.factoryNumber !== factoryNumber) throw new NbaError('NBA_DEVICE', 'Əvvəl qoşulmuş kassanın zavod nömrəsi ilə qoşulun.');
    const next = applySettings(c, { ...input, endpoint: selected.endpoint, factoryNumber, bankEnabled: c.bankEnabled });
    const api = client(next), info = (await api.call('getInfo')).data;
    if (root !== scope()) throw new NbaError('NBA_SCOPE', 'Filial dəyişdi. Əməliyyatı yenidən açın.');
    const actual = fiscalDevice(info, selected.endpoint);
    if (!actual || actual.id !== selected.id || (actual.factoryNumber && actual.factoryNumber !== next.factoryNumber)) {
      throw new NbaError('NBA_DEVICE', 'Cihazın kimliyi və ya kassanın zavod nömrəsi uyğun gəlmir.');
    }
    const shift = (await api.call('getShiftStatus')).data;
    if (typeof shift.shift_open !== 'boolean') throw new NbaError('NBA_RESPONSE', 'Token növbə vəziyyətini qaytarmadı.');
    if (root !== scope()) throw new NbaError('NBA_SCOPE', 'Filial dəyişdi. Əməliyyatı yenidən açın.');
    const bank = await verifyBank(c, next, next.bankEndpoint !== c.bankEndpoint);
    if (bank !== 'verified') {
      for (const field of ['bankEndpoint', 'bankEnabled', 'bankSecret', 'bankIdentity', 'bankFollowsFiscal', 'bankTimeoutSec', 'bankAmountUnit']) {
        if (Object.hasOwn(c, field)) next[field] = c[field]; else delete next[field];
      }
    }
    const now = clock();
    Object.assign(next, { enabled: true, deviceId: actual.id, activatedAt: c.activatedAt || now, verifiedAt: now, info, connectionBlocked: false, lastConnectionError: null });
    await saveSettings(root, c, next);
    healthAt = 0;
    return { config: publicConfig(next), bank, shift };
  });

  // ------------------------------------------------------------ duplicate-safe document sending (integrator condition 3)
  /** Is `job` the token's document? Only getLastDocument (or the tape, if a later one exists) can say. */
  async function resolveUnknown(api, job) {
    let last;
    try { last = (await api.call('getLastDocument')).data; }
    catch (e) { if (e.code === 'NBA_231') return { created: false }; throw e; }
    if (sameDocument(last, job.docType, job.request, job.expectedNumber)) return { created: true, last };
    const number = Number(last?.doc?.docNumber);
    if (!Number.isInteger(job.expectedNumber) || !Number.isFinite(number) || number <= job.expectedNumber) return { created: false };
    // A later document exists: look for ours on the shift's control tape (number, type and total).
    const tape = (await api.call('getControlTape')).data?.tape || [];
    const row = tape.find((t) => Number(t.number) === job.expectedNumber);
    if (row && row.type === job.docType && Math.abs(Number(row.total_sum) - Number(job.request.sum || 0)) < 0.005) {
      throw new NbaError('NBA_REVIEW', `Çek №${job.expectedNumber} tokendə var, amma Fiscal ID-si yalnız tokenin nəzarət lentində görünür. NBA servisi ilə yoxlayın; çeki təkrar vurmayın.`, { uncertain: true });
    }
    return { created: false };
  }

  function resultFrom(data, info, warning) {
    const id = String(data.document_id || '');
    if (!id) throw new NbaError('NBA_UNKNOWN', 'Token document_id qaytarmadı. Son sənəd yoxlanılacaq.', { uncertain: true });
    return { documentId: id, documentNumber: data.document_number ?? data.docNumber ?? null, shiftDocumentNumber: data.shift_document_number ?? data.positionInShift ?? null,
      shortDocumentId: String(data.short_document_id || id.slice(0, 12)), qrData: qrOf(info, id), createdAt: Date.parse(data.createdAtUtc || '') || clock(), ...(warning ? { warning } : {}) };
  }

  /** Sends job.request once. A lost answer is settled through getLastDocument before anything is resent. */
  async function send(api, j, job) {
    const flush = () => j.flush();
    if (['sending', 'unknown'].includes(job.state) && Number.isInteger(job.expectedNumber)) {
      const found = await resolveUnknown(api, job);
      if (found.created) { const info = (await api.call('getInfo')).data; job.result = { ...resultFrom({ ...found.last.doc, document_id: found.last.document_id }, info), recovered: true }; job.state = 'done'; delete job.error; flush(); return job.result; }
    }
    const info = (await api.call('getInfo')).data;
    job.prevDocNumber = Number.isInteger(info.last_doc_number) ? info.last_doc_number : undefined;
    job.expectedNumber = Number.isInteger(job.prevDocNumber) ? job.prevDocNumber + 1 : undefined;
    job.state = 'sending'; job.attempts = (job.attempts || 0) + 1; job.updatedAt = clock(); flush(); // fsynced before the first byte leaves
    try {
      const out = await api.createDocument(job.docType, job.request, job.prevDocNumber);
      job.result = resultFrom(out.data, info, out.warning); job.state = 'done'; delete job.error; flush(); return job.result;
    } catch (error) {
      if (!error.uncertain) throw error;
      job.state = 'unknown'; job.error = safeError(error); flush();
      try {
        const found = await resolveUnknown(api, job);
        if (found.created) { job.result = { ...resultFrom({ ...found.last.doc, document_id: found.last.document_id }, info), recovered: true }; job.state = 'done'; delete job.error; flush(); return job.result; }
        job.state = 'retry'; flush(); // the token's last document is older: nothing was created, a resend is safe
        throw new NbaError('NBA_NOT_CREATED', 'Token çeki yaratmadı (son sənəd yoxlandı). Növbəti cəhddə yenidən göndəriləcək.', { retryable: true });
      } catch (check) { if (check.code === 'NBA_NOT_CREATED') throw check; throw error; }
    }
  }

  async function printJob(c, job, info, extra = {}) {
    if (!c.printReceipts) return;
    try {
      const parentLines = job.docType === 'rollback' && job.parentId ? journal().jobs[job.parentId]?.request?.items : undefined;
      const out = await print(forms.documentForm(job, info, { width: c.width, parentLines, ...extra }), { qr: job.result.qrData, openCashDrawer: !extra.copy && c.openCashDrawer && Number(job.request.cashSum || job.request.sum || 0) > 0 && ['sale', 'deposit', 'withdraw', 'money_back', 'rollback'].includes(job.docType) });
      if (out?.printed === false && out.error) throw new Error(out.error);
      delete job.printError;
    } catch (e) { job.printError = String(e?.message || e).slice(0, 200); }
  }

  const blocked = (c) => { if (c.connectionBlocked) throw new NbaError('NBA_BLOCKED', c.lastConnectionError?.message || 'Token bağlantısını yenidən yoxlayın.'); };
  const blockOn = (root, c, error) => { const code = Number(String(error?.code || '').replace('NBA_', '')); if (BLOCKING.has(code)) atomic(path.join(root, 'config.json'), { ...c, connectionBlocked: true, lastConnectionError: safeError(error) }); };

  // ------------------------------------------------------------ outbox
  const process = () => exclusive(async () => {
    const root = scope(), c = config(); if (!c.enabled) return { enabled: false, results: [] };
    blocked(c);
    const rows = await source.pending(c.activatedAt), results = []; if (!rows.length) return { enabled: true, results };
    const api = client(c); let info, shift;
    try { info = (await api.call('getInfo')).data; shift = (await api.call('getShiftStatus')).data; } catch (e) { blockOn(root, c, e); throw e; }
    if (String(info.cashbox_factory_number) !== c.deviceId) throw new NbaError('NBA_DEVICE', 'Token dəyişib. Göndəriş dayandırıldı.');
    if (shift.shift_open !== true) throw new NbaError('NBA_503', 'Növbə bağlıdır. NBA bölməsində növbəni açın.');
    const book = bankBook();
    for (const snapshot of rows) {
      if (root !== scope()) break;
      const j = journal(root); let job = j.jobs[snapshot.id];
      if (job?.state === 'done') { await source.finish(snapshot.id, 'success', job.result); results.push({ id: snapshot.id, state: 'done' }); continue; }
      if (job && ['rejected', 'review'].includes(job.state)) { results.push({ id: job.id, state: job.state, error: job.error }); continue; }
      try {
        if (!job?.request) {
          const parent = snapshot.parentId ? j.jobs[snapshot.parentId] : undefined;
          const pay = { ...(snapshot.payment || {}) };
          const entry = pay.rrn && book.entries.find((e) => e.rrn === pay.rrn && e.type === 'sale' && e.status === 'approved');
          if (entry && entry.approvalCode) pay.approvalCode = entry.approvalCode;
          let built = buildDocument({ ...snapshot, payment: pay }, c, parent);
          // Whole receipt returned in the same shift => "Ləğv" (rollback) instead of "Qaytarma".
          if (snapshot.kind === 'refund' && parent?.result && built.totalMinor === parent.totalMinor && built.items.length === (parent.lines || []).length
            && built.items.every((it) => (parent.lines || []).some((o) => o.lineId === it.lineId && Math.abs(o.itemQuantity - it.itemQuantity) < 1e-9))
            && parent.result.createdAt >= (Date.parse(shift.shift_open_time || '') || Infinity)) built = { ...buildRollback(parent, snapshot.cashierName), items: [], totalMinor: built.totalMinor };
          job = { id: snapshot.id, parentId: snapshot.parentId, deviceId: c.deviceId, docType: built.docType, request: built.data, lines: built.items, totalMinor: built.totalMinor, state: 'ready', createdAt: clock(), attempts: 0 };
          j.jobs[job.id] = job; j.flush();
        }
        if (job.deviceId !== c.deviceId) throw new NbaError('NBA_DEVICE', 'Bu çek başqa tokenə bağlıdır.');
        await send(api, j, job);
        await printJob(c, job, info); j.flush();
        if (root !== scope()) break;
        await source.finish(job.id, 'success', job.result); results.push({ id: job.id, state: 'done', warning: job.result.warning, printError: job.printError });
      } catch (error) {
        if (root !== scope()) break;
        if (job?.state === 'done') throw error; // never undo a fiscal success because the local acknowledgement failed
        if (!job) { job = { id: snapshot.id, parentId: snapshot.parentId, deviceId: c.deviceId, createdAt: clock(), attempts: 0 }; j.jobs[job.id] = job; }
        job.state = error.uncertain ? 'unknown' : error.retryable ? 'retry' : error.code === 'NBA_REVIEW' ? 'review' : 'rejected';
        job.error = safeError(error); j.flush(); blockOn(root, c, error);
        await source.finish(snapshot.id, job.state === 'unknown' ? 'unknown' : ['rejected', 'review'].includes(job.state) ? 'blocked' : 'failed', job.error).catch(() => {});
        results.push({ id: snapshot.id, state: job.state, error: job.error });
        if (error.retryable || error.uncertain || BLOCKING.has(Number(String(error.code).replace('NBA_', ''))) || ['NBA_503', 'NBA_504', 'NBA_DEVICE'].includes(error.code)) break;
      }
    }
    return { enabled: true, results };
  });

  const retry = (id) => exclusive(async () => {
    const j = journal(), job = j.jobs[id]; if (!job) throw new NbaError('NBA_NOT_FOUND', 'Sənəd tapılmadı.');
    if (job.state === 'done') return job.result;
    // An unknown outcome is never reset by hand: the next send settles it with getLastDocument first.
    if (job.state === 'rejected' && !job.request) delete j.jobs[id]; else if (job.state !== 'unknown') { job.state = 'ready'; delete job.error; }
    j.flush(); await source.finish(id, 'pending', { retry: true }).catch(() => {}); return { ready: true };
  });

  // ------------------------------------------------------------ commands from the NBA panel
  const hasOpen = (j) => j.unresolved().some((x) => x.state !== 'done' && ['sale', 'money_back', 'rollback', 'deposit', 'withdraw', 'correction'].includes(x.docType));
  const keyOk = (key) => { if (!/^[-a-zA-Z0-9:]{8,100}$/.test(String(key || ''))) throw new NbaError('NBA_KEY', 'Əməliyyat açarı tələb olunur.'); };

  async function documentCommand(c, api, info, key, docType, data) {
    keyOk(key); const j = journal(), id = 'command:' + key; let job = j.jobs[id];
    if (job && (job.docType !== docType || JSON.stringify(job.request) !== JSON.stringify(data))) throw new NbaError('NBA_KEY', 'Eyni açar dəyişmiş məlumatla istifadə edilə bilməz.');
    if (job?.state === 'done') return job;
    job ??= { id, deviceId: c.deviceId, docType, request: data, createdAt: clock(), state: 'ready', attempts: 0 }; j.jobs[id] = job;
    try { await send(api, j, job); } catch (e) { job.state = e.uncertain ? 'unknown' : e.retryable ? 'retry' : 'rejected'; job.error = safeError(e); j.flush(); throw e; }
    await printJob(c, job, info); j.flush();
    return job;
  }

  const cashAvailable = (x) => { const c = x.currencies?.[0] || {}; const n = (k) => Number(c[k] || 0);
    return n('saleCashSum') - n('moneyBackCashSum') - n('rollbackCashSum') + n('correctionCashSum') + n('prepayCashSum') + n('creditpayCashSum') + n('depositSum') - n('withdrawSum'); };
  const report = async (c, kind, data, info, extra) => { if (c.printReceipts) { try { const o = await print(forms.reportForm(kind, data, info, { width: c.width, ...extra }), { qr: kind === 'z' ? qrOf(info, data.document_id) : '' }); if (o?.printed === false && o.error) throw new Error(o.error); } catch (e) { return String(e.message || e); } } return ''; };

  const command = (operation, data = {}, key = '') => exclusive(async () => {
    const root = scope(), c = config(); if (!c.verifiedAt) throw new NbaError('NBA_CONFIG', 'Əvvəl bağlantını yoxlayın.'); blocked(c);
    const api = client(c); const info = (await api.call('getInfo')).data;
    if (String(info.cashbox_factory_number) !== c.deviceId) throw new NbaError('NBA_DEVICE', 'Token seriya nömrəsi uyğun deyil.');
    const cashier = String(data.cashier || 'Kassir').slice(0, 64);
    try {
      switch (operation) {
        case 'getInfo': return { info, health: healthOf(info, { now: clock(), unsent }) };
        case 'getShiftStatus': case 'getLastDocument': return (await api.call(operation)).data;
        case 'openShift': await api.call('openShift'); return (await api.call('getShiftStatus')).data;
        case 'toLogout': return { ok: true }; // every call logs in afresh; nothing stays open
        case 'getXReport': { const x = (await api.call('getXReport')).data; unsent = Number(x.docCountToSend || 0); unsentAt = clock(); return { report: x, printError: await report(c, 'x', x, info), health: healthOf(info, { now: clock(), unsent }) }; }
        case 'getPeriodicZReport': {
          const from = new Date(fiscalDateInput(data.from)), to = new Date(fiscalDateInput(data.to));
          if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) throw new NbaError('NBA_VALIDATION', 'Tarix aralığını seçin.');
          const z = (await api.call('getPeriodicZReport', { from: from.toISOString().replace(/\.\d+Z$/, 'Z'), to: to.toISOString().replace(/\.\d+Z$/, 'Z') })).data;
          return { report: z, printError: await report(c, 'periodic', z, info, { from: from.getTime(), to: to.getTime() }) };
        }
        case 'getControlTape': {
          const tape = (await api.call('getControlTape')).data; unsent = (tape.tape || []).filter((t) => t.delivered === false).length; unsentAt = clock();
          let printError = ''; if (c.printReceipts) try { await print(forms.controlTapeForm(tape, info, { width: c.width }), {}); } catch (e) { printError = e.message; }
          return { tape, printError };
        }
        case 'closeShift': {
          keyOk(key); const j = journal(root), id = 'command:' + key;
          if (j.jobs[id]?.state === 'done') return j.jobs[id].result;
          if (hasOpen(j)) throw new NbaError('NBA_PENDING', 'Əvvəl gözləyən fiskal çekləri həll edin (Z hesabatı onları qabaqlaya bilməz).');
          const pending = await source.pending(c.enabled ? c.activatedAt : Number.MAX_SAFE_INTEGER); if (pending.length) throw new NbaError('NBA_PENDING', 'Göndərilməmiş satışlar var. Əvvəl "Göndər" düyməsini basın.');
          j.jobs[id] = { id, deviceId: c.deviceId, docType: 'zreport', createdAt: clock(), state: 'sending' }; j.flush();
          let z; try { z = (await api.call('closeShift')).data; } catch (e) { j.jobs[id].state = e.uncertain ? 'unknown' : 'rejected'; j.jobs[id].error = safeError(e); j.flush(); throw e; }
          unsent = Number(z.docCountToSend || 0); unsentAt = clock();
          const job = j.jobs[id]; job.state = 'done'; job.result = { report: z, documentId: z.document_id || '' }; job.printError = await report(c, 'z', z, info); j.flush();
          atomic(path.join(scope(), 'last-z.json'), { report: z, at: clock() });
          return { ...job.result, printError: job.printError, health: healthOf(info, { now: clock(), unsent }) };
        }
        case 'zCopy': { const last = read(path.join(scope(), 'last-z.json'), null); if (!last) throw new NbaError('NBA_NOT_FOUND', 'Bu kassada Z hesabatı hələ alınmayıb.'); return { report: last.report, printError: await report(c, 'z', last.report, info, { copy: true }) }; }
        case 'saleCopy': {
          const j = journal(root), job = j.jobs[String(data.id || '')] || Object.values(j.jobs).filter((x) => x.state === 'done' && x.docType === 'sale').sort((a, b) => b.createdAt - a.createdAt)[0];
          if (!job?.result) throw new NbaError('NBA_NOT_FOUND', 'Fiskal çek tapılmadı.');
          await printJob({ ...c, printReceipts: true }, job, info, { copy: true }); j.flush(); return { id: job.id, printError: job.printError || '' };
        }
        case 'deposit': case 'withdraw': {
          const sum = Number(data.sum); if (!(sum > 0) || Math.round(sum * 100) !== sum * 100) throw new NbaError('NBA_VALIDATION', 'Məbləği 0.00 formatında yazın.');
          if (hasOpen(journal(root))) throw new NbaError('NBA_PENDING', 'Əvvəl gözləyən fiskal çekləri həll edin.');
          if (operation === 'withdraw') { const x = (await api.call('getXReport')).data, left = cashAvailable(x); if (sum > left + 0.001) throw new NbaError('NBA_LIMIT', `Kassada ${left.toFixed(2)} AZN nağd var. Məxaric bu məbləği keçə bilməz.`); }
          const job = await documentCommand(c, api, info, key, operation, { cashier, currency: 'AZN', sum });
          return { result: job.result, printError: job.printError || '' };
        }
        case 'correction': {
          const first = fiscalDateInput(data.firstOperationAt ?? data.firstOperationAtUtc);
          const last = fiscalDateInput(data.lastOperationAt ?? data.lastOperationAtUtc);
          if (!Number.isFinite(first) || !Number.isFinite(last) || first > last || last > clock()) throw new NbaError('NBA_VALIDATION', 'Korreksiya tarixlərini yoxlayın: gələcək tarix və tərs aralıq olmaz.');
          const cash = Math.round(Number(data.cashSum || 0) * 100), card = Math.round(Number(data.cashlessSum || 0) * 100), vat = Number(data.vatPercent ?? c.vatPercent);
          if (cash < 0 || card < 0 || cash + card <= 0 || !VAT_PERCENTS.includes(vat)) throw new NbaError('NBA_VALIDATION', 'Korreksiya məbləğlərini və vergini yoxlayın.');
          if (hasOpen(journal(root))) throw new NbaError('NBA_PENDING', 'Əvvəl gözləyən fiskal çekləri həll edin.');
          const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
          const job = await documentCommand(c, api, info, key, 'correction', { cashier, firstOperationAtUtc: iso(first), lastOperationAtUtc: iso(last), currency: 'AZN', sum: money(cash + card), cashSum: money(cash), cashlessSum: money(card), prepaymentSum: 0, creditSum: 0, bonusSum: 0, vatAmounts: [{ vatSum: money(cash + card), vatPercent: vat }] });
          return { result: job.result, printError: job.printError || '' };
        }
        default: throw new NbaError('NBA_ACTION', 'Əməliyyat tanınmır.');
      }
    } catch (e) { blockOn(root, c, e); throw e; }
  });

  // ------------------------------------------------------------ status / warnings (integrator conditions 1 and 2)
  const status = async ({ refresh = false } = {}) => {
    const c = config(); if (!c.verifiedAt) return { configured: false };
    const j = journal();
    const open = j.unresolved().filter((x) => x.state !== 'done');
    if (refresh || clock() - healthAt > 60000) {
      try {
        const api = client(c); const info = (await api.call('getInfo')).data;
        if (c.enabled && !c.connectionBlocked && clock() - unsentAt > 600000) { try { const tape = (await api.call('getControlTape')).data; unsent = (tape.tape || []).filter((t) => t.delivered === false).length; unsentAt = clock(); } catch { /* keep the last count */ } }
        health = healthOf(info, { now: clock(), unsent }); health.reachable = true;
      } catch (e) { health = { reachable: false, warnings: [{ level: 'danger', code: 'UNREACHABLE', message: safeError(e).message }] }; }
      healthAt = clock(); notify(health);
    }
    return { configured: true, enabled: c.enabled, health, open: open.map(({ request, lines, ...x }) => x), unknown: open.some((x) => x.state === 'unknown') };
  };

  // ------------------------------------------------------------ bank terminal
  async function printBank(c, r, kind) {
    if (!c.printReceipts) return '';
    const signature = !!r.signature;
    if (signature) { try { fs.mkdirSync(path.join(scope(), 'signatures'), { recursive: true }); fs.writeFileSync(path.join(scope(), 'signatures', `${r.trnid || clock()}.png`), r.signature); } catch { /* the paper copy still prints */ } }
    const parts = r.status === 'approved' ? [['Müştəri qəbzi', r.customer], ['Xəzinədar qəbzi', r.merchant]] : [['Bank: ' + (kind || 'əməliyyat') + ' — təsdiqlənmədi', r.error?.length ? r.error : r.merchant?.length ? r.merchant : r.customer]];
    let lines = [];
    for (const [title, raw] of parts) if (raw?.length) lines = lines.concat(forms.bankForm(title, receiptText(raw), { signatureSaved: signature }));
    if (!lines.length) lines = forms.bankForm('Bank terminalı', [{ text: r.message || r.status }, { text: r.responseCode ? 'Cavab kodu: ' + r.responseCode : '' }, { text: r.rrn ? 'RRN: ' + r.rrn : '' }]);
    try { const o = await print(lines, {}); if (o?.printed === false && o.error) return o.error; return ''; } catch (e) { return String(e.message || e); }
  }
  const publicEntry = ({ response, ...e }) => e;

  /** Card payment from the POS: one charge per POS idempotency key, never two. */
  async function bankCharge({ key, amountMinor }) {
    keyOk(key); const c = config(), book = bankBook();
    const prior = book.entries.find((e) => e.id === key && e.type === 'sale');
    if (prior?.status === 'approved' && prior.amountMinor === amountMinor && !prior.attached) return publicEntry(prior);
    if (prior && ['started', 'unknown'].includes(prior.status)) throw new NbaError('NBA_BANK_UNKNOWN', `Əvvəlki kart əməliyyatının (TRN ${prior.trnid || '?'}) nəticəsi bilinmir. Bank bölməsində "Yoxla" basın.`);
    const entry = { id: prior ? `${key}:${clock()}` : key, type: 'sale', amountMinor, status: 'started', createdAt: clock() }; book.entries.push(entry); saveBank(book);
    let r;
    try { r = await bank().transaction('sale', { amountMinor, onUpdate: (u) => { if (u.trnid && !entry.trnid) { entry.trnid = u.trnid; const b = bankBook(); const e = b.entries.find((x) => x.id === entry.id); if (e) { e.trnid = u.trnid; saveBank(b); } } } }); }
    catch (e) { const b = bankBook(); const x = b.entries.find((y) => y.id === entry.id); if (x) { x.status = 'failed'; x.message = safeError(e).message; saveBank(b); } throw e; }
    const b = bankBook(), x = b.entries.find((y) => y.id === entry.id);
    Object.assign(x, { status: r.status, trnid: r.trnid, rrn: r.rrn, approvalCode: r.approvalCode, pan: r.pan, responseCode: r.responseCode, message: r.message, finishedAt: clock() });
    x.printError = await printBank(c, r, 'Satış');
    if (r.late) { saveBank(b); await autoVoid(x, 'Təsdiq vaxt bitdikdən sonra gəldi'); throw new NbaError('NBA_BANK_TIMEOUT', 'Bank əməliyyatının vaxtı bitdi; gec gələn təsdiq avtomatik ləğv edildi. Kart ödənişi qeydə alınmadı.'); }
    if (r.status === 'timeout' || r.status === 'unknown') { saveBank(b); throw new NbaError('NBA_BANK_' + r.status.toUpperCase(), r.message + ' Kart ödənişi qeydə alınmadı.'); }
    if (r.status !== 'approved') { saveBank(b); throw new NbaError('NBA_BANK_DECLINED', `Bank ödənişi təsdiqlənmədi: ${r.message || r.responseCode}`); }
    if (!/^\d{12}$/.test(r.rrn)) { saveBank(b); await autoVoid(x, 'RRN 12 rəqəm deyil'); throw new NbaError('NBA_BANK_RRN', 'Terminal düzgün RRN qaytarmadı; ödəniş ləğv edildi.'); }
    saveBank(b); return publicEntry(x);
  }

  /** AutoVoid: the bank approved but the POS did not record the payment. */
  async function autoVoid(entry, reason) {
    const c = config(); let r;
    try { r = await bank().transaction('void', { amountMinor: entry.amountMinor, rrn: entry.rrn }); }
    catch (e) { r = { status: 'failed', message: safeError(e).message }; }
    const b = bankBook(), x = b.entries.find((y) => y.id === entry.id) || entry;
    x.autoVoid = { at: clock(), reason, status: r.status, rrn: r.rrn, message: r.message };
    x.status = r.status === 'approved' ? 'voided' : 'void_failed';
    if (r.trnid) x.printError = await printBank(c, r, 'Ləğv (AutoVoid)');
    saveBank(b);
    notify({ warnings: [{ level: 'danger', code: 'AUTOVOID', message: x.status === 'voided' ? `Kassa ödənişi qeydə almadı; bank əməliyyatı (RRN ${entry.rrn}) avtomatik ləğv edildi. Müştəridən yenidən ödəniş alın.` : `Kassa ödənişi qeydə almadı və bank ləğvi alınmadı (RRN ${entry.rrn}). Terminalda əl ilə ləğv edin!` }] });
    return x;
  }

  /** Refund or void of a card payment: void while the batch is still open and the amount is whole, refund otherwise. */
  async function bankReturn({ rrn, amountMinor, key }) {
    keyOk(key); const c = config(), book = bankBook();
    const prior = book.entries.find((e) => e.id === key);
    if (prior?.status === 'approved') return publicEntry(prior);
    const original = book.entries.find((e) => e.type === 'sale' && e.rrn === rrn && ['approved'].includes(e.status));
    const type = original && original.createdAt > (book.lastSettlementAt || 0) && original.amountMinor === amountMinor ? 'void' : 'refund';
    const entry = { id: key, type, amountMinor, rrn, status: 'started', createdAt: clock() }; book.entries.push(entry); saveBank(book);
    let r; try { r = await bank().transaction(type, { amountMinor, rrn }); } catch (e) { const b = bankBook(); b.entries.find((y) => y.id === key).status = 'failed'; saveBank(b); throw e; }
    const b = bankBook(), x = b.entries.find((y) => y.id === key);
    Object.assign(x, { status: r.status, trnid: r.trnid, approvalCode: r.approvalCode, message: r.message, finishedAt: clock() });
    if (r.status === 'approved' && type === 'void' && original) { const o = b.entries.find((y) => y.id === original.id); if (o) o.status = 'voided'; }
    x.printError = await printBank(c, r, type === 'void' ? 'Ləğv' : 'Qaytarma'); saveBank(b);
    if (r.status !== 'approved') throw new NbaError('NBA_BANK_DECLINED', `Bank ${type === 'void' ? 'ləğvi' : 'qaytarması'} alınmadı: ${r.message || r.status}`);
    return publicEntry(x);
  }

  async function bankCommand(operation, data = {}) {
    const c = config(), t = bank();
    const printed = async (title, out, field) => { const r = { status: out?.status === 'approved' ? 'approved' : 'declined', customer: out?.[field] || [], merchant: [], error: out?.errorreceipt || [], message: out?.status }; if (!c.printReceipts) return ''; const ln = forms.bankForm(title, receiptText(r.customer.length ? r.customer : r.error)); try { const o = await print(ln, {}); return o?.printed === false ? o.error || '' : ''; } catch (e) { return e.message; } };
    switch (operation) {
      case 'info': return t.info();
      case 'prereport': { const out = await t.prereport(); return { out, printError: await printed('Bank: ilkin hesabat', out, 'settlementreceipt') }; }
      case 'settlement': {
        const out = await t.settlement();
        if (out?.status === 'approved') { const b = bankBook(); b.lastSettlementAt = clock(); saveBank(b); }
        return { out, printError: await printed('Bank: gün sonu (Settlement)', out, 'settlementreceipt') };
      }
      case 'settlementCopy': { const out = await t.settlementCopy(); return { out, printError: await printed('Bank: gün sonunun surəti', out, 'settlementreceipt') }; }
      case 'transactionCopy': { const out = await t.transactionCopy(); const r = { ...t.result(out || {}, ''), status: out?.status === 'approved' ? 'approved' : 'declined' }; return { out, printError: await printBank(c, r, 'Son əməliyyatın surəti') }; }
      case 'check': {
        // Settles a card payment left "started"/"unknown"; an approval nobody recorded is voided.
        const b = bankBook(), x = b.entries.find((y) => y.id === String(data.id || '')); if (!x?.trnid) throw new NbaError('NBA_NOT_FOUND', 'Əməliyyat tapılmadı.');
        const r = await t.exclusive(() => t.follow(x.trnid, { started: t.now() }));
        Object.assign(x, { status: r.status === 'approved' && !x.attached ? 'approved' : r.status, rrn: r.rrn || x.rrn, approvalCode: r.approvalCode || x.approvalCode, message: r.message }); saveBank(b);
        if (r.status === 'approved' && !x.attached) return autoVoid(x, 'Nəticə gec gəldi, kassa ödənişi qeydə almayıb');
        return publicEntry(x);
      }
      case 'void': { const b = bankBook(), x = b.entries.find((y) => y.id === String(data.id || '')); if (!x || x.type !== 'sale' || x.status !== 'approved') throw new NbaError('NBA_NOT_FOUND', 'Ləğv ediləcək təsdiqlənmiş əməliyyat tapılmadı.'); if (x.attached) throw new NbaError('NBA_ATTACHED', 'Bu ödəniş kassada qeydə alınıb. Qaytarmanı satış üzərindən edin.'); return autoVoid(x, 'Əl ilə ləğv'); }
      case 'journal': return { entries: bankBook().entries.slice(-100).reverse().map(publicEntry), lastSettlementAt: bankBook().lastSettlementAt };
      default: throw new NbaError('NBA_ACTION', 'Bank əməliyyatı tanınmır.');
    }
  }

  // ------------------------------------------------------------ hooks the main process wraps around POS calls
  const rrnOf = (method, payload) => String(payload?.rrn || payload?.payment?.terminalRef || '');
  /** Refuses a POS call that would record a card payment the bank already voided. */
  function beforePosCall(method, payload) {
    const rrn = rrnOf(method, payload); if (!rrn || !config().bankEnabled) return;
    const e = bankBook().entries.find((x) => x.type === 'sale' && x.rrn === rrn);
    if (e && e.status !== 'approved') throw new NbaError('NBA_BANK_VOIDED', 'Bu kart ödənişi bankda ləğv edilib. Ödənişi yenidən alın.');
  }
  /** Marks the bank payment as recorded, or voids it when the POS refused it (a timeout stays for review). */
  async function afterPosCall(method, payload, result) {
    const rrn = rrnOf(method, payload); if (!rrn || !config().bankEnabled) return;
    const b = bankBook(), e = b.entries.find((x) => x.type === 'sale' && x.rrn === rrn && x.status === 'approved' && !x.attached); if (!e) return;
    if (result?.success) { e.attached = String(result.data?.payment?.id || result.data?.id || result.data?.saleId || method); saveBank(b); return; }
    if (/TIMEOUT|UNAVAILABLE/i.test(String(result?.error?.code || ''))) { e.review = 'POS cavab vermədi; ödənişin qeydə alındığını yoxlayın'; saveBank(b); return; }
    await autoVoid(e, result?.error?.message || 'POS ödənişi qəbul etmədi');
  }
  /** The original card payment's bank RRN, for a refund. */
  const bankEntryForPayment = (paymentId) => bankBook().entries.find((x) => x.type === 'sale' && x.attached === String(paymentId) && x.status === 'approved');

  return {
    get: () => publicConfig(config()), save, connect, discover, pair, process, retry, command, status,
    bankCharge, bankReturn, bankCommand, beforePosCall, afterPosCall, bankEntryForPayment,
    history: () => Object.values(journal().jobs).map(({ request, lines, ...job }) => job).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
    documentStatus: (id) => journal().jobs[id], hasPending: () => hasOpen(journal()),
  };
}

module.exports = { createNbaService, DEFAULTS };
