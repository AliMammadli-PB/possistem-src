// QA for waiter/phones.cjs against the real native core (Wine): node waiter/phones.qa.mjs
import assert from 'node:assert/strict'; import crypto, { randomUUID } from 'node:crypto'; import zlib from 'node:zlib';
process.argv.push('--port', '43191');
const host = await import('./phone-host.mjs');
const { lan, tables, CLOUD } = host;
const key = JSON.parse(lan.config('get', { addresses: ['x'] }).pairing).k;
const call = async (path, body, session = '', k = key) => {
  const b = path === '/rpc' ? JSON.stringify(body) : '', ts = String(Date.now());
  const sig = crypto.createHmac('sha256', k).update(ts + '.' + b).digest('hex');
  const r = await fetch('http://127.0.0.1:43191' + path, { method: b ? 'POST' : 'GET', body: b || undefined, headers: { 'x-ps-ts': ts, 'x-ps-sig': sig, 'x-ps-session': session } });
  return r.status === 200 ? r.json() : { status: r.status };
};
const rpc = (method, payload, s, extra = {}) => call('/rpc', { method, payload, ...extra }, s);
const notes = async (s, since = 0) => (await call('/events?since=' + since, null, s)).events.filter(e => e.event === 'waiter.notify').map(e => e.payload);
try {
  assert.equal((await call('/rpc', { method: 'auth.phonePin', payload: { pin: '482613', device: 'qa-1' } }, '', 'f'.repeat(64))).status, 401, 'wrong phone key');
  assert.equal((await rpc('auth.listUsers', {})).error.code, 'E_UNAUTHORIZED', 'staff list is not public to phones');
  assert.equal((await rpc('auth.phoneLogin', { login: 'elvin', password: 'elvin123' })).error.code, 'E_UPDATE', 'the 1.0.0 login form is told to update');
  assert.equal((await rpc('auth.phonePin', { pin: '000001', device: 'qa-1' })).error.code, 'E_AUTH');
  assert.equal((await rpc('tables.list', {})).error.code, 'E_UNAUTHORIZED', 'no session, no floor');
  assert.equal((await rpc('phone.ping', {})).data.restaurant, 'Dadlı Restoran', 'ping answers before sign-in');
  const login = (await rpc('auth.phonePin', { pin: '482613', device: 'qa-1', model: 'Samsung SM-A155F' })).data, s = login.token;
  assert.equal(login.user.role, 'waiter', 'the role comes with the PIN');
  assert.ok(s && login.user.fullName.startsWith('Elvin')); assert.equal(login.tables.length, 10, 'Masa 1–10 come with the PIN');
  assert.deepEqual(login.cloud, CLOUD, 'the phone learns the till ids for the internet relay');
  for (let i = 0; i < 5; i++) await rpc('auth.phonePin', { pin: '10000' + i, device: 'qa-lost' });
  assert.equal((await rpc('auth.phonePin', { pin: '731905', device: 'qa-lost' })).error.code, 'E_PIN_LOCKED', 'five misses lock that phone');
  assert.equal((await rpc('auth.phonePin', { pin: '731905', device: 'qa-2' })).success, true, 'another phone still signs in');
  // PINs the owner may not hand out.
  const elvinId0 = login.user.id, wl = [...Object.keys(lan.config('get', {}).staff).map(id => ({ id }))];
  assert.throws(() => lan.config('staff', { waiters: wl, staff: { userId: elvinId0, pin: '123456', tables: [] } }), /asandır/);
  assert.throws(() => lan.config('staff', { waiters: wl, staff: { userId: elvinId0, pin: '593728', tables: [] } }), /başqa işçidədir/);
  assert.throws(() => lan.config('staff', { waiters: wl, staff: { userId: elvinId0, pin: '4826', tables: [] } }), /6 rəqəm/);
  // Internet relay: the same signed call carried by possistem.az; a call the server forged has no phone signature.
  const relayed = async (method, path, body, session = s, k = key) => { const ts = String(Date.now()); const r = await lan.relay({ method, path, body, ts, sig: crypto.createHmac('sha256', k).update(ts + '.' + body).digest('hex'), session, ...CLOUD }); return { status: r.status, json: JSON.parse(zlib.inflateRawSync(Buffer.from(r.z, 'base64')).toString('utf8')) }; };
  const viaCloud = await relayed('POST', '/rpc', JSON.stringify({ method: 'tables.list', payload: {} }));
  assert.equal(viaCloud.status, 200); assert.equal(viaCloud.json.data.tables.length, 18, 'floor through the relay');
  assert.equal((await relayed('POST', '/rpc', JSON.stringify({ method: 'tables.list', payload: {} }), s, 'e'.repeat(64))).status, 401, 'relay without the phone key');
  const t0 = Date.now(), ev = await relayed('GET', '/events?since=' + 1e9, ''); assert.equal(ev.status, 200); assert.ok(Date.now() - t0 < 2000, 'relay events answer at once');
  for (const m of ['reports.daily', 'users.list', 'payments.add', 'payments.createCash', 'backup.create', 'businessDay.close', 'auth.login'])
    assert.equal((await rpc(m, {}, s)).error.code, 'E_FORBIDDEN', m + ' must stay closed to phones');
  assert.equal((await rpc('tables.list', {}, s)).data.tables.length, 18);
  const menu = (await rpc('catalog.products', {}, s)).data.products, steak = menu.find(p => p.nameAz === 'Antrikot');
  const mod = (await rpc('catalog.modifierGroups', { productId: steak.id }, s)).data.groups[0].modifiers[1];
  const req = randomUUID(), table = tables[0];
  const groups = (await rpc('catalog.modifierGroups', { includeProductLinks: true }, s)).data;
  assert.equal(groups.productLinks, true, 'the offline catalog includes product links');
  assert.ok(groups.productGroups[steak.id].some(id => groups.groups.find(g => g.id === id)?.modifiers.some(m => m.id === mod.id)));
  const payload = { externalId: req, tableId: table, expectedOrderId: '', note: '', lines: [{ productId: steak.id, qty: 1, modifiers: [mod.id], note: 'Sousu ayrı', unitPriceMinor: steak.priceMinor, modifierPriceMinor: 0 }] };
  const placed = await rpc('waiter.accept', payload, s, { idempotencyKey: 'waiter:' + req });
  assert.equal(placed.success, true, JSON.stringify(placed.error));
  assert.equal((await rpc('waiter.accept', payload, s, { idempotencyKey: 'waiter:' + req })).data.idempotentReplay, true, 'recheck the original request after the table becomes occupied');
  const rejected = await rpc('waiter.accept', { ...payload, externalId: randomUUID() }, s);
  assert.equal(rejected.error?.code, 'E_CONFLICT', 'a queued order cannot reach another guest’s bill');
  assert.equal((await host.good('kds.list', {})).jobs.length, 0, 'an accepted phone order waits at the till');
  const submission = { orderId: placed.data.orderId, itemIds: placed.data.itemIds };
  assert.equal((await rpc('orders.submit', submission, s)).error.code, 'E_UPDATE', 'old phone submission cannot bypass the grant');
  assert.equal((await rpc('orders.submitFromPhone', submission, s)).error.code, 'E_FORBIDDEN');
  const waiterRole = (await host.good('roles.list', {})).roles.find(r => r.id === 'role-waiter');
  await host.good('roles.save', { ...waiterRole, permissions: [...waiterRole.permissions, 'order.kitchen.send'] });
  assert.equal((await rpc('orders.submitFromPhone', submission, s, { idempotencyKey: 'submit:' + req })).success, true);
  const aysel = (await rpc('auth.phonePin', { pin: '593728', device: 'qa-3' })).data.token;
  let seq = (await call('/events?since=-1', null, s)).seq;
  const jobs = (await host.good('kds.list', {})).jobs;
  for (const j of jobs) { await host.good('kds.setStatus', { jobId: j.id, status: 'preparing' }); await host.good('kds.setStatus', { jobId: j.id, status: 'ready' }); }
  let note = null; for (let i = 0; i < 20 && !note; i++) { const ev = await call('/events?since=' + seq, null, s); seq = ev.seq; note = ev.events.find(e => e.event === 'waiter.notify'); }
  assert.ok(note, 'ready notification'); assert.equal(note.payload.kind, 'ready'); assert.match(note.payload.body, /Antrikot/); assert.deepEqual(note.payload.to, [login.user.id]);
  // Masa 1 is Elvin's: its guest call and payment ring Elvin, not Aysel; Masa 12 (Aysel's) rings Aysel only.
  lan.inbox({ calls: [{ id: randomUUID(), tableId: tables[0], tableLabel: 'Masa 1', kind: 'bill', createdAt: new Date().toISOString() }, { id: randomUUID(), tableId: tables[11], tableLabel: 'Masa 12', kind: 'waiter', createdAt: new Date().toISOString() }],
    orders: [{ id: randomUUID(), status: 'pending', tableId: tables[11], tableLabel: 'Masa 12', lines: [{ qty: 2 }], subtotalMinor: 1200, createdAt: new Date().toISOString() }, { id: randomUUID(), status: 'pending', tableLabel: 'Köhnə', lines: [], subtotalMinor: 0, createdAt: new Date(Date.now() - 3600e3).toISOString() }] });
  lan.payment('open', { tableId: tables[0], tableLabel: 'Masa 1', amountMinor: 2200, id: 'p1' });
  lan.payment('paid', { tableLabel: 'Masa 1', amountMinor: 2200, id: 'p1' });
  const forElvin = (await notes(s)).map(n => n.kind + ':' + n.title).sort(), forAysel = (await notes(aysel)).map(n => n.kind + ':' + n.title).sort();
  assert.deepEqual(forElvin, ['bill:Masa 1 — hesab istəyir', 'bill:Masa 1 — ödəniş istəyir', 'paid:Masa 1 — ödənildi', 'ready:Masa 1 — yemək hazırdır']);
  assert.deepEqual(forAysel, ['call:Masa 12 — ofisiant çağırır', 'qr:Masa 12 — yeni QR sifariş']);
  // Re-assigning Masa 1 to Aysel takes it from Elvin.
  const ayselId = (await rpc('phone.me', {}, aysel)).data.user.id, elvinId = login.user.id;
  const waiters = [{ id: elvinId }, { id: ayselId }, ...Object.keys(lan.config('get', {}).staff).map(id => ({ id }))];
  lan.config('staff', { waiters, staff: { userId: ayselId, tables: [...tables.slice(10), tables[0]] } });
  assert.equal((await rpc('phone.me', {}, s)).data.tables.length, 9);
  // Permissions: the waiter role cannot void yet; the owner grants order.void and the phone sees it on its next phone.me.
  const me0 = (await rpc('phone.me', {}, s)).data; assert.ok(me0.permissions.includes('order.create')); assert.ok(!me0.permissions.includes('order.void'));
  const item = (await rpc('orders.get', { orderId: placed.data.orderId }, s)).data.items[0];
  assert.equal((await rpc('orders.voidItem', { orderId: placed.data.orderId, itemId: item.id, quantity: 1, reason: 'Səhv sifariş' }, s, { idempotencyKey: randomUUID() })).success, false, 'no void without order.void');
  const role = (await host.good('roles.list', {})).roles.find(r => r.id === 'role-waiter');
  await host.good('roles.save', { id: role.id, name: role.name, description: role.description || '', rank: role.rank, permissions: [...role.permissions, 'order.void', 'receipt.print'] });
  const me1 = (await rpc('phone.me', {}, s)).data; assert.ok(me1.permissions.includes('order.void'), 'granted permission reaches the phone');
  const bill = await rpc('print.enqueue', { kind: 'customer_bill', orderId: placed.data.orderId }, s, { idempotencyKey: randomUUID() });
  assert.equal(bill.success, true, 'bill to the till printer: ' + JSON.stringify(bill.error));
  assert.equal((await rpc('print.enqueue', { kind: 'z_report' }, s)).error.code, 'E_FORBIDDEN', 'phones print bills only');
  const voided = await rpc('orders.voidItem', { orderId: placed.data.orderId, itemId: item.id, quantity: 1, reason: 'Səhv sifariş' }, s, { idempotencyKey: randomUUID() });
  assert.equal(voided.success, false, 'void stays at the till even after the grant');
  assert.equal(voided.error.code, 'E_FORBIDDEN', 'void refused with a clear code');
  // Paket: a takeaway bill from the phone, on its own P-n table, ordered like any table.
  const pak = await rpc('takeaway.start', {}, s, { idempotencyKey: randomUUID() });
  assert.equal(pak.success, true, 'takeaway from the phone: ' + JSON.stringify(pak.error));
  assert.ok((await rpc('tables.list', {}, s)).data.tables.some(t => t.id === pak.data.tableId && t.label === 'P-1' && t.areaId === 'area-takeaway'));
  const preq = randomUUID();
  const pakLine = await rpc('waiter.accept', { externalId: preq, tableId: pak.data.tableId, note: '', lines: [{ productId: steak.id, qty: 1, modifiers: [mod.id], note: '', unitPriceMinor: steak.priceMinor, modifierPriceMinor: 0 }] }, s, { idempotencyKey: 'waiter:' + preq });
  assert.equal(pakLine.success, true, 'order on the Paket table: ' + JSON.stringify(pakLine.error));
  assert.equal(pakLine.data.orderId, pak.data.orderId, 'the takeaway bill takes the order');
  // ---- Personal (one app, every role) ----
  const cash = (await rpc('auth.phonePin', { pin: '604817', device: 'qa-cash', model: 'Xiaomi Redmi 13' })).data, cs = cash.token;
  assert.equal(cash.user.role, 'cashier'); assert.ok(cash.permissions.includes('payment.take'), 'a cashier takes payment on the phone');
  const owner = (await rpc('auth.phonePin', { pin: '815293', device: 'qa-own' })).data, os_ = owner.token;
  assert.equal(owner.user.role, 'administrator');
  const fresh = async (who, t, name, extra = {}) => { const p = menu.find(x => x.nameAz === name), id = randomUUID();
    const r = await rpc('waiter.accept', { externalId: id, tableId: t, note: '', lines: [{ productId: p.id, qty: 1, modifiers: [], note: '', unitPriceMinor: p.priceMinor, modifierPriceMinor: 0 }] }, who, { idempotencyKey: 'waiter:' + id });
    assert.equal(r.success, true, 'accept by ' + JSON.stringify(r.error)); return { orderId: r.data.orderId, itemId: r.data.itemIds[0], ...extra }; };
  // A cashier and the owner take orders too (role 'waiter' is no longer required).
  const byCashier = await fresh(cs, tables[12], 'Ayran');
  await host.good('orders.submit', { orderId: byCashier.orderId });
  // Guests with names; items per guest; a "later" item.
  const g1 = await fresh(s, tables[2], 'Lülə kabab'), g2 = await rpc('waiter.accept', { externalId: randomUUID(), tableId: tables[2], note: '', lines: [{ productId: menu.find(x => x.nameAz === 'Paxlava').id, qty: 1, modifiers: [], note: '', unitPriceMinor: 300, modifierPriceMinor: 0 }] }, s, { idempotencyKey: randomUUID() });
  const saved = await rpc('phone.guestsSave', { orderId: g1.orderId, guests: [{ name: 'Kamran Hüseynov', phone: '+994 50 123 45 67' }, { name: 'Ləman Rzayeva' }] }, s);
  assert.equal(saved.success, true, JSON.stringify(saved.error)); assert.deepEqual(saved.data.guests.map(g => g.seat), [1, 2]);
  assert.equal((await rpc('phone.guestsSave', { orderId: g1.orderId, guests: [{ name: '', phone: '050' }] }, s)).error.code, 'E_VALIDATION', 'a guest needs a name');
  assert.equal((await rpc('phone.guests', { orderId: g1.orderId }, cs)).data.guests[1].name, 'Ləman Rzayeva', 'every phone sees the guests');
  assert.equal((await rpc('orders.setItemSeat', { orderId: g1.orderId, itemId: g1.itemId, seat: 1 }, s)).success, true);
  assert.equal((await rpc('orders.holdItem', { orderId: g1.orderId, itemId: g2.data.itemIds[0], held: true }, s)).success, true, 'hold dessert');
  assert.equal((await rpc('orders.submitFromPhone', { orderId: g1.orderId, itemIds: [g1.itemId] }, s, { idempotencyKey: randomUUID() })).success, true);
  let o1 = (await rpc('orders.get', { orderId: g1.orderId }, s)).data; o1 = o1.order || o1;
  assert.equal(o1.guestCount, 2, 'guest count follows the names');
  assert.equal(o1.items.find(i => i.id === g1.itemId).seat, 1); assert.ok(o1.items.find(i => i.id === g2.data.itemIds[0]).held, 'dessert waits');
  // Waiter asks for payment: the cashier's phone rings, the waiter's own does not.
  let cseq = (await call('/events?since=-1', null, cs)).seq;
  assert.equal((await rpc('phone.payRequest', { tableId: tables[2], amountMinor: 1500 }, s)).success, true);
  const asked = (await notes(cs, cseq)).find(n => /ödəniş/.test(n.title)); assert.ok(asked && /Elvin/.test(asked.body), 'cashier hears who asked');
  assert.ok(!(await notes(s, cseq)).some(n => /ödəniş/.test(n.title) && n.to?.includes(login.user.id) && /xahiş/.test(n.body)), 'not the asker');
  // Waiter role: no payment, no discount without a manager, no report.
  assert.equal((await rpc('payments.createCash', { orderId: g1.orderId, amountMinor: 100, tenderedMinor: 100 }, s, { idempotencyKey: randomUUID() })).success, false, 'waiter cannot take cash');
  assert.equal((await rpc('orders.applyDiscount', { orderId: g1.orderId, type: 'percent', value: 10, reason: 'x' }, s)).success, false, 'waiter discount needs a manager');
  assert.equal((await rpc('reports.dashboard', {}, s)).success, false, 'waiter has no report');
  // Owner: discount, report, split, merge.
  assert.equal((await rpc('orders.applyDiscount', { orderId: g1.orderId, type: 'percent', value: 10, reason: 'Daimi qonaq' }, os_)).success, true, 'owner discount');
  const dash = await rpc('reports.dashboard', {}, os_); assert.equal(dash.success, true, JSON.stringify(dash.error)); assert.ok(dash.data.sales);
  const m1 = await fresh(os_, tables[3], 'Çay dəsti'), m2 = await fresh(os_, tables[4], 'Su');
  await host.good('orders.submit', { orderId: m1.orderId });
  await host.good('orders.submit', { orderId: m2.orderId });
  const merged = await rpc('tables.merge', { sourceTableIds: [tables[4]], targetTableId: tables[3] }, os_, { idempotencyKey: randomUUID() });
  assert.equal(merged.success, true, 'merge: ' + JSON.stringify(merged.error));
  const t4 = (await rpc('tables.list', {}, os_)).data.tables.find(t => t.id === tables[3]); assert.ok(t4.totalMinor >= 650, 'Masa 4 carries both bills: ' + t4.totalMinor);
  const split = await rpc('payments.splitBill', { orderId: t4.orderId, parts: 2 }, os_, { idempotencyKey: randomUUID() });
  assert.equal(split.success, true, 'split: ' + JSON.stringify(split.error));
  // Cashier pays each part on the phone; the last one closes the bill and frees the table.
  const parts = (await rpc('payments.list', { orderId: t4.orderId }, cs)).data.split.parts;
  for (const part of parts) { const r = await rpc('payments.createCash', { orderId: t4.orderId, amountMinor: part.amountMinor, tenderedMinor: 1000, splitPartId: part.id }, cs, { idempotencyKey: randomUUID() }); assert.equal(r.success, true, 'pay part: ' + JSON.stringify(r.error)); }
  let closed = (await rpc('orders.get', { orderId: t4.orderId }, cs)).data; closed = closed.order || closed;
  assert.equal(closed.status, 'closed', 'paid in full closes the bill');
  assert.ok(!(await rpc('tables.list', {}, cs)).data.tables.find(t => t.id === tables[3]).orderId, 'table is free again');
  const needsReceipt = await rpc('payments.createCard', { orderId: byCashier.orderId, amountMinor: 250 }, cs, { idempotencyKey: randomUUID() });
  assert.equal(needsReceipt.error?.code, 'E_VALIDATION');
  assert.match(needsReceipt.error?.message || '', /Restoran POS kassasında/);
  const card = await rpc('payments.createCard', { orderId: byCashier.orderId, amountMinor: 250, rrn: '900000001045' }, cs, { idempotencyKey: randomUUID() });
  assert.equal(card.success, true, 'card: ' + JSON.stringify(card.error));
  // The owner switches phone payment on for Elvin (waiter role has payment.take at the till).
  assert.ok(!(await rpc('phone.me', {}, s)).data.permissions.includes('payment.take'), 'waiter: no phone payment by default');
  const wl2 = Object.keys(lan.config('get', {}).staff).map(id => ({ id })), elvinTables = lan.config('get', {}).staff[login.user.id].tables;
  lan.config('staff', { waiters: wl2, staff: { userId: login.user.id, tables: elvinTables, pay: true } });
  assert.ok((await rpc('phone.me', {}, s)).data.permissions.includes('payment.take'), 'switched on: the waiter takes payment');
  assert.equal((await rpc('payments.createCash', { orderId: g1.orderId, amountMinor: 100, tenderedMinor: 100 }, s, { idempotencyKey: randomUUID() })).success, true, 'waiter cash after the switch');
  // ---- Manager, kitchen, köməkçi ----
  const mgr = (await rpc('auth.phonePin', { pin: '926184', device: 'qa-mgr', model: 'iPhone?' })).data, ms = mgr.token;
  const kit = (await rpc('auth.phonePin', { pin: '370248', device: 'qa-kit', model: 'Tablet' })).data, ks = kit.token;
  console.log('ROLE PERMS', JSON.stringify({ manager: mgr.permissions, kitchen: kit.permissions, cashier: cash.permissions, owner: owner.permissions.length }));
  assert.equal(mgr.user.role, 'manager'); assert.equal(kit.user.role, 'kitchen');
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const period = await rpc('reports.period', { from: day.getTime(), to: Date.now() }, ms);
  assert.equal(period.success, true, 'manager period sales: ' + JSON.stringify(period.error)); assert.ok(period.data.sales.grossMinor > 0, 'today has sales');
  assert.equal((await rpc('reports.topProducts', { limit: 5 }, ms)).success, true, 'best sellers');
  const xr = await rpc('reports.x', { businessDayId: '' }, ms, { idempotencyKey: randomUUID() });
  assert.equal(xr.success, true, 'X report: ' + JSON.stringify(xr.error)); assert.ok(xr.data.canonical?.sales || xr.data.snapshot?.canonical?.sales, 'X has sales');
  const exp = await rpc('cash.movement', { kind: 'expense', amountMinor: 1250, reason: 'Bazarlıq', note: 'Göyərti', accountId: '' }, ms, { idempotencyKey: randomUUID() });
  assert.equal(exp.success, true, 'expense: ' + JSON.stringify(exp.error));
  const moves = await rpc('cash.list', {}, ms); assert.ok((moves.data.movements || moves.data).some(m => m.kind === 'expense' && m.amountMinor === 1250), 'expense listed');
  assert.equal((await rpc('cash.movement', { kind: 'expense', amountMinor: 100, reason: 'x' }, s, { idempotencyKey: randomUUID() })).success, false, 'waiter cannot write expenses');
  assert.equal((await rpc('inventory.lowStock', {}, ms)).success, true, 'low stock');
  const staffList = await rpc('phone.staff', {}, ms); assert.equal(staffList.success, true, JSON.stringify(staffList.error));
  assert.ok(staffList.data.staff.some(u => u.id === 'usr-admin'), 'the built-in admin can get a phone PIN');
  assert.equal((await rpc('phone.staff', {}, s)).error.code, 'E_FORBIDDEN', 'waiter has no staff page');
  const rashad = staffList.data.staff.find(u => u.fullName.startsWith('Rəşad'));
  const fresh2 = await rpc('phone.staff', { action: 'pin', userId: rashad.id }, ms); assert.match(fresh2.data.pin, /^\d{6}$/, 'manager hands out a new PIN');
  assert.equal((await rpc('auth.phonePin', { pin: fresh2.data.pin, device: 'qa-r' })).success, true, 'the new PIN works');
  assert.equal((await rpc('auth.phonePin', { pin: '731905', device: 'qa-r2' })).success, false, 'the old PIN is gone');
  assert.equal((await rpc('phone.staff', { action: 'pay', userId: rashad.id, pay: true }, ms)).data.staff.find(u => u.id === rashad.id).pay, true, 'phone payment switched on from the phone');
  assert.ok((await rpc('phone.journal', {}, ms)).data.journal.some(e => /Yeni PIN/.test(e.reason || '')), 'the PIN change is in the journal');
  const roles = await rpc('roles.list', {}, os_); assert.equal(roles.success, true, 'owner reads roles: ' + JSON.stringify(roles.error));
  const wr = roles.data.roles.find(r => r.name === 'waiter');
  assert.equal((await rpc('roles.save', { ...wr, permissions: [...new Set([...wr.permissions, 'reports.view'])] }, os_, { idempotencyKey: randomUUID() })).success, true, 'owner grants a permission from the phone');
  assert.ok((await rpc('phone.me', {}, s)).data.permissions.includes('reports.view'), 'the waiter sees it');
  // Kitchen: tickets and status from the phone.
  const kjobs = await rpc('kds.list', {}, ks); assert.equal(kjobs.success, true, 'kitchen reads tickets: ' + JSON.stringify(kjobs.error)); assert.ok(kjobs.data.jobs.length > 0);
  const job = kjobs.data.jobs.find(j => j.status === 'new' || j.status === 'pending' || j.status === 'queued') || kjobs.data.jobs[0];
  const st = await rpc('kds.setStatus', { jobId: job.id, status: job.status === 'preparing' ? 'ready' : 'preparing' }, ks, { idempotencyKey: randomUUID() });
  assert.equal(st.success, true, 'kitchen sets status: ' + JSON.stringify(st.error));
  assert.equal((await rpc('tables.transfer', { fromTableId: tables[0], toTableId: tables[9] }, ks, { idempotencyKey: randomUUID() })).success, false, 'kitchen cannot move tables');
  // Köməkçi: the till runs the chat tools as the phone's employee.
  const said = await rpc('phone.assistant', { text: 'bu gün satış nə qədərdir' }, ms);
  assert.equal(said.success, true, 'assistant: ' + JSON.stringify(said.error)); assert.match(said.data.body, /Bu gün satış: \d+\.\d\d ₼/);
  const plan = await rpc('phone.assistant', { text: 'x hesabat çıxar' }, ms); assert.ok(plan.data.cards.some(c => c.value === 'təsdiq'), 'plan with a confirm button');
  const done = await rpc('phone.assistant', { text: 'təsdiq' }, ms); assert.match(done.data.body, /X hesabatı №\d+/, 'confirmed X through the assistant: ' + JSON.stringify(done));
  const kAsk = await rpc('phone.assistant', { text: 'satış' }, ks); assert.match(kAsk.data.body, /Alınmadı/, 'kitchen has no sales report through the assistant either');
  // Journal on the till: who, which phone, and the wrong PINs.
  const j = lan.config('get', {}).journal;
  assert.ok(j.some(e => e.ok && e.name.startsWith('Elvin') && e.role === 'waiter' && e.model === 'Samsung SM-A155F'), 'sign-in with the phone model');
  assert.ok(j.some(e => e.ok && e.role === 'cashier' && e.model === 'Xiaomi Redmi 13'));
  assert.ok(j.some(e => !e.ok && /Səhv PIN/.test(e.reason)), 'wrong PINs are listed');
  await rpc('auth.logout', {}, cs); assert.ok(lan.config('get', {}).journal[0].out, 'sign-out is listed');
  // Rotating the key unpairs every phone.
  lan.config('rotate', {}); assert.equal((await call('/rpc', { method: 'tables.list' }, s)).status, 401);
  console.log('PASS Personal phones: every role by PIN (waiter, cashier, manager, kitchen, owner), manager: period sales, best sellers, X report, expenses, low stock, staff PINs + phone payment from the phone, roles granted from the phone, journal; kitchen tickets; köməkçi run by the till as the employee; guests with names + seats, held items, payment request rings the cashier, cash/card/split payment closes the bill, discount, merge, report, sign-in journal; signed phone key, owner-made 6-digit PIN (weak/duplicate refused, per-phone lockout), internet relay (signed by the phone, events at once), method allow-list, floor/menu/modifiers, waiter.accept + submit, notifications routed by table assignment (ready, bill request, QR pay open/paid, guest call, QR order), stale QR order ignored, re-assignment, owner-granted permissions (void, bill print) reach the phone, bill-only print, Paket (takeaway) from the phone, key rotation');
  process.exit(0);
} catch (e) { console.error(e); process.exit(1); }
