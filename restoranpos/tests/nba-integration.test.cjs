'use strict';
// NBA e-kassa token + bank terminal against the HTTP mocks in integrations/nba/mock.cjs.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { buildDocument, healthOf, sameDocument, itemName } = require('../integrations/nba/fiscal.cjs');
const { createNbaService } = require('../integrations/nba/service.cjs');
const { startToken, startTerminal, createTokenState, createTerminalState } = require('../integrations/nba/mock.cjs');
const { reportForm, documentForm } = require('../integrations/nba/forms.cjs');

const sale = (id = 'sale:o1', extra = {}) => ({ id, saleId: id.slice(5), kind: 'sale', totalMinor: 1750, serviceMinor: 0, cashierName: 'Əli', createdAt: 1_900_000_000_000,
  items: [{ lineId: 'l1', productId: 'p1', name: 'Çörək', barcode: '', unit: 'ədəd', quantityMilli: 2000, lineTotalMinor: 250 }, { lineId: 'l2', productId: 'p2', name: 'Çay\tdəstgahı', barcode: '4006381333931', unit: 'ədəd', quantityMilli: 1000, lineTotalMinor: 1500 }],
  payment: { cashMinor: 1750, cardMinor: 0 }, ...extra });

async function fixture({ rows = [sale()], terminal = false, now } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'possistem-nba-test-'));
  const token = createTokenState(); const tok = await startToken(token);
  const termState = createTerminalState(); const term = terminal ? await startTerminal(termState) : null;
  const done = new Set(), printed = [];
  let clock = now ?? 1_800_000_000_000;
  const service = createNbaService({
    getRoot: () => root, secretBox: { available: () => true, encrypt: (s) => Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s, 'base64').toString() },
    source: { pending: async (since) => rows.filter((r) => r.createdAt >= since && !done.has(r.id)), finish: async (id, status) => { if (status === 'success') done.add(id); } },
    print: async (lines, opts) => { printed.push({ lines, opts, text: lines.map((l) => l.text).join('\n') }); return { printed: true }; },
    clock: () => clock,
    bankOptions: { now: () => clock, sleep: async (ms) => { clock += ms; } },
  });
  await service.save({ endpoint: `127.0.0.1:${tok.port}`, factoryNumber: token.factory, pin: token.pin, vatPercent: 18 });
  await service.connect();
  await service.save({ enabled: true });
  if (terminal) await service.save({ bankEnabled: true, bankEndpoint: `127.0.0.1:${term.port}`, bankApiKey: termState.apikey });
  await service.command('openShift', {}, 'open-shift-1');
  return { root, token, termState, service, printed, rows, done, advance: (ms) => { clock += ms; }, close: async () => { await tok.close(); if (term) await term.close(); fs.rmSync(root, { recursive: true, force: true }); } };
}

test('sale document: totals, VAT groups, card transactions and token-safe names', () => {
  const s = sale('sale:a', { totalMinor: 1700, serviceMinor: 100, payment: { cashMinor: 700, cardMinor: 1000, rrn: '135412884367', approvalCode: '414119' } });
  const { docType, data } = buildDocument(s, { vatPercent: 18, vatOverrides: { p1: 0 } });
  assert.equal(docType, 'sale');
  const items = data.items.reduce((n, i) => n + Math.round(i.itemSum * 100), 0);
  assert.equal(items, 1700); assert.equal(Math.round(data.sum * 100), 1700);
  assert.equal(Math.round(data.vatAmounts.reduce((n, v) => n + v.vatSum, 0) * 100), 1700);
  assert.deepEqual(data.vatAmounts.map((v) => v.vatPercent).sort(), [0, 18]);
  for (const i of data.items) assert.ok(Math.abs(i.itemSum - i.itemPrice * i.itemQuantity) <= 0.01 * i.itemQuantity + 0.01);
  assert.deepEqual(data.transactions, [{ rrn: '135412884367', approval_code: '414119', amount: 10, type: 'PURCHASE' }]);
  assert.equal(data.items[1].itemName, 'Çay dəstgahı'); assert.equal(data.items[1].itemCodeType, 2);
  assert.equal(itemName('Pizza 🍕 \\\\ "Marg"'), 'Pizza / "Marg"');
  assert.throws(() => buildDocument(sale('sale:b', { payment: { cashMinor: 1 } }), { vatPercent: 18 }), /cəmi/);
});

test('condition 1 and 2: offline days, 7-day block warning, unsent receipts', () => {
  const now = Date.parse('2025-06-21T10:00:00Z');
  assert.equal(healthOf({ last_online_time: '2025-06-21T09:57:00Z', state: 'ACTIVE' }, { now }).warnings.length, 0);
  const one = healthOf({ last_online_time: '2025-06-20T13:17:46Z', state: 'ACTIVE' }, { now });
  assert.equal(one.offlineDays, 1); assert.match(one.warnings[0].message, /1 gündür.*6 gün sonra bloklanacaq/);
  assert.match(healthOf({ last_online_time: '2025-06-14T10:00:00Z' }, { now }).warnings[0].message, /bloklana bilər/);
  assert.match(healthOf({ last_online_time: '2025-06-21T09:00:00Z' }, { now, unsent: 3 }).warnings.find((w) => w.code === 'UNSENT_ONLINE').message, /servis xidmətinə müraciət/);
  assert.equal(healthOf({ last_online_time: '2025-06-19T09:00:00Z' }, { now, unsent: 3 }).warnings.some((w) => w.code === 'UNSENT_OFFLINE'), true);
});

test('a sale is registered once, printed with fiscal ID and QR', async () => {
  const f = await fixture();
  try {
    await Promise.all(Array.from({ length: 5 }, () => f.service.process()));
    assert.equal(f.token.docs.length, 1); assert.equal(f.service.history()[0].state, 'done');
    const p = f.printed.find((x) => /Satış çeki/.test(x.text));
    assert.match(p.text, /Fiscal ID: DOC157/); assert.match(p.text, /NKA-nın zavod nömrəsi: P1170828642/);
    assert.equal(p.opts.qr, 'https://monitoring.e-kassa.az/#/index?doc=' + f.token.docs[0].id); assert.equal(p.opts.openCashDrawer, true);
    assert.equal(f.token.docs[0].data.incomingSum, 17.5);
  } finally { await f.close(); }
});

test('condition 3: answer lost after the token saved the receipt -> getLastDocument attaches it, no duplicate', async () => {
  const f = await fixture();
  try {
    f.token.dropNext = true;
    const out = await f.service.process();
    assert.equal(out.results[0].state, 'done');
    assert.equal(f.token.docs.length, 1);
    const job = f.service.history()[0]; assert.equal(job.result.recovered, true); assert.equal(job.result.documentId, f.token.docs[0].id);
    assert.ok(f.token.calls.includes('getLastDocument'));
    await f.service.process(); assert.equal(f.token.docs.length, 1);
    assert.ok(f.printed.some((x) => /Fiscal ID: DOC157/.test(x.text)));
  } finally { await f.close(); }
});

test('condition 3: answer lost before the token saved -> compared, then sent once as new', async () => {
  const f = await fixture();
  try {
    f.token.refuseNext = 1;
    const first = await f.service.process();
    assert.equal(first.results[0].state, 'retry'); assert.equal(f.token.docs.length, 0);
    const second = await f.service.process();
    assert.equal(second.results[0].state, 'done'); assert.equal(f.token.docs.length, 1);
  } finally { await f.close(); }
});

test('getLastDocument comparison rejects a different receipt with the same number', () => {
  const { data } = buildDocument(sale(), { vatPercent: 18 });
  const last = { document_id: 'X', doc_type: 'sale', doc: { ...data, docNumber: 157 } };
  assert.equal(sameDocument(last, 'sale', data, 157), true);
  assert.equal(sameDocument(last, 'sale', data, 158), false);
  assert.equal(sameDocument({ ...last, doc: { ...last.doc, sum: 1 } }, 'sale', data, 157), false);
  assert.equal(sameDocument({ ...last, doc_type: 'money_back' }, 'sale', data, 157), false);
});

test('whole receipt returned in the same shift is a rollback, part of it a money_back', async () => {
  const rows = [sale(), sale('sale:o2', { createdAt: 1_900_000_000_001 })];
  const f = await fixture({ rows });
  try {
    await f.service.process();
    rows.push({ id: 'refund:r1', parentId: 'sale:o1', kind: 'refund', totalMinor: 1750, serviceMinor: 0, createdAt: 1_900_000_000_002, items: sale().items, payment: { cashMinor: 1750 } });
    rows.push({ id: 'refund:r2', parentId: 'sale:o2', kind: 'refund', totalMinor: 250, serviceMinor: 0, createdAt: 1_900_000_000_003, items: [sale().items[0]], payment: { cashMinor: 250 } });
    await f.service.process();
    const types = f.token.docs.map((d) => d.type); assert.deepEqual(types, ['sale', 'sale', 'rollback', 'money_back']);
    assert.equal(f.token.docs[2].data.parentDocument, f.token.docs[0].id); assert.equal(f.token.docs[3].data.moneyBackType, 0);
    assert.ok(f.printed.some((x) => /Ləğv etmə çeki[\s\S]*Çörək/.test(x.text)), 'rollback prints the parent lines');
    assert.ok(f.printed.some((x) => /Geri qaytarma çeki/.test(x.text)));
  } finally { await f.close(); }
});

test('deposit, withdraw limit, X, control tape, Z waits for pending, Z copy, periodic Z', async () => {
  const f = await fixture({ rows: [] });
  try {
    await f.service.command('deposit', { sum: 50, cashier: 'Əli' }, 'dep-00001');
    await assert.rejects(() => f.service.command('withdraw', { sum: 60 }, 'wd-000001'), /50.00 AZN nağd/);
    await f.service.command('withdraw', { sum: 20 }, 'wd-000002');
    await f.service.command('withdraw', { sum: 20 }, 'wd-000002'); // same key replays, no second document
    assert.deepEqual(f.token.docs.map((d) => d.type), ['deposit', 'withdraw']);
    const x = await f.service.command('getXReport', {}, '');
    assert.equal(x.report.currencies[0].depositSum, 50);
    assert.ok(f.printed.some((p) => /X-hesabat[\s\S]*DVX-yə göndərilməyən çeklər sayı: 0/.test(p.text)));
    await f.service.command('getControlTape', {}, '');
    assert.ok(f.printed.some((p) => /Nəzarət lenti[\s\S]*Mədaxil №157/.test(p.text)));
    f.rows.push(sale('sale:late', { createdAt: 9_999_999_999_999 }));
    await assert.rejects(() => f.service.command('closeShift', {}, 'z-0000001'), /Göndərilməmiş satışlar/);
    await f.service.process();
    const z = await f.service.command('closeShift', {}, 'z-0000001');
    assert.ok(z.report.document_id); assert.equal(f.token.shiftOpen, false);
    assert.ok(f.printed.some((p) => /Z-hesabat \(növbənin bağlanması\)[\s\S]*Fiscal ID/.test(p.text)));
    await f.service.command('zCopy', {}, '');
    assert.ok(f.printed.some((p) => /Z-hesabat[\s\S]*SURƏT/.test(p.text)));
    await f.service.command('getPeriodicZReport', { from: '2025-01-01T00:00', to: '2025-12-31T23:59' }, '');
    assert.ok(f.printed.some((p) => /Z-hesabat \(dövürlü\)[\s\S]*Hesabat dövrü/.test(p.text)));
    await f.service.command('saleCopy', {}, '');
  } finally { await f.close(); }
});

test('correction: future dates refused, valid one registered', async () => {
  const f = await fixture({ rows: [] });
  try {
    await assert.rejects(() => f.service.command('correction', { firstOperationAtUtc: '2030-01-01T00:00:00Z', lastOperationAtUtc: '2030-01-02T00:00:00Z', cashSum: 10 }, 'corr-00001'), /gələcək/);
    await f.service.command('correction', { firstOperationAtUtc: '2025-06-18T10:00:00Z', lastOperationAtUtc: '2025-06-20T07:10:00Z', cashSum: 150, cashlessSum: 50, vatPercent: 18 }, 'corr-00002');
    assert.equal(f.token.docs[0].type, 'correction'); assert.equal(f.token.docs[0].data.sum, 200);
    assert.ok(f.printed.some((p) => /Korreksiya çeki[\s\S]*Birinci əməliyyat tarixi/.test(p.text)));
  } finally { await f.close(); }
});

test('wrong PIN blocks automatic retries (the token locks after 3 attempts)', async () => {
  const f = await fixture();
  try {
    f.token.pin = 'changed';
    const logins = () => f.token.calls.filter((c) => c === 'toLogin').length, before = logins();
    await assert.rejects(() => f.service.process(), /PIN/);
    await assert.rejects(() => f.service.process(), /PIN/);
    assert.equal(logins() - before, 1); // the second run does not touch the token
  } finally { await f.close(); }
});

test('bank: approved card payment prints both receipts, logs every request, one charge per key', async () => {
  const f = await fixture({ rows: [], terminal: true });
  try {
    const a = await f.service.bankCharge({ key: 'pay-key-0001', amountMinor: 1750 });
    assert.equal(a.status, 'approved'); assert.match(a.rrn, /^\d{12}$/); assert.equal(a.approvalCode, '414119');
    const again = await f.service.bankCharge({ key: 'pay-key-0001', amountMinor: 1750 });
    assert.equal(again.rrn, a.rrn); assert.equal(f.termState.calls.filter((c) => c === '/transaction/start').length, 1);
    assert.ok(f.printed.some((p) => /Müştəri qəbzi/.test(p.text)) && f.printed.some((p) => /Xəzinədar qəbzi/.test(p.text)));
    const log = fs.readdirSync(path.join(f.root, 'nba', 'logs')).map((n) => fs.readFileSync(path.join(f.root, 'nba', 'logs', n), 'utf8')).join('');
    assert.match(log, /transaction\/start/); assert.match(log, /"approved"/); assert.doesNotMatch(log, new RegExp(f.termState.apikey));
    assert.ok(fs.readdirSync(path.join(f.root, 'nba', 'signatures')).length === 1);
  } finally { await f.close(); }
});

test('bank: declined payment prints the error receipt and is refused', async () => {
  const f = await fixture({ rows: [], terminal: true });
  try {
    f.termState.behaviour = () => ({ polls: 1, status: 'declined' });
    await assert.rejects(() => f.service.bankCharge({ key: 'pay-key-0002', amountMinor: 350 }), /Yetərsiz vəsait/);
    assert.ok(f.printed.some((p) => /təsdiqlənmədi[\s\S]*Əməliyyat təsdiq olunmayıb/.test(p.text)));
  } finally { await f.close(); }
});

test('bank timeouts: 180 s processing (cancel sent), 180 s lost connection, 2 s start', async () => {
  const f = await fixture({ rows: [], terminal: true });
  try {
    f.termState.behaviour = () => ({ hang: true });
    const t0 = Date.now();
    await assert.rejects(() => f.service.bankCharge({ key: 'pay-key-0003', amountMinor: 100 }), /vaxtı bitdi/);
    assert.ok(f.termState.calls.includes('/transaction/cancel'));
    const polls = f.termState.calls.filter((c) => c === '/transaction/status').length;
    assert.ok(polls >= 179 && polls <= 182, 'one status per second for 180 s, got ' + polls);

    f.termState.behaviour = () => ({ polls: 1, status: 'approved', dropPolls: 1000 });
    await assert.rejects(() => f.service.bankCharge({ key: 'pay-key-0004', amountMinor: 100 }), /əlaqə itdi/);

    f.termState.behaviour = () => ({ startHang: true });
    const s0 = Date.now();
    await assert.rejects(() => f.service.bankCharge({ key: 'pay-key-0005', amountMinor: 100 }), /2 saniyədə/);
    assert.ok(Date.now() - s0 < 4000); assert.ok(Date.now() - t0 < 30000);
  } finally { await f.close(); }
});

test('bank: restaurants may wait 10 or 15 minutes', async () => {
  const f = await fixture({ rows: [], terminal: true });
  try {
    await f.service.save({ bankTimeoutSec: 600 });
    f.termState.behaviour = () => ({ hang: true });
    await assert.rejects(() => f.service.bankCharge({ key: 'pay-key-0010', amountMinor: 100 }), /vaxtı bitdi/);
    assert.ok(f.termState.calls.filter((c) => c === '/transaction/status').length >= 599);
    await assert.rejects(() => f.service.save({ bankTimeoutSec: 60 }), /3, 10 və ya 15/);
  } finally { await f.close(); }
});

test('AutoVoid: bank approved, POS refused -> voided; the voided RRN cannot be recorded later', async () => {
  const f = await fixture({ rows: [], terminal: true });
  try {
    const a = await f.service.bankCharge({ key: 'pay-key-0006', amountMinor: 900 });
    const payload = { orderId: 'o1', amountMinor: 900, rrn: a.rrn };
    f.service.beforePosCall('payments.createCard', payload);
    await f.service.afterPosCall('payments.createCard', payload, { success: false, error: { code: 'E_VALIDATION', message: 'order closed' } });
    const entries = (await f.service.bankCommand('journal')).entries;
    assert.equal(entries.find((e) => e.id === 'pay-key-0006').status, 'voided');
    assert.equal(entries.find((e) => e.type === 'void') === undefined, true);
    assert.ok(f.termState.calls.filter((c) => c === '/transaction/start').length === 2);
    assert.throws(() => f.service.beforePosCall('payments.createCard', payload), /ləğv edilib/);
    // A POS timeout is ambiguous: kept for review, not voided.
    const b = await f.service.bankCharge({ key: 'pay-key-0007', amountMinor: 500 });
    await f.service.afterPosCall('payments.createCard', { rrn: b.rrn }, { success: false, error: { code: 'E_TIMEOUT' } });
    assert.equal((await f.service.bankCommand('journal')).entries.find((e) => e.id === 'pay-key-0007').status, 'approved');
    await f.service.afterPosCall('payments.createCard', { rrn: b.rrn }, { success: true, data: { payment: { id: 'pay-1' } } });
    assert.equal(f.service.bankEntryForPayment('pay-1').rrn, b.rrn);
  } finally { await f.close(); }
});

test('bank: void before settlement, refund after; settlement, prereport and copies print', async () => {
  const f = await fixture({ rows: [], terminal: true });
  try {
    const a = await f.service.bankCharge({ key: 'pay-key-0008', amountMinor: 1000 });
    const v = await f.service.bankReturn({ rrn: a.rrn, amountMinor: 1000, key: 'ret-key-0001' }); assert.equal(v.type, 'void');
    const b = await f.service.bankCharge({ key: 'pay-key-0009', amountMinor: 1000 });
    f.advance(1000); await f.service.bankCommand('settlement'); f.advance(1000);
    const r = await f.service.bankReturn({ rrn: b.rrn, amountMinor: 400, key: 'ret-key-0002' }); assert.equal(r.type, 'refund');
    for (const op of ['prereport', 'settlementCopy', 'transactionCopy']) await f.service.bankCommand(op);
    assert.ok(f.printed.some((p) => /gün sonu \(Settlement\)/.test(p.text)) && f.printed.some((p) => /ilkin hesabat/.test(p.text)));
    assert.ok(f.termState.calls.includes('/settlement/copy') && f.termState.calls.includes('/transaction/copy'));
  } finally { await f.close(); }
});

test('the card RRN and approval code from the bank reach the fiscal receipt', async () => {
  const rows = [];
  const f = await fixture({ rows, terminal: true });
  try {
    const a = await f.service.bankCharge({ key: 'pay-key-0011', amountMinor: 1750 });
    rows.push(sale('sale:card', { payment: { cashMinor: 0, cardMinor: 1750, rrn: a.rrn } }));
    await f.service.process();
    assert.deepEqual(f.token.docs[0].data.transactions, [{ rrn: a.rrn, approval_code: '414119', amount: 17.5, type: 'PURCHASE' }]);
    assert.equal(f.token.docs[0].data.cashlessSum, 17.5);
  } finally { await f.close(); }
});

test('forms: X report turnover and simplified tax follow section 9', () => {
  const lines = reportForm('x', { reportNumber: 3, createdAtUtc: '2025-05-26T13:54:49Z', currencies: [{ saleSum: 250, saleVatAmounts: [{ vatSum: 118, vatPercent: 18 }], moneyBackSum: 30, moneyBackVatAmounts: [] }] }, {});
  const text = lines.map((l) => l.text).join('\n');
  assert.match(text, /Dövriyyə: +220\.00/); assert.match(text, /Dövriyyə üzrə vergi: +18\.00/); assert.match(text, /Tarix: 26\.05\.2025/);
  const doc = documentForm({ docType: 'sale', request: { items: [], sum: 41, vatAmounts: [{ vatSum: 41, vatPercent: 8 }] }, result: {} }, {});
  assert.match(doc.map((l) => l.text).join('\n'), /YEKUN SADƏLƏŞDİRİLMİŞ VERGİ 8% +3\.28/);
});

test('electron wiring: IPC roles, SUNMI conflict, restaurant card payment charge + AutoVoid, cash untouched', async () => {
  const { registerNba } = require('../integrations/nba/electron.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'possistem-nba-ipc-'));
  const token = createTokenState(); token.shiftOpen = true; token.shiftOpenTime = new Date().toISOString();
  const tok = await startToken(token), termState = createTerminalState(); termState.behaviour = () => ({ polls: 0, status: 'approved' });
  const term = await startTerminal(termState);
  const handlers = {}, pushed = [], settings = {}, coreCalls = [];
  let user = { userId: 'u1', role: 'cashier', name: 'Əli' };
  const nba = registerNba({
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } }, app: { once() {} },
    safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() },
    assertTrusted: () => {}, actor: () => user, getDbPath: () => path.join(root, 'pos.db'), notify: (v) => pushed.push(v),
    invoke: async (method, payload) => { coreCalls.push(method); if (method === 'sunmi.pending') return { success: true, data: [] }; if (method === 'settings.set') { settings[payload.key] = payload.value; return { success: true }; } return { success: true, data: { printed: true } }; },
    setLocalCopy: async (suppress, cfg) => { settings.suppress = suppress; settings.activatedAt = cfg.activatedAt; },
  });
  const call = (input) => handlers['possistem:nba']({}, input);
  try {
    assert.match((await call({ action: 'save', data: {} })).error.message, /müdir/);
    user = { ...user, role: 'manager' };
    assert.ok((await call({ action: 'save', data: { endpoint: `127.0.0.1:${tok.port}`, factoryNumber: token.factory, pin: token.pin } })).ok);
    assert.ok((await call({ action: 'connect' })).ok);
    fs.mkdirSync(path.join(root, 'sunmi'), { recursive: true }); fs.writeFileSync(path.join(root, 'sunmi', 'config.json'), '{"enabled":true}');
    assert.match((await call({ action: 'save', data: { enabled: true } })).error.message, /SUNMI/);
    fs.rmSync(path.join(root, 'sunmi'), { recursive: true });
    assert.ok((await call({ action: 'save', data: { enabled: true, bankEnabled: true, bankEndpoint: `127.0.0.1:${term.port}`, bankApiKey: termState.apikey } })).ok);
    assert.equal(settings.suppress, true); assert.ok(settings.activatedAt > 0);
    assert.equal((await call({ action: 'get' })).data.config.hasPin, true);

    const cash = await nba.around('payments.createCash', { orderId: 'o1', amountMinor: 500 }, 'k-cash-0001', async (p) => ({ success: true, data: p }));
    assert.ok(cash.success); assert.equal(termState.calls.length, 0);

    let seen;
    const ok = await nba.around('payments.createCard', { orderId: 'o2', amountMinor: 1000, tipMinor: 200 }, 'idem-card-0001', async (p) => { seen = p; return { success: true, data: { payment: { id: 'pay-9' } } }; });
    assert.ok(ok.success); assert.match(seen.rrn, /^\d{12}$/); assert.equal(termState.tx.get('60').amount, '1200');
    assert.deepEqual(pushed.filter((v) => v.bank).map((v) => v.bank.state), ['waiting', 'done']);
    assert.equal(nba.service.bankEntryForPayment('pay-9').rrn, seen.rrn);

    const refused = await nba.around('payments.createMixed', { orderId: 'o3', tenders: [{ method: 'cash', amountMinor: 300 }, { method: 'card', amountMinor: 700 }] }, 'idem-card-0002', async () => ({ success: false, error: { code: 'E_VALIDATION', message: 'closed' } }));
    assert.equal(refused.success, false);
    const journal = (await call({ action: 'bank', operation: 'journal' })).data.entries;
    assert.equal(journal.find((e) => e.id === 'idem-card-0002').status, 'voided');
    assert.equal(termState.tx.get('61').amount, '700'); assert.equal(termState.tx.get('62').type, 'void');

    const back = await nba.around('payments.refund', { paymentId: 'pay-9', amountMinor: 1200 }, 'idem-ref-0001', async (p) => ({ success: true, data: p }));
    assert.ok(back.success); assert.equal(termState.tx.get('63').type, 'void');
    user = { ...user, role: 'cashier' };
    assert.match((await call({ action: 'bank', operation: 'settlement' })).error.message, /müdir/);
    assert.match((await call({ action: 'bankRefund', rrn: seen.rrn, amountMinor: 1 })).error.message, /müdir/);
    assert.ok((await call({ action: 'bank', operation: 'prereport' })).ok);
  } finally { await tok.close(); await term.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('NBA discovery only sends unauthenticated getInfo to the configured and local fiscal endpoints', async () => {
  const { discoverFiscal } = require('../integrations/nba/discovery.cjs');
  const calls = [];
  const known = { cashbox_factory_number: 'TOKEN-A', cashregister_factory_number: 'NKA-A', firmware_version: '1', object_name: 'Kassa A' };
  const found = await discoverFiscal('192.168.1.5:9989', {
    interfaces: { lan: [{ family: 'IPv4', address: '192.168.1.6', netmask: '255.255.255.248', internal: false }] },
    transport: async (url, body, timeout, headers) => {
      calls.push({ url, body: JSON.parse(body), headers });
      if (url === 'http://192.168.1.5:9989' || url === 'http://192.168.1.5:9898') return { status: 200, json: { code: 0, data: known } };
      return { status: 200, json: { code: 0, data: { cashbox_factory_number: 'unrelated' } } };
    },
  });
  assert.deepEqual(found.map(({ endpoint, id, factoryNumber }) => ({ endpoint, id, factoryNumber })), [{ endpoint: 'http://192.168.1.5:9989', id: 'TOKEN-A', factoryNumber: 'NKA-A' }]);
  assert.ok(calls.some((c) => c.url === 'http://192.168.1.1:9898'));
  assert.ok(calls.every((c) => c.body.operationId === 'getInfo' && !c.body.parameters && !c.headers));
  assert.ok(!calls.some((c) => c.url === 'http://192.168.1.7:9898' || c.url === 'http://192.168.1.8:9898'));
});

test('manager can pair discovered NBA services and reuse credentials for the same fiscal device at a new address', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'possistem-nba-pair-'));
  const token = createTokenState(), first = await startToken(token), moved = await startToken(token);
  const terminal = createTerminalState(), bank = await startTerminal(terminal);
  const firstUrl = `http://127.0.0.1:${first.port}`, movedUrl = `http://127.0.0.1:${moved.port}`, bankUrl = `http://127.0.0.1:${bank.port}`;
  let foundEndpoint = firstUrl;
  const { registerNba } = require('../integrations/nba/electron.cjs');
  const handlers = {}, applied = [];
  let role = 'cashier';
  const nba = registerNba({
    ipcMain: { handle: (channel, fn) => { handlers[channel] = fn; } }, app: { once() {} },
    safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() },
    assertTrusted() {}, actor: () => ({ role }), getDbPath: () => path.join(root, 'pos.db'),
    invoke: async () => ({ success: true, data: [] }), setLocalCopy: async (suppress) => applied.push(suppress),
    discoverFiscal: async () => [{ endpoint: foundEndpoint, id: '2B87FD85353CAC5BADBC854CF36E90D4', factoryNumber: token.factory }],
  });
  const call = (action, data) => handlers['possistem:nba']({}, { action, data });
  try {
    assert.equal((await call('discover')).error.code, 'NBA_FORBIDDEN');
    assert.equal((await call('pair')).error.code, 'NBA_FORBIDDEN');
    role = 'manager';
    assert.equal((await call('discover')).data.devices[0].endpoint, firstUrl);
    assert.equal(token.calls.length, 0);
    assert.equal((await call('pair', { endpoint: movedUrl, pin: token.pin })).ok, false);
    assert.equal((await call('pair', { endpoint: firstUrl, pin: 'bad' })).error.code, 'NBA_404');
    assert.equal(nba.enabled(), false);
    const paired = await call('pair', { endpoint: firstUrl, pin: token.pin, bankEndpoint: bankUrl, bankApiKey: terminal.apikey });
    assert.equal(paired.ok, true, paired.error?.message);
    assert.equal(nba.enabled(), true);
    assert.equal(nba.bankEnabled(), true);
    assert.equal(paired.data.bank, 'verified');
    assert.equal(paired.data.config.bankEndpoint, bankUrl);
    assert.equal(paired.data.config.factoryNumber, token.factory);
    assert.equal(paired.data.config.hasPin, true);
    assert.equal(paired.data.config.hasBankKey, true);
    assert.ok(!JSON.stringify(paired).includes(terminal.apikey));
    assert.ok(!token.calls.includes('openShift'));
    assert.deepEqual(terminal.calls, ['/terminal/info']);
    const activatedAt = paired.data.config.activatedAt;
    foundEndpoint = movedUrl;
    const found = await call('discover');
    assert.equal(found.data.devices[0].endpoint, movedUrl);
    const relocated = await call('pair', { endpoint: movedUrl });
    assert.equal(relocated.ok, true, relocated.error?.message);
    assert.equal(relocated.data.config.endpoint, movedUrl);
    assert.equal(relocated.data.config.bankEndpoint, bankUrl);
    assert.equal(relocated.data.config.activatedAt, activatedAt);
    assert.deepEqual(applied, [true, true]);
  } finally {
    await Promise.all([first.close(), moved.close(), bank.close()]);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pairing can find the bank service on the fiscal host and refuses a different bank terminal later', async () => {
  const { BankTerminal } = require('../integrations/nba/bank.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'possistem-nba-same-host-'));
  const token = createTokenState(), fiscal = await startToken(token);
  const state = createTerminalState(), bank = await startTerminal(state);
  const fiscalUrl = `http://127.0.0.1:${fiscal.port}`, attempted = [];
  let changedTerminal = false;
  const service = createNbaService({
    getRoot: () => root, secretBox: { available: () => true, encrypt: (s) => Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s, 'base64').toString() },
    source: { pending: async () => [], finish: async () => {} },
    discoverFiscal: async () => [{ endpoint: fiscalUrl, id: '2B87FD85353CAC5BADBC854CF36E90D4', factoryNumber: token.factory }],
    bankFactory: (config) => {
      attempted.push(config.bankEndpoint);
      if (config.bankEndpoint.endsWith(':8885')) return { info: async () => ({ status: 'error' }) };
      if (changedTerminal) return { info: async () => ({ serialNumber: 'different-device', terminalId: 'unexpected' }) };
      return new BankTerminal({ ...config, bankEndpoint: `127.0.0.1:${bank.port}` });
    },
  });
  try {
    await service.discover();
    const fiscalOnly = await service.pair({ endpoint: fiscalUrl, pin: token.pin });
    assert.equal(fiscalOnly.bank, 'key-required');
    assert.deepEqual(attempted, []);
    const connected = await service.pair({ endpoint: fiscalUrl, bankApiKey: state.apikey });
    assert.equal(connected.bank, 'verified');
    assert.equal(connected.config.bankEndpoint, 'http://127.0.0.1:9999');
    assert.deepEqual(attempted, ['http://127.0.0.1:8885', 'http://127.0.0.1:9999']);
    assert.deepEqual(state.calls, ['/terminal/info']);
    changedTerminal = true;
    const before = service.get();
    await assert.rejects(service.pair({ endpoint: fiscalUrl }), { code: 'NBA_BANK_PAIR' });
    assert.deepEqual(service.get(), before);
  } finally {
    await Promise.all([fiscal.close(), bank.close()]);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a 7 AZN cash sale receiving 10 AZN shows 3 AZN returned', () => {
  const row = sale('sale:cash-change', {
    totalMinor: 700, serviceMinor: 0,
    items: [{ lineId: 'bread', name: 'Çörək', quantityMilli: 1000, lineTotalMinor: 700 }],
    payment: { cashMinor: 700, cashChangeMinor: 300 },
  });
  const { data } = buildDocument(row, { vatPercent: 18 });
  assert.deepEqual([data.sum, data.cashSum, data.incomingSum, data.changeSum], [7, 7, 10, 3]);
  const lineText = documentForm({ docType: 'sale', request: data, result: {} }, {}).map((line) => line.text).join('\n');
  assert.match(lineText, /Ödənilib nəğd AZN +10\.00/);
  assert.match(lineText, /Qalıq qaytarılıb nəğd AZN +3\.00/);
});

test('fiscal date inputs use Baku time regardless of the OS time zone', () => {
  const { fiscalDateInput } = require('../integrations/nba/fiscal.cjs');
  const previous = process.env.TZ;
  process.env.TZ = 'Europe/Istanbul';
  try {
    assert.equal(fiscalDateInput('2026-02-01T08:00'), Date.parse('2026-02-01T04:00:00Z'));
    assert.equal(fiscalDateInput('2026-12-12T12:00'), Date.parse('2026-12-12T08:00:00Z'));
    assert.equal(fiscalDateInput('2025-06-18T10:00:00Z'), Date.parse('2025-06-18T10:00:00Z'));
    assert.ok(Number.isNaN(fiscalDateInput('2026-02-30T08:00')));
  } finally {
    if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
  }
});
