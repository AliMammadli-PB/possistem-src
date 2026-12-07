/**
 * Demo data for the possistem.az live demo, written through the core's own API
 * on every page load so the dashboard's "today" is always today.
 *
 * `call(method, payload)` returns the core's { success, data, error } frame.
 * Staff PINs are printed on the site next to the demo: Admin 1234,
 * Elvin 2222, Nigar 3333.
 *
 * Besides today's floor it writes yesterday's closed day (sales, expenses, Z report),
 * a small stock of ingredients with recipes, two supplier invoices with an open debt
 * and today's expenses, so the owner's questions in the assistant have real answers.
 * Yesterday is written by running the core with the page clock set back; the core
 * calls are synchronous, so nothing else on the page runs while the clock is moved.
 */
export const DEMO_STAFF = [
  { name: 'Admin', pin: '5678', role: 'administrator' },
  { name: 'Elvin', pin: '2222', role: 'waiter' },
  { name: 'Nigar', pin: '3333', role: 'waiter' },
];

const AREAS = [
  { id: 'area-main', nameAz: 'Əsas zal', nameTr: 'Ana salon', nameEn: 'Main hall' },
  { id: 'area-terrace', nameAz: 'Teras', nameTr: 'Teras', nameEn: 'Terrace' },
  { id: 'area-vip', nameAz: 'VIP', nameTr: 'VIP', nameEn: 'VIP' },
];
const SEATS = [4, 4, 4, 6, 4, 6, 4, 4, 4, 2, 4, 8, 6, 8];

// [waiter, table, [productId, qty]...] — bills still open on the floor
const OPEN = [
  ['Elvin', 2, ['itm-ff-02', 2], ['itm-sa-01', 1], ['itm-si-01', 2]],
  ['Nigar', 5, ['itm-ty-01', 2], ['itm-qn-01', 2], ['itm-si-02', 2]],
  ['Elvin', 9, ['itm-et-02', 2], ['itm-sa-03', 1], ['itm-pv-02', 3]],
  ['Nigar', 13, ['itm-et-03', 2], ['itm-ql-01', 1], ['itm-ii-03', 1]],
];
// bills already paid today, so reports and the dashboard have takings
const PAID = [
  ['Elvin', 1, 'cash', ['itm-ff-01', 2], ['itm-si-01', 2]],
  ['Nigar', 4, 'card', ['itm-ty-03', 1], ['itm-sa-02', 2], ['itm-si-03', 4]],
  ['Elvin', 7, 'cash', ['itm-ff-03', 3], ['itm-si-02', 3]],
  ['Nigar', 10, 'card', ['itm-et-01', 1], ['itm-mz-02', 1]],
  ['Elvin', 12, 'card', ['itm-ql-03', 1], ['itm-ii-02', 2]],
];
// yesterday's closed day: a busier day than today, so the comparison has something to say
const YESTERDAY = [
  ['Elvin', 1, 'card', ['itm-et-01', 2], ['itm-sa-03', 2], ['itm-si-01', 2]],
  ['Nigar', 3, 'cash', ['itm-ff-02', 3], ['itm-si-02', 3]],
  ['Elvin', 4, 'card', ['itm-ty-03', 1], ['itm-qn-01', 2], ['itm-pv-02', 4]],
  ['Nigar', 6, 'card', ['itm-et-03', 2], ['itm-sa-01', 2], ['itm-ii-03', 1]],
  ['Elvin', 8, 'cash', ['itm-ff-01', 2], ['itm-ff-03', 2], ['itm-si-03', 2]],
  ['Nigar', 11, 'card', ['itm-ql-03', 1], ['itm-mz-02', 2], ['itm-ii-02', 2]],
  ['Nigar', 14, 'cash', ['itm-et-02', 3], ['itm-sa-02', 1], ['itm-si-01', 3]],
];
// [name, unit, costMinor per unit, minimum (milli)]
const INGREDIENTS = [
  ['Mal əti', 'kg', 1800, 5000],
  ['Toyuq filesi', 'kg', 900, 4000],
  ['Un', 'kg', 120, 10000],
  ['Kartof', 'kg', 80, 15000],
  ['Pomidor', 'kg', 250, 3000],
  ['Xiyar', 'kg', 200, 3000],
  ['Pendir', 'kg', 1400, 2000],
  ['Burger çörəyi', 'ədəd', 60, 30000],
  ['Coca-Cola 0.33', 'ədəd', 90, 24000],
  ['Fuse Tea 0.33', 'ədəd', 95, 24000],
  ['Çay', 'kg', 2200, 1000],
];
// what one portion uses: [menu item, [ingredient, qty milli]...]
const RECIPES = [
  ['itm-et-01', ['Mal əti', 300], ['Kartof', 200]],
  ['itm-et-02', ['Mal əti', 250], ['Kartof', 150]],
  ['itm-et-03', ['Mal əti', 300], ['Pendir', 50]],
  ['itm-ff-01', ['Toyuq filesi', 120], ['Pomidor', 50], ['Pendir', 30], ['Un', 80]],
  ['itm-ff-02', ['Mal əti', 150], ['Burger çörəyi', 1000], ['Pomidor', 40], ['Kartof', 150]],
  ['itm-ff-03', ['Toyuq filesi', 140], ['Burger çörəyi', 1000], ['Pomidor', 40], ['Kartof', 150]],
  ['itm-ty-01', ['Toyuq filesi', 250]],
  ['itm-ty-03', ['Toyuq filesi', 900]],
  ['itm-sa-01', ['Toyuq filesi', 100], ['Pomidor', 80], ['Pendir', 30]],
  ['itm-sa-02', ['Pomidor', 100]],
  ['itm-sa-03', ['Pomidor', 200], ['Xiyar', 150]],
  ['itm-mz-02', ['Pendir', 200], ['Un', 100]],
  ['itm-si-01', ['Coca-Cola 0.33', 1000]],
  ['itm-si-02', ['Fuse Tea 0.33', 1000]],
  ['itm-ii-02', ['Çay', 15]],
  ['itm-ii-03', ['Çay', 25]],
];
// [supplier, paid now (minor), [ingredient, qty milli]...] — received yesterday morning
const PURCHASES = [
  ['Araz Ət', 10000, ['Mal əti', 8000], ['Toyuq filesi', 7000]],
  ['Bravo Supermarket', 0, ['Un', 12000], ['Kartof', 9000], ['Pomidor', 1000], ['Xiyar', 4000], ['Pendir', 1500],
    ['Burger çörəyi', 20000], ['Coca-Cola 0.33', 30000], ['Fuse Tea 0.33', 12000], ['Çay', 1500]],
];
const EXPENSES_YESTERDAY = [[4500, 'Kommunal xərclər'], [2200, 'Bazar alışı (göyərti)']];
const EXPENSES_TODAY = [[1800, 'Göyərti alışı'], [600, 'Taksi (çatdırılma)']];

const HOUR = 3600e3;
const DAY = 24 * HOUR;

export async function seedDemo(call) {
  const must = async (method, payload) => {
    const res = await call(method, payload);
    if (!res.success) throw new Error(`${method}: ${res.error?.code} ${res.error?.message}`);
    return res.data;
  };
  const signIn = (pin) => must('auth.login', { userId: '', pin });

  // Exercise the real first-run PIN change, then keep the sample admin private
  // to this in-memory database. The web bridge maps the advertised 1234 demo PIN.
  await must('auth.login', { userId: '', pin: '1234', newPin: DEMO_STAFF[0].pin });
  for (const [key, value] of [
    ['restaurant.name', 'Demo Restoran'],
    ['printer.receipt', 'virtual'],
    ['printer.kitchen', 'virtual'],
  ]) {
    await must('settings.set', { key, value });
  }
  for (const staff of DEMO_STAFF.slice(1)) {
    await must('users.create', { fullName: staff.name, pin: staff.pin, role: staff.role });
  }
  for (const [i, area] of AREAS.entries()) await must('tables.upsertArea', { ...area, sortOrder: i + 1 });
  for (const [i, seats] of SEATS.entries()) {
    const n = i + 1;
    await must('tables.upsertTable', {
      id: `tbl-${n}`,
      areaId: n <= 8 ? 'area-main' : n <= 12 ? 'area-terrace' : 'area-vip',
      label: String(n),
      seats,
      sortOrder: n,
    });
  }

  const pinOf = (name) => DEMO_STAFF.find((s) => s.name === name).pin;
  const bill = async ([waiter, table, ...lines]) => {
    await signIn(pinOf(waiter));
    const order = await must('orders.create', { tableId: `tbl-${table}`, guestCount: 2 });
    for (const [productId, quantity] of lines) {
      await must('orders.addItem', { orderId: order.id, productId, quantity, modifiers: [] });
    }
    await must('orders.submit', { orderId: order.id });
    return must('orders.get', { orderId: order.id });
  };
  let cashTaken = 0;
  const pay = async ([waiter, table, method, ...lines]) => {
    const order = await bill([waiter, table, ...lines]);
    const amountMinor = order.totalMinor;
    if (method === 'cash') {
      cashTaken += amountMinor;
      await must('payments.createCash', { orderId: order.id, amountMinor, tenderedMinor: amountMinor });
    } else {
      await must('payments.createCard', { orderId: order.id, amountMinor });
    }
  };

  // Yesterday, Baku time (UTC+4), from 10:00 to 23:00.
  const realNow = Date.now;
  const now = realNow();
  const yesterday = now - ((now + 4 * HOUR) % DAY) - DAY;
  let clock = yesterday + 10 * HOUR;
  Date.now = () => (clock += 1000);
  try {
    // The till exists from yesterday morning, so yesterday's cash sales are in its balance;
    // suppliers and yesterday's bills are paid from the safe, so the drawer holds float + cash sales − today's expenses.
    const tills = await must('cashAccounts.list', {});
    const till = (await must('cashAccounts.save', { name: 'Demo kassa', kind: 'till', terminalId: tills.currentTerminalId, openingMinor: 20000 })).id;
    const safe = (await must('cashAccounts.save', { name: 'Seyf', kind: 'treasury', terminalId: '', openingMinor: 50000 })).id;
    const ingredient = {};
    for (const [name, unit, costMinor, minQtyMilli] of INGREDIENTS) {
      ingredient[name] = (await must('ingredients.save', { name, unit, costMinor, minQtyMilli, showInSale: false })).id;
    }
    for (const [menuItemId, ...lines] of RECIPES) {
      await must('recipes.save', { menuItemId, lines: lines.map(([name, qtyMilli]) => ({ ingredientId: ingredient[name], qtyMilli })) });
    }
    for (const [name, paidMinor, ...lines] of PURCHASES) {
      const supplier = await must('suppliers.save', { name });
      const purchase = await must('purchases.save', {
        supplierId: supplier.id, warehouseId: '', note: 'Demo alış', draft: false,
        lines: lines.map(([item, qtyMilli]) => ({ ingredientId: ingredient[item], qtyMilli, unitCostMinor: INGREDIENTS.find(i => i[0] === item)[2] })),
      });
      await must('purchases.receive', { purchaseId: purchase.id });
      if (paidMinor) await must('suppliers.pay', { supplierId: supplier.id, purchaseId: purchase.id, amountMinor: paidMinor, note: 'Qismən ödəniş', accountId: safe });
    }
    await must('businessDay.open', { openingFloatMinor: 20000 });
    await must('shifts.open', { openingFloatMinor: 20000 });
    clock = yesterday + 12 * HOUR;
    for (const entry of YESTERDAY) {
      await pay(entry);
      clock += 75 * 60e3;
    }
    await signIn(DEMO_STAFF[0].pin);
    for (const [amountMinor, reason] of EXPENSES_YESTERDAY) await must('cash.movement', { kind: 'expense', amountMinor, reason, note: '', accountId: safe });
    clock = yesterday + 23 * HOUR;
        await must('shifts.close', { closingCashMinor: 20000 + cashTaken });
    await must('reports.z', { businessDayId: '', note: 'Gün sonu' });
    // end of day: the takings go to the safe, the opening float stays in the drawer
    const { accounts } = await must('cashAccounts.list', {});
    const left = (accounts || []).find(a => a.id === till)?.balanceMinor ?? 0;
    if (left > 20000) await must('cashAccounts.transfer', { fromId: till, toId: safe, amountMinor: left - 20000, note: 'Gün sonu inkassasiya' });
  } finally {
    Date.now = realNow;
  }

  await must('businessDay.open', { openingFloatMinor: 20000 });
  await must('shifts.open', { openingFloatMinor: 20000 });
  for (const entry of PAID) await pay(entry);
  for (const entry of OPEN) await bill(entry);

  await signIn(DEMO_STAFF[0].pin);
  for (const [amountMinor, reason] of EXPENSES_TODAY) await must('cash.movement', { kind: 'expense', amountMinor, reason, note: '' });
  for (const day of ['01', '31']) await must('reports.x', { businessDayId: 'demo-march-' + day });
  await call('auth.logout', {});
}
