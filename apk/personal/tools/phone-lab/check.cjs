const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const project = path.resolve(__dirname, '../..');
const { chromium } = require(path.resolve(project, '../trial-access-20261030/source/restoranpos/node_modules/playwright'));
const base = process.env.PHONE_LAB_URL || 'http://127.0.0.1:5379';
const output = process.env.PHONE_LAB_SHOTS || path.join(project, 'screenshots/phone-lab/workflow');
const ui = {
  waiter: 'Masalar', cashier: 'Kassa', kitchen: 'Mətbəx', manager: 'Növbənin idarəsi',
  administrator: 'Administrator', owner: 'Restoranın icmalı',
};
const browserErrors = [];
const act = (page, action) => page.locator('button[data-act="' + action + '"]').first();
const table = (page, label) => page.locator('.table-card').filter({has:page.getByText(label,{exact:true})});
const dialog = page => page.getByRole('dialog');
async function scenario(mode) {
  const r = await fetch(base + '/lab/scenario', {method:'POST', headers:{'Content-Type':'application/json',Origin:base}, body:JSON.stringify({mode})});
  assert.ok(r.ok, 'Scenario failed: ' + mode);
}
async function rpc(page, method, payload={}, idempotencyKey) {
  return page.evaluate(async ({method,payload,idempotencyKey}) => {
    const session = JSON.parse(sessionStorage.getItem('ps-state')).session;
    const r = await fetch('/__bridge',{method:'POST',body: JSON.stringify({path:'/rpc',session,body:{method,payload,idempotencyKey}})});
    return r.json();
  },{method,payload,idempotencyKey});
}
async function good(page, method, payload={}, key) {
  const r = await rpc(page,method,payload,key);
  assert.equal(r.success,true,method + ' ' + JSON.stringify(r));
  return r.data;
}
const screenshot = async(page, name) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path:path.join(output, name + '.png'), animations:'disabled'});
};
(async () => {
  const url = new URL(base);
  assert.equal(url.hostname, '127.0.0.1', 'Use a disposable local lab');
  await fs.mkdir(output,{recursive:true});
  const browser = await chromium.launch({ executablePath: process.env.WAITER_CHROMIUM });
  const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'light'});
  async function login(role) {
    const p=await context.newPage();
    p.on('pageerror',e=>browserErrors.push(role+': '+e.message));
    p.on('console',e=>{if(e.type()==='error') console.error(role,e.text())});
    p.setDefaultTimeout(10000);
    await p.goto(base+'/phone/');
    await p.getByRole('heading',{name:'Növbəyə giriş'}).waitFor();
    for (const digit of '123456') await p.locator('[data-digit="'+digit+'"]').click();
    await p.locator('[data-role='+role+']').click();
    await p.getByRole('heading',{name:ui[role],exact:true}).waitFor();
    return p;
  }
  async function cart(page,label,dish) {
    await table(page,label).click();
    await page.locator('#q').fill(dish);
    await page.locator('.prod .add').click();
    return page.locator('.cartbar [data-act=send]');
  }
  try {
    await scenario('online');
    const waiter = await login('waiter'), kitchen = await login('kitchen'), cashier = await login('cashier');
    const sendOffline = await cart(waiter,'Masa 1','Dovğa');
    assert.equal(await waiter.locator('.cartbar [data-act=send-kitchen]').count(), 0);
    await scenario('offline');
    await sendOffline.click();
    await waiter.getByText('Sifariş növbədə saxlanıldı').waitFor();
    await waiter.reload();
    await act(waiter,'order-queue').click();
    await dialog(waiter).getByText('Masa 1',{exact:true}).waitFor();
    await screenshot(waiter,'07-offline');
    assert.equal(await kitchen.getByText('Dovğa',{exact:true}).count(),0);
    await scenario('online');
    await act(waiter,'queue-retry').click();
    await dialog(waiter).getByText('Kassaya çatdı').waitFor();
    assert.equal(await kitchen.getByText('Dovğa',{exact:true}).count(),0);
    await act(waiter,'close-sheet').click();
    const owner = await login('owner');
    const tillOrder = (await good(cashier,'orders.list',{limit:30})).orders.find(o => o.tableLabel === 'Masa 1');
    assert.ok(tillOrder,'The cashier sees the draft');
    const tillBill = await good(cashier,'orders.get',{orderId:tillOrder.id});
    const tillDraft = (tillBill.order || tillBill).items.find(i => i.status === 'draft');
    assert.ok(tillDraft);
    const direct = { orderId:tillOrder.id, itemIds:[tillDraft.id] };
    assert.equal((await rpc(waiter,'orders.submitFromPhone',direct)).error.code,'E_FORBIDDEN');
    const waiterRole = (await good(owner,'roles.list')).roles.find(r => r.id === 'role-waiter');
    await good(owner,'roles.save',{...waiterRole,permissions:[...new Set([...waiterRole.permissions,'order.kitchen.send'])]});
    await good(waiter,'orders.submitFromPhone',direct,'lab-granted-kitchen');
    await waiter.reload();
    await cart(waiter,'Masa 3','Paxlava');
    await scenario('drop-accept');
    await waiter.locator('.cartbar [data-act=send-kitchen]').click();
    let t = kitchen.locator('.ticket').filter({hasText:'Paxlava'});
    await t.waitFor({timeout:28000});
    const all = await good(cashier,'orders.list',{limit:30});
    const found = all.orders.filter(o=>o.tableLabel === 'Masa 3');
    assert.equal(found.length,1);
    const details = await good(cashier,'orders.get',{orderId:found[0].id});
    assert.equal((details.order||details).items.filter(i=>i.name==='Paxlava'||i.nameSnapshot==='Paxlava').length,1,JSON.stringify(details).slice(0,1100));
    assert.equal(await t.locator('li').count(),1);
    console.log('Offline reload + lost acknowledgement recovered without duplication');
    await screenshot(kitchen,'03-kitchen');
    t=kitchen.locator('.ticket').filter({hasText:'Dovğa'});
    await t.locator('[data-act=kds-all]').click();
    await t.getByText('Hazırdır',{exact:true}).waitFor();
    if (await waiter.locator('header [data-act=back]').count()) await act(waiter,'back').click();
    await act(waiter,'service-ready').click();
    const ready = dialog(waiter).locator('.wf-card').filter({hasText:'Dovğa'});
    const serve = ready.locator('[data-act=serve-item]');
    const body = {orderId:await serve.getAttribute('data-order'),itemId:await serve.getAttribute('data-id')};
    await screenshot(waiter,'08-ready');
    assert.equal((await rpc(cashier,'orders.markServed',body)).success,false);
    await serve.click();
    await waiter.locator('#toast .ack-pixel').waitFor({state:'attached'});
    await dialog(waiter).getByText('Hazır yemək yoxdur').waitFor();
    assert.equal((await good(waiter,'orders.markServed',body)).alreadyServed,true);
    const after=await good(waiter,'orders.get',{orderId:body.orderId});
    assert.equal((after.order||after).items.find(i=>i.id===body.itemId).status,'served');
    console.log('Ready → served, permission and replay checks passed');
    await act(waiter,'close-sheet').click();
    const priceSend = await cart(waiter,'Masa 4','Limonad');
    const beforePrice = (await good(waiter,'catalog.products')).products.find(p => p.nameAz === 'Limonad').priceMinor;
    await scenario('price');
    await priceSend.click();
    await waiter.locator('#toast').getByText(/Qiymət kassada dəyişib/).waitFor();
    await act(waiter,'back').click();
    await act(waiter,'order-queue').click();
    await dialog(waiter).getByText('Müdaxilə lazımdır').waitFor();
    await act(waiter,'queue-review').click();
    await waiter.locator('.cartbar [data-act=send]').click();
    await waiter.getByText('Sifariş kassaya göndərildi').waitFor();
    const repriced = (await good(cashier,'orders.list',{limit:30})).orders.find(row => row.tableLabel === 'Masa 4');
    assert.equal(repriced.totalMinor, beforePrice + 75);
    await act(waiter,'back').click();
    console.log('Price change requires review and sends the updated total');
    await act(cashier,'payment-history').click();
    const open = dialog(cashier).locator('.wf-history').filter({hasText:'Masa 1'});
    await open.click();
    await act(cashier,'history-open-table').click();
    await act(cashier,'pay').click();
    await cashier.locator('#pay-amount').fill('1');
    await act(cashier,'pay-go').click();
    await cashier.getByText(/ödəniş qəbul edildi|qalıq/i).first().waitFor();
    await cashier.waitForFunction(async () => {
      const session = JSON.parse(sessionStorage.getItem('ps-state')).session;
      const r = await fetch('/__bridge',{method:'POST',body:JSON.stringify({path:'/rpc',session,body:{method:'orders.list',payload:{limit:30}}})}).then(r=>r.json());
      return r.data?.orders?.some(o=>o.tableLabel==='Masa 1' && o.paidMinor===100);
    });
    if (await dialog(cashier).count()) await act(cashier,'close-sheet').click();
    await cashier.goBack();
    await act(cashier,'payment-history').click();
    await dialog(cashier).locator('[data-id=partial]').click();
    await dialog(cashier).locator('.wf-history').filter({hasText:'Masa 1'}).click();
    await act(cashier,'history-open-table').click();
    await act(cashier,'pay').click();
    await cashier.locator('#pay-amount').waitFor();
    await act(cashier,'pay-go').click();
    await cashier.getByText('Masa 1 ödənildi, masa boşaldı').waitFor();
    if (await dialog(cashier).count()) await act(cashier,'close-sheet').click();
    if (await cashier.locator('.table-screen').count()) await cashier.goBack();
    await act(cashier,'payment-history').click();
    await dialog(cashier).locator('[data-id=closed]').click();
    await dialog(cashier).locator('.wf-history').filter({hasText:'Masa 1'}).click();
    await act(cashier,'refund-open').click();
    await cashier.locator('#refund-amount').fill('0.50');
    await cashier.locator('#refund-reason').fill('Yerli sınaq');
    await screenshot(cashier,'09-cash-refund');
    await act(cashier,'refund-send').click();
    await cashier.getByText('Nağd qaytarma qeydə alındı').waitFor();
    const history = await good(cashier,'payments.list',{orderId:body.orderId});
    assert.ok(history.payments.some(p=>p.refundableMinor===50 && p.refundedMinor===50),JSON.stringify(history));
    const denied = await rpc(waiter,'payments.refundCashOnPhone',{paymentId:history.payments[0].id,amountMinor:25,reason:'Sınaq'},'denied');
    assert.equal(denied.success,false);
    const originalCash = history.payments.find(p => p.refundedMinor === 50);
    const refund = { paymentId: originalCash.id, amountMinor: 25, reason: 'Təkrar sorğu sınağı' };
    const first = await good(cashier, 'payments.refundCashOnPhone', refund, 'qa-refund-replay');
    const again = await good(cashier, 'payments.refundCashOnPhone', refund, 'qa-refund-replay');
    assert.equal(again.refundId, first.refundId);
    const updated = await good(cashier, 'payments.list', {orderId:body.orderId});
    assert.equal(updated.payments.find(p => p.id === originalCash.id).refundedMinor, 75);
    const card = await good(cashier, 'payments.createCard', {orderId:found[0].id,amountMinor:found[0].totalMinor}, 'qa-card-payment');
    assert.equal(card.payment.status, 'approved');
    assert.equal((await rpc(cashier, 'payments.refundCashOnPhone',
      {paymentId:card.payment.id,amountMinor:25,reason:'Kart sınağı'}, 'qa-refund-card')).success, false);
    await act(cashier,'receipt-copy').click();
    await cashier.getByText(/Çek surəti (test faylına yazıldı|çap növbəsinə əlavə olundu)/).waitFor();
    const copy = await good(cashier,'phone.reprintReceipt',{orderId:body.orderId},'qa-no-original-change');
    const copyId = copy.id || copy.jobId;
    assert.ok(copyId,JSON.stringify(copy));
    const replay = await good(cashier,'phone.reprintReceipt',{orderId:body.orderId},'qa-no-original-change');
    assert.equal(replay.id || replay.jobId,copyId);
    if (process.env.PHONE_LAB_PRINT_PROBE) {
      await fs.writeFile(process.env.PHONE_LAB_PRINT_PROBE, JSON.stringify({ orderId: body.orderId, copyId }));
    }
    assert.equal((await rpc(kitchen,'phone.reprintReceipt',{orderId:body.orderId},'denied-copy')).success,false);
    await screenshot(cashier,'10-payment-history');
    console.log('Open → partial → closed, cash refund, print copy and authorization passed');
    await scenario('alerts');
    const admin=await login('administrator'), manager=await login('manager');
    await act(owner,'workflow-alerts').click();
    await dialog(owner).getByText('Gecikən yeməklər').click();
    await dialog(owner).getByText('Mərci şorbası',{exact:false}).first().waitFor();
    await dialog(owner).getByText('Xəbərdarlıqlara qayıt').click();
    await dialog(owner).getByText('Uğursuz çaplar').click();
    await dialog(owner).getByText('Printer cavab vermədi',{exact:false}).waitFor();
    await dialog(owner).getByText('Xəbərdarlıqlara qayıt').click();
    await dialog(owner).getByText('Son növbənin fərqi').click();
    await dialog(owner).getByText('-8.50 ₼',{exact:true}).waitFor();
    assert.equal((await rpc(waiter,'phone.workflowAlerts')).success,false);
    await screenshot(owner,'11-owner-alerts');
    await dialog(owner).getByText('Xəbərdarlıqlara qayıt').click();
    await dialog(owner).getByText('Azalan mallar').click();
    await dialog(owner).getByText('Limon',{exact:true}).waitFor();
    for (const [role,p] of Object.entries({waiter,cashier,kitchen,manager,administrator:admin,owner})) {
      if (await dialog(p).count()) await act(p,'close-sheet').click();
      for (const colorScheme of ['light','dark']) {
        await p.emulateMedia({colorScheme});
        for (const width of [320,390,430]) {
          await p.setViewportSize({width,height:844});
          assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),role+' '+colorScheme+' '+width+' overflows');
          if(width===390) await screenshot(p,role+'-'+colorScheme);
        }
      }
    }
    assert.deepEqual(browserErrors,[]);
    console.log('Six roles checked at 320 / 390 / 430 px, light and dark');
  } finally {
    console.log('Browser errors:',browserErrors);
    await scenario('online').catch(()=>{});
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
