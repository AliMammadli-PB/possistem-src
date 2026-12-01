// Waiter-phone test host: the real native core (Wine) + waiter/phones.cjs on the LAN port,
// seeded with a demo floor and menu. Used by the QA run, the Android emulator and the
// browser preview (it also serves ../waiter-android www/ with a fake Android bridge).
//   node waiter/phone-host.mjs [--www <dir>] [--port 43180] [--ui 5199]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { spawn } from 'node:child_process'; import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), phones = require('./phones.cjs');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('--port', 43180)), UI = Number(arg('--ui', 5199)), WWW = arg('--www', '');
const laboratory = process.argv.includes('--lab');
const bind = laboratory ? '127.0.0.1' : '0.0.0.0';
const dir = fs.mkdtempSync(os.tmpdir() + '/possistem-phone-host-'); fs.mkdirSync(dir + '/logs');
const z = p => 'Z:' + p.replaceAll('/', '\\');
const child = spawn(root + '/native/build/restaurant-pos-core', ['--db', z(dir + '/test.db'), '--log-dir', z(dir + '/logs'), '--protocol', '1'], { stdio: ['pipe', 'pipe', 'ignore'] });
let buffer = '', resolveReady; const ready = new Promise(r => { resolveReady = r; }), waiting = new Map(), listeners = [];
child.stdout.on('data', d => { buffer += d; let i; while ((i = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, i); buffer = buffer.slice(i + 1); try { const r = JSON.parse(line); if (r.event === 'core.ready') resolveReady(); if (r.event) for (const f of listeners) f(r); const w = waiting.get(r.requestId); if (w) { waiting.delete(r.requestId); w(r); } } catch {} } });
export function invoke(method, payload = {}, o = {}) {
  return new Promise(resolve => { const requestId = randomUUID(); waiting.set(requestId, resolve);
    const env = { requestId, method, protocolVersion: 1, timestamp: Date.now(), payload: { ...payload, ...(o.idempotencyKey ? { idempotencyKey: o.idempotencyKey } : {}) } };
    if (o.actor) env.actor = o.actor; if (o.terminal) env.terminal = o.terminal; // as the real main process: a call's own terminal picks its kassa
    child.stdin.write(JSON.stringify(env) + '\n'); });
}
const good = async (m, p) => { const r = await invoke(m, p, { idempotencyKey: randomUUID(), actor: { userId: 'usr-admin' } }); if (!r.success) throw Error(m + ': ' + JSON.stringify(r.error)); return r.data; };
await ready;

// --- demo restaurant ---------------------------------------------------------
const zal = (await good('tables.upsertArea', { nameAz: 'Zal' })).id, terras = (await good('tables.upsertArea', { nameAz: 'Terras' })).id;
const tables = [];
for (let n = 1; n <= 12; n++) tables.push((await good('tables.upsertTable', { areaId: zal, label: 'Masa ' + n, seats: n % 3 ? 4 : 6 })).id);
for (let n = 1; n <= 6; n++) tables.push((await good('tables.upsertTable', { areaId: terras, label: 'T-' + n, seats: 2 })).id);
const cat = async n => (await good('catalog.upsertCategory', { nameAz: n })).id;
const menu = {
  'Şorbalar': [['Mərci şorbası', 450], ['Dovğa', 400], ['Kələm dolması', 900]],
  'Kabablar': [['Lülə kabab', 1200], ['Tikə kabab', 1400], ['Toyuq kababı', 1000], ['Antrikot', 2200]],
  'Salatlar': [['Çoban salatı', 600], ['Sezar salatı', 950], ['Paytaxt salatı', 800]],
  'Pizzalar': [['Marqarita', 1100], ['Pepperoni', 1400], ['Dörd pendir', 1500]],
  'İçkilər': [['Çay dəsti', 500], ['Ayran', 250], ['Limonad', 350], ['Kola 0.5', 300], ['Su', 150]],
  'Desertlər': [['Paxlava', 300], ['Şəkərbura', 250], ['Çizkeyk', 700]],
};
const products = {};
for (const [c, items] of Object.entries(menu)) { const id = await cat(c); for (const [n, p] of items) products[n] = (await good('catalog.upsertProduct', { categoryId: id, nameAz: n, priceMinor: p, active: true })).id; }
const g = (await good('catalog.upsertModifierGroup', { nameAz: 'Bişmə dərəcəsi', minSelect: 1, maxSelect: 1, required: 1 })).id;
for (const [n, d] of [['Az bişmiş', 0], ['Orta', 0], ['Yaxşı bişmiş', 0]]) await good('catalog.upsertModifier', { groupId: g, nameAz: n, priceDeltaMinor: d });
const extra = (await good('catalog.upsertModifierGroup', { nameAz: 'Əlavələr', minSelect: 0, maxSelect: 3, multiSelect: 1 })).id;
for (const [n, d] of [['Əlavə pendir', 150], ['Göbələk', 120], ['Acı sous', 50]]) await good('catalog.upsertModifier', { groupId: extra, nameAz: n, priceDeltaMinor: d });
await good('catalog.setProductModifierGroups', { productId: products['Antrikot'], groupIds: [g] });
for (const p of ['Marqarita', 'Pepperoni', 'Dörd pendir']) await good('catalog.setProductModifierGroups', { productId: products[p], groupIds: [extra] });
await good('catalog.setPortions', { productId: products['Lülə kabab'], halfPriceMinor: 700 }).catch(() => {});
const terminal = (await good('cashAccounts.list')).currentTerminalId;
await good('cashAccounts.save', { name: 'Kassa', kind: 'till', terminalId: terminal }); await good('businessDay.open', { openingFloatMinor: 0 });
const waiter = async (name, pin) => (await good('users.create', { fullName: name, pin, role: 'waiter', code: 'W' + pin })).id;
const staff = { 'Elvin Məmmədov': '1111', 'Aysel Quliyeva': '2222', 'Rəşad Əliyev': '3333' };
const ids = {}; for (const [n, p] of Object.entries(staff)) ids[n] = await waiter(n, p).catch(e => { console.error('waiter seed', e.message); return null; });
// One app for every role: a cashier (takes payment) and the owner (everything) sign in on phones too.
ids['Nigar Həsənova'] = (await good('users.create', { fullName: 'Nigar Həsənova', pin: '4444', role: 'cashier', code: 'C4444' })).id;
if (laboratory) {
  for (const target of ['receipt', 'kitchen']) await good('print.setPrinter', { target, printerName: 'virtual' });
  const { roles } = await good('roles.list', {});
  const role = roles.find(r => r.id === 'role-cashier');
  await good('roles.save', { ...role, permissions: [...new Set([...role.permissions, 'payment.refund', 'receipt.print'])] });
}
ids['Sahibkar'] = 'usr-admin';
ids['Murad Aşpaz'] = (await good('users.create', { fullName: 'Murad Aşpaz', pin: '5555', role: 'kitchen', code: 'K5555' })).id;
ids['Leyla Menecer'] = (await good('users.create', { fullName: 'Leyla Menecer', pin: '6666', role: 'manager', code: 'M6666' })).id;
// Two busy tables so the floor is not empty.
for (const [t, p] of [[2, 'Tikə kabab'], [5, 'Çay dəsti']]) { const o = await good('orders.create', { tableId: tables[t - 1], guestCount: 2 }).catch(() => null); if (o) await good('orders.addItem', { orderId: o.id || o.orderId, productId: products[p], quantity: 2 }).catch(e => console.error(e.message)); }

// --- phones on the LAN port ---------------------------------------------------
// Köməkçi: the till side is real (preload-built window.pos, the chat's own tools, the core's permission checks);
// possistem.az is a stand-in that reads "satış" as today's sales, "x hesabat" as a planned X report, "təsdiq" as its confirmation.
const { createPhoneAssistant } = require('./phone-assistant.cjs'), chatTools = await import('../support/online.mjs');
const fakeServer = () => { let n = 0, pending = null; return async p => {
  const ok = data => ({ success: true, data });
  if (p.action === 'create') return ok({ sessionId: 's-' + randomUUID(), secret: 'x' });
  if (p.action === 'result') return ok({ reply: p.outcome.error ? { body: 'Alınmadı: ' + p.outcome.error } : { body: pending === 'sales' ? 'Bu gün satış: ' + (p.outcome.value.report.sales.netMinor / 100).toFixed(2) + ' ₼, ' + p.outcome.value.report.orders.count + ' sifariş.' : 'X hesabatı №' + p.outcome.value.sequenceNo + ' kassada çıxdı.' } });
  const t = String(p.text || '').toLowerCase();
  if (/sat[ıi]ş/.test(t)) { pending = 'sales'; return ok({ task: { protocol: 1, id: 't' + ++n, name: 'sales', args: ['today'] } }); }
  if (/x hesabat/.test(t)) return ok({ reply: { body: 'X hesabatı çıxarılsın? Kassada çap olunacaq.', cards: [{ title: 'Təsdiq et', value: 'təsdiq', tone: 'primary' }, { title: 'İdarə panelini aç', value: 'nav:/management' }] }, approval: { name: 'reportX', args: ['x-key-1'] } });
  if (/t[əe]sdiq/.test(t)) { pending = 'x'; return ok({ task: { protocol: 1, id: 't' + ++n, name: 'reportX', args: ['x-key-1'] } }); }
  return ok({ reply: { body: 'Bunu başa düşmədim.' } });
}; };
const assistant = createPhoneAssistant({ preloadFile: root + '/out/preload/index.js', tools: () => chatTools, invoke: (m, p, o) => invoke(m, p, o), transportFor: fakeServer });
const lan = phones({ file: dir + '/waiter-phones.json', invoke: (m, p, o) => invoke(m, p, o), log: console.error, assistant });
listeners.push(r => lan.onCore(r));
const addresses = Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address + ':' + PORT);
const waiterList = Object.entries(ids).map(([fullName, id]) => ({ id, fullName }));
// A stand-in for the till's possistem.az identity: pairing then carries it, and the relay below plays the server.
const CLOUD = { customerId: '11111111-1111-4111-8111-111111111111', deviceId: '22222222-2222-4222-8222-222222222222' };
lan.config('enable', { name: 'Dadlı Restoran', waiters: waiterList, cloud: CLOUD });
// The owner's page: Elvin serves Masa 1–10, Aysel the terrace and Masa 11–12; Rəşad has no tables.
lan.config('staff', { waiters: waiterList, staff: { userId: ids['Elvin Məmmədov'], pin: '482613', tables: tables.slice(0, 10) } });
lan.config('staff', { waiters: waiterList, staff: { userId: ids['Aysel Quliyeva'], pin: '593728', tables: tables.slice(10) } });
lan.config('staff', { waiters: waiterList, staff: { userId: ids['Rəşad Əliyev'], pin: '731905', tables: [] } });
lan.config('staff', { waiters: waiterList, staff: { userId: ids['Nigar Həsənova'], pin: '604817', tables: [], pay: true } });
lan.config('staff', { waiters: waiterList, staff: { userId: 'usr-admin', pin: '815293', tables: [] } });
lan.config('staff', { waiters: waiterList, staff: { userId: ids['Murad Aşpaz'], pin: '370248', tables: [] } });
lan.config('staff', { waiters: waiterList, staff: { userId: ids['Leyla Menecer'], pin: '926184', tables: [] } });
const cfg = lan.config('get', { addresses: laboratory ? ['10.0.2.2:' + PORT] : ['10.0.2.2:' + PORT, ...addresses] });
fs.writeFileSync(dir + '/pairing.json', cfg.pairing);
fs.writeFileSync(dir + '/paircode.txt', cfg.pairCode);
// --lan-off: no LAN port, so a phone has to go through the relay (as off the restaurant Wi-Fi).
if (!process.argv.includes('--lan-off')) http.createServer((req, res) => { let body = ''; req.on('data', c => { body += c; }); req.on('end', () => { if (!lan.serve(req, res, body)) { res.writeHead(401); res.end('{"error":"unauthorized"}'); } }); }).listen(PORT, bind);
// What possistem.az does for /pos/api/waiter-phone/relay: check the till's ids, wait for its command poll, hand back its answer.
const RELAY = PORT + 1;
http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.url !== '/pos/api/waiter-phone/relay' || req.method !== 'POST') return send(404, { error: 'not found' });
  let b; try { b = JSON.parse(body); } catch { return send(400, { error: 'Sorğu düzgün deyil' }); }
  if (b.customerId !== CLOUD.customerId || b.deviceId !== CLOUD.deviceId) return send(404, { error: 'Kassa tapılmadı' });
  await new Promise(r => setTimeout(r, 400));
  send(200, await lan.relay({ ...b, cloudExpiresAt: Date.now() + 20000 }));
}).listen(RELAY, bind);

// --- browser preview: www/ + a stand-in for the Android bridge ------------------
if (WWW) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/__bridge') { // the page's fetch stand-in signs like the APK does
      let body = ''; for await (const c of req) body += c; const q = JSON.parse(body); const b = q.path === '/rpc' ? JSON.stringify(q.body) : ''; const ts = String(Date.now());
      if (laboratory && /^\/events\?since=-?\d+$/.test(q.path)) {
        // Short reads keep the browser's connection pool free when several demo phones are open.
        const answer = await lan.relay({ method: 'GET', path: q.path, ts, sig: lan.sign(ts, ''), session: q.session || '' });
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(inflateRawSync(Buffer.from(answer.z, 'base64')));
      }
      const r = await fetch('http://127.0.0.1:' + PORT + q.path, { method: q.path === '/rpc' ? 'POST' : 'GET', body: b || undefined, headers: { 'x-ps-ts': ts, 'x-ps-sig': lan.sign(ts, b), 'x-ps-session': q.session || '' } }).then(r => r.text());
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(r);
    }
    if (url.pathname === '/__paircode') { // what Lan.findTill does on the phone, against this host only
      let body = ''; for await (const c of req) body += c;
      const r = await fetch('http://127.0.0.1:' + PORT + '/pair', { method: 'POST', body }).then(async r => ({ status: r.status, j: await r.json() })).catch(() => ({ status: 0, j: {} }));
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(r.status === 200 ? { ok: true, pairing: r.j.pairing } : { ok: false, error: r.status === 403 ? 'Kod səhvdir və ya vaxtı keçib.' : r.status === 429 ? 'Çox səhv kod yazıldı. 5 dəqiqə sonra yenidən yoxlayın.' : 'Bu Wi-Fi-da kassa tapılmadı.' }));
    }
    if (url.pathname === '/__pairing') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(cfg.pairing); }
    if (url.pathname === '/__test') { // kitchen/QR stand-ins for screenshots and QA
      try {
      const kind = url.searchParams.get('kind'), table = tables[Number(url.searchParams.get('table') || 1) - 1];
      if (kind === 'call' || kind === 'qr') lan.inbox(kind === 'call' ? { calls: [{ id: randomUUID(), tableId: table, tableLabel: 'Masa ' + url.searchParams.get('table'), kind: url.searchParams.get('bill') ? 'bill' : 'waiter', createdAt: new Date().toISOString() }] } : { orders: [{ id: randomUUID(), status: 'pending', tableId: table, tableLabel: 'Masa ' + url.searchParams.get('table'), lines: [{ qty: 2 }, { qty: 1 }], subtotalMinor: 3150, createdAt: new Date().toISOString() }] });
      if (kind === 'bill' || kind === 'paid') lan.payment(kind === 'bill' ? 'open' : 'paid', { tableId: table, tableLabel: 'Masa ' + url.searchParams.get('table'), amountMinor: 4070, id: randomUUID() });
      if (kind === 'grant') { const role = (await good('roles.list', {})).roles.find(r => r.id === 'role-waiter'); await good('roles.save', { id: role.id, name: role.name, description: role.description || '', rank: role.rank, permissions: [...new Set([...role.permissions, 'order.void', 'receipt.print', 'order.transfer'])] }); }
      if (kind === 'ready') { const jobs = (await good('kds.list', {})).jobs || (await good('kds.list', {})).tickets || []; for (const j of jobs.filter(j => j.status !== 'ready' && j.status !== 'completed')) { if (j.status === 'new') await good('kds.setStatus', { jobId: j.id, status: 'preparing' }).catch(() => {}); await good('kds.setStatus', { jobId: j.id, status: 'ready' }).catch(e => console.error(e.message)); } }
      if (laboratory && kind === 'price') {
        const { products: catalog } = await good('catalog.products', {});
        const product = catalog.find(row => row.id === products['Limonad']);
        await good('catalog.upsertProduct', {
          id: product.id, categoryId: product.categoryId, nameAz: product.nameAz,
          priceMinor: product.priceMinor + 75, active: true,
        });
      }
      if (laboratory && kind === 'alerts') {
        const { DatabaseSync } = await import('node:sqlite');
        const fixtureId = 'lab-workflow-fixture';
        const db = new DatabaseSync(dir + '/test.db');
        try {
          db.exec('PRAGMA busy_timeout=1000');
          if (!db.prepare('SELECT id FROM shifts WHERE id=?').get(fixtureId)) {
            const { orderId, id } = await good('orders.create', { tableId: tables[8] });
            const order = orderId || id;
            await good('orders.addItem', { orderId: order, productId: products['Mərci şorbası'], quantity: 1 });
            await good('orders.submit', { orderId: order });
            const now = Date.now();
            db.exec('BEGIN IMMEDIATE');
            db.prepare('UPDATE kitchen_jobs SET created_at=? WHERE order_id=?').run(now - 40 * 60_000, order);
            db.prepare("INSERT INTO ingredients (id,sku,name,unit,min_qty_milli,created_at,updated_at) VALUES (?,?,'Limon','kg',2000,?,?)").run(fixtureId, 'LAB-LIMON', now, now);
            db.prepare("INSERT INTO print_jobs (id, order_id, kind, target_printer, status, last_error, payload, created_at, updated_at) VALUES (?,?,'customer_bill','Qəbz printeri','failed','Printer cavab vermədi','{}',?,?)").run(fixtureId, order, now, now);
            db.prepare("INSERT INTO shifts (id,user_id,terminal_id,status,opening_float_minor,closing_cash_minor,expected_cash_minor,variance_minor,opened_at,closed_at) VALUES (?,'usr-admin',?,'closed',0,8400,9250,-850,?,?)").run(fixtureId, terminal, now - 3_600_000, now);
            db.exec('COMMIT');
          }
        } finally { db.close(); }
      }
      res.writeHead(200); return res.end('ok');
      } catch (error) { console.error(error.message); res.writeHead(500); return res.end('Fixture alınmadı'); }
    }
    const file = path.join(WWW, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(WWW) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  }).listen(UI, '127.0.0.1');
}
console.log(JSON.stringify({ ready: true, lan: PORT, ui: WWW ? UI : null, db: dir + '/test.db', pairing: dir + '/pairing.json', pins: { elvin: '482613', aysel: '593728', resad: '731905', nigarCashier: '604817', owner: '815293', kitchen: '370248', manager: '926184' }, relay: RELAY, waiterIds: ids }));
export { lan, good, tables, products, CLOUD, RELAY };
