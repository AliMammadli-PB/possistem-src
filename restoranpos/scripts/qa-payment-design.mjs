


// Language UI and data invariants using an isolated Wine/native database.
// node scripts/qa-i18n32.mjs [screenshot-dir]
import {execFileSync,spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {fileURLToPath} from 'node:url';import {chromium} from 'playwright';import ts from 'typescript';import {screencast} from './lib/screencast.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),phase='after',out=path.resolve(process.argv[2]||'/tmp/qa-payment-design');fs.mkdirSync(out,{recursive:true});
const coreExe=path.join(root,'native/build/restaurant-pos-core.exe'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'pos-real-')),z=p=>'Z:'+p.replaceAll('/','\\');
function start(){fs.mkdirSync(dir+'/logs',{recursive:true});const c=spawn('wine',[coreExe,'--db',z(dir+'/pos.db'),'--log-dir',z(dir+'/logs'),'--protocol','1'],{stdio:['pipe','pipe','pipe'],env:{...process.env,WINEDEBUG:'-all'}});let b='',ready;const waiting=new Map(),isReady=new Promise(r=>{ready=r});c.stderr.on('data',()=>{});c.stdout.on('data',d=>{b+=d;let i;while((i=b.indexOf('\n'))>=0){const l=b.slice(0,i).replace(/\r$/,'');b=b.slice(i+1);try{const m=JSON.parse(l);if(m.event==='core.ready')ready();if(m.requestId&&waiting.has(m.requestId)){waiting.get(m.requestId)(m);waiting.delete(m.requestId)}}catch{}}});
 return{ready:isReady,call:(method,payload={},options={})=>new Promise(r=>{const requestId=randomUUID();waiting.set(requestId,r);c.stdin.write(JSON.stringify({requestId,method,protocolVersion:1,timestamp:Date.now(),payload:options?.idempotencyKey?{...payload,idempotencyKey:options.idempotencyKey}:payload,actor:{userId:'usr-admin'}})+'\n')}),stop:()=>new Promise(r=>{c.on('close',r);c.stdin.end()})}}
const must=r=>{assert.equal(r.success,true,JSON.stringify(r.error));return r.data};
let core=start();await core.ready;await core.stop();
const db=new DatabaseSync(dir+'/pos.db');db.exec(`INSERT OR IGNORE INTO restaurant_areas(id,name_az,name_tr,name_en,sort_order,active) VALUES('a','Zal','Zal','Zal',1,1);INSERT OR IGNORE INTO restaurant_tables(id,area_id,label,seats,pos_x,pos_y,sort_order,updated_at) VALUES ('tbl-1','a','Masa 1',4,0,0,1,0),('tbl-2','a','Masa 2',4,0,0,2,0),('tbl-3','a','Masa 3',6,0,0,3,0),('tbl-4','a','Masa 4',4,0,0,4,0),('tbl-5','a','Masa 5',4,0,0,5,0),('tbl-6','a','Masa 6',6,0,0,6,0),('tbl-7','a','Masa 7',4,0,0,7,0),('tbl-8','a','Masa 8',4,0,0,8,0),('tbl-9','a','Masa 9',6,0,0,9,0),('tbl-10','a','Masa 10',4,0,0,10,0),('tbl-11','a','Masa 11',4,0,0,11,0),('tbl-12','a','Masa 12',6,0,0,12,0),('tbl-qa','a','Masa 13',4,0,0,13,0)`);db.close();
core=start();await core.ready;
const key=()=>({idempotencyKey:randomUUID()});
const terminal=must(await core.call('cashAccounts.list',{})).currentTerminalId;
must(await core.call('cashAccounts.save',{name:'Kassa',kind:'till',terminalId:terminal,objectId:''},key()));
must(await core.call('business.call',{action:'sale.open'},key()));
const source=fs.readFileSync(process.env.PS_PAYMENT_SOURCE||root+'/index-DAmHwBc4.js','utf8');
let pre=source.slice(0,source.indexOf('const container = document.getElementById("root");'));const tail=source.slice(source.indexOf('function usePsCatalogRefresh('));if(!pre.includes('function usePsCatalogRefresh('))pre+='\n'+tail;
const ast=ts.createSourceFile('ui.js',source,99,true);for(const n of ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.getStart(ast)>source.indexOf('const container = document.getElementById(\"root\");'))){if(!pre.includes('function '+n.name.text+'('))pre+='\n'+n.getText(ast);}
pre=pre.replace('jsxRuntimeExports.jsx(PsGate, {})','psH(QA)');
const fixture=pre+`\nwindow.qaAuthStore=useAuthStore;window.qaI18n=useI18n;window.qaText=typeof psText==='function'?psText:null;window.qaAdminText=psAdminText;window.qaTemplate=typeof psTemplate==='function'?psTemplate:null;window.qaStable={printerKind:psPrinterKind,printerRoles:psPrinterRoles,area:_psArea};\nuseAuthStore.setState({session:{userId:'usr-admin',role:'administrator',authenticated:true,permissions:['inventory.view','inventory.manage','catalog.manage','recipes.manage','settings.manage','settings.view','cash.manage','cash.accounts','tables.layout','salary.manage','users.manage','roles.manage','order.create','order.send','order.void','order.discount','payment.take','payment.split','payment.refund','reports.view','reports.x','reports.z','delivery.manage','delivery.view','businessDay.close','shift.manage','printing.manage','audit.view','customers.view','customers.manage']},ready:true});const qp=new URLSearchParams(location.search);const PAGES={staff:()=>AdminStaffPage,order:()=>PsOriginalOrderPage,floor:()=>TablesPage,payment:()=>PaymentPage,reports:()=>AdminReportsPage,settings:()=>SettingsPage,operations:()=>OperationsPage,support:()=>SupportPage,dashboard:()=>DashboardPage,hub:()=>AdminHubPage};function QA(){return psH(PAGES[qp.get('page')]());}clientExports.createRoot(document.getElementById('root')).render(psH(HashRouter,null,psH(Routes,null,psH(Route,{path:qp.get('route')||'*',element:psH(AppShell)}))));`;
const preload=`(()=>{const fakeElectron={contextBridge:{exposeInMainWorld:(k,v)=>{window[k]=v}},ipcRenderer:{invoke:(ch,req)=>ch==='pos:invoke'?window.coreCall(req.method,req.payload??{},req.options??{}):Promise.resolve({success:false,error:{code:'E_QA',message:'not in this test: '+ch}}),on(){},removeListener(){},removeAllListeners(){},send(){}},webFrame:{setZoomFactor(){},setVisualZoomLevelLimits(){}}};const require=n=>{if(n==='electron')return fakeElectron;throw Error('preload require '+n)};const exports={},module={exports};\n${fs.readFileSync(root+'/out/preload/index.js','utf8')}\n})();`;
const IMG=root+'/../website/public/assets/qr-menu/';const server=http.createServer((req,res)=>{const u=req.url.split('?')[0];if(u.startsWith('/food/')){res.setHeader('content-type','image/webp');return res.end(fs.readFileSync(IMG+path.basename(u)));}if(u==='/qa'){res.setHeader('content-type','text/html');return res.end(`<html lang="az"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/system.css"><link rel="stylesheet" href="/language.css"><link rel="stylesheet" href="/staff.css"><link rel="stylesheet" href="/payment.css"><style>html,body,#root{margin:0;height:100%}</style></head><body><div id="root"></div><script src="/possistem-i18n.js"></script><script src="/preload.js"></script><script type="module" src="/assets/qa.js"></script></body></html>`)}if(u==='/preload.js'){res.setHeader('content-type','text/javascript');return res.end(preload)}if(u==='/assets/qa.js'){res.setHeader('content-type','text/javascript');return res.end(fixture)}const f=u==='/payment.css'?root+'/possistem-payment.css':u==='/staff.css'?root+'/possistem-staff.css':u==='/possistem-i18n.js'?root+'/possistem-i18n.js':u==='/language.css'?root+'/possistem-language.css':u==='/base.css'?root+'/packaged-renderer/assets/index-DFpMFaZu.css':u==='/system.css'?root+'/possistem-system.css':root+'/packaged-renderer'+u;if(fs.existsSync(f)&&fs.statSync(f).isFile()){res.setHeader('content-type',f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream');return res.end(fs.readFileSync(f))}res.statusCode=404;res.end()});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const b=await chromium.launch({executablePath:'/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',headless:true,args:['--no-sandbox']});
const errors=[],calls=[];let unknownOrder='';
const p=await b.newPage({viewport:{width:1536,height:816}});p.on('pageerror',e=>errors.push(e.message));
await p.exposeFunction('coreCall',async(method,payload,options)=>{
 calls.push({method,payload,options});const result=await core.call(method,payload,options);
 if(method==='payments.list'&&payload.orderId===unknownOrder&&result.success)result.data={...result.data,payments:[...result.data.payments,{id:'qa-unknown',method:'card',status:'created',amountMinor:1000,tipMinor:0}],unresolvedCount:1};
 return result;
});
const category=must(await core.call('catalog.upsertCategory',{nameAz:'Yeməklər',nameEn:'Food',nameTr:'Yemekler',sortOrder:1},key()));
const categoryId=category.id??category.category?.id;
const product=must(await core.call('catalog.upsertProduct',{nameAz:'Pizza',nameEn:'Pizza',nameTr:'Pizza',priceMinor:2000,categoryId,station:'kitchen',course:'main',active:true},key()));
const productId=product.id??product.product?.id;
const makeOrder=async(tableId)=>{const result=must(await core.call('orders.create',{tableId,guestCount:1},key()));const id=result.id??result.order?.id;must(await core.call('orders.addItem',{orderId:id,productId,quantity:1,modifiers:[]},key()));must(await core.call('orders.submit',{orderId:id},key()));return id;};
const orderId=await makeOrder('tbl-1');
const base=`http://127.0.0.1:${server.address().port}/qa?page=payment&route=${encodeURIComponent('/payments/:orderId')}#/payments/`;
try{
 await p.goto(base+orderId);
 if(process.env.PS_PAYMENT_SOURCE){
  await p.getByRole('button',{name:/Dəyiş/}).first().waitFor();await p.screenshot({path:out+'/before-desktop.png'});
 }else{
  await p.locator('.pm-payment').waitFor();await p.screenshot({path:out+'/after-desktop.png'});
  const total=p.locator('#pm-pay-total'),apply=p.locator('[data-payment-action="total"]'),pay=p.locator('[data-payment-action="pay"]');
  const actual=async id=>must(await core.call('orders.get',{orderId:id}));
  const edit=async value=>{await total.fill(value);await apply.click();await p.waitForFunction(value=>document.querySelector('.pm-pay-due strong')?.textContent.includes(Number(value).toFixed(2)),value);};
  assert.equal(await p.getByText('Bəxşiş',{exact:true}).count(),0);
  assert.equal(await p.getByText('Timeout simulyasiyası',{exact:true}).count(),0);
  assert.equal(await p.locator('.pm-pay-deposit').count(),0,'deposit form is outside the main checkout');
  await total.fill('25');assert.ok(await pay.isDisabled(),'unapplied total cannot be paid');await apply.click();
  await p.waitForFunction(()=>document.querySelector('.pm-pay-due strong')?.textContent.includes('25.00'));
  assert.equal((await actual(orderId)).totalMinor,2500);
  await p.screenshot({path:out+'/total-20-to-25.png'});
  await p.locator('[data-payment-field="tendered"]').fill('30');
  assert.match(await p.locator('.pm-pay-change').innerText(),/5.00/);
  const balanceBefore=must(await core.call('cashAccounts.list',{})).accounts.find(a=>a.kind==='till').balanceMinor;
  await p.evaluate(()=>{const button=document.querySelector('[data-payment-action="pay"]');button.click();button.click();});
  await p.waitForFunction(()=>!document.querySelector('.pm-payment'));
  const settled=must(await core.call('payments.list',{orderId})).payments.filter(payment=>payment.status==='approved');
  assert.equal(settled.length,1,'repeat click cannot duplicate payment');assert.equal(settled[0].amountMinor,2500);assert.equal(settled[0].tipMinor,0);assert.equal(settled[0].changeMinor,500);
  assert.equal((await actual(orderId)).paidMinor,2500);assert.equal((await actual(orderId)).totalMinor,2500);
  assert.equal(must(await core.call('cashAccounts.list',{})).accounts.find(a=>a.kind==='till').balanceMinor-balanceBefore,2500);
  const receipt=must(await core.call('receipts.preview',{orderId,kind:'customer_receipt'}));assert.match(receipt.html,/25[.,]00/,'receipt uses the edited total');
  console.log('PASS cash: total 20→25, cash 30, change 5, one payment and +25 till balance.');
  const discountOrder=await makeOrder('tbl-2');await p.goto(base+discountOrder);await total.waitFor();
  await edit('18');assert.equal((await actual(discountOrder)).totalMinor,1800);assert.equal((await actual(discountOrder)).discountMinor,200);
  await edit('22');assert.equal((await actual(discountOrder)).totalMinor,2200);
  await p.locator('[data-payment-field="tendered"]').fill('1');assert.ok(await pay.isDisabled(),'short cash is blocked');
  await p.locator('[data-payment-method="card"]').click();assert.equal(await p.locator('[data-payment-field="tendered"]').count(),0);
  await p.screenshot({path:out+'/card-selected.png'});
  const splitOrder=await makeOrder('tbl-3');await p.goto(base+splitOrder);await total.waitFor();
  assert.equal(await p.locator('[data-payment-method="cash"]').getAttribute('aria-pressed'),'true','new order starts with fresh tender state');
  assert.equal(await p.locator('.pm-pay-status').count(),0,'old bank status does not carry to another order');
  await p.locator('[data-payment-action="split"]').click();
  await p.getByRole('dialog').getByRole('button',{name:'Böl',exact:true}).click();
  await p.locator('.pm-pay-split-parts button').first().waitFor();assert.equal(await p.locator('.pm-pay-split-parts button').count(),2);
  await p.locator('.pm-pay-split-parts button').first().click();
  await p.waitForFunction(()=>document.querySelector('.pm-pay-due strong')?.textContent.includes('10.00'));
  await pay.click();await p.waitForFunction(()=>document.querySelectorAll('.pm-pay-split-parts button:disabled').length===1);
  assert.equal((await actual(splitOrder)).paidMinor,1000);assert.equal(must(await core.call('payments.list',{orderId:splitOrder})).outstandingMinor,1000);
  assert.equal(must(await core.call('payments.list',{orderId:splitOrder})).payments.find(payment=>payment.status==='approved').amountMinor,1000,'selected split stays at its own amount after refresh');
  const depositOrder=await makeOrder('tbl-4');await p.goto(base+depositOrder);await total.waitFor();
  await p.locator('[data-payment-action="deposit"]').click();
  const dialog=p.getByRole('dialog');await dialog.getByLabel('Alınan məbləğ (₼)').fill('10');
  assert.ok(await dialog.getByRole('button',{name:'Depoziti qeydə al',exact:true}).isDisabled());
  await dialog.getByRole('checkbox',{name:'Məbləği müştəridən aldım'}).check();await dialog.getByRole('button',{name:'Depoziti qeydə al',exact:true}).click();
  await dialog.getByText(/Əvvəlcədən alınıb/).waitFor();await p.waitForFunction(()=>!document.querySelector('.pm-pay-dialog .ps-dialog-top button')?.disabled);await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  assert.equal((await actual(depositOrder)).prepaidDepositMinor,1000);assert.equal((await actual(depositOrder)).paidMinor,1000);
  await total.fill('5');await apply.click();await p.locator('.pm-pay-field-error').filter({hasText:'Yeni məbləğ artıq ödəniləndən az ola bilməz'}).waitFor();
  assert.equal((await actual(depositOrder)).totalMinor,2000,'cannot lower total below money already paid');
  await total.fill('20.00');await p.locator('[data-payment-action="history"]').click();await p.getByRole('dialog').getByRole('button',{name:'Qaytarma',exact:true}).click();
  await p.getByRole('dialog').getByRole('textbox').first().waitFor();await p.keyboard.press('Escape');
  await p.locator('[data-payment-action="mixed"]').click();await p.getByRole('dialog').getByRole('button',{name:'Qarışıq ödə',exact:true}).waitFor();await p.keyboard.press('Escape');
  const cardOrder=await makeOrder('tbl-6');await p.goto(base+cardOrder);await total.waitFor();
  await p.locator('[data-payment-method="card"]').click();await pay.click();await p.waitForFunction(()=>!document.querySelector('.pm-payment'));
  const cardPayment=must(await core.call('payments.list',{orderId:cardOrder})).payments.find(payment=>payment.status==='approved');assert.equal(cardPayment.method,'card');assert.equal(cardPayment.amountMinor,2000);assert.equal(cardPayment.tipMinor,0);
  console.log('PASS card: isolated native virtual terminal approved exactly 20, no tip.');
  const legacyOrder=await makeOrder('tbl-5');must(await core.call('orders.setDeposit',{orderId:legacyOrder,depositMinor:30000},key()));await p.goto(base+legacyOrder);await total.waitFor();assert.equal((await actual(legacyOrder)).totalMinor,30000);
  assert.equal((await actual(legacyOrder)).paidMinor,0,'legacy minimum is not treated as prepaid');
  unknownOrder=legacyOrder;await p.reload();await p.locator('.pm-pay-warning').waitFor();
  assert.ok(await pay.isDisabled());assert.ok(await p.locator('[data-payment-action="mixed"]').isDisabled());assert.ok(await total.isDisabled());assert.ok(await p.locator('.pm-pay-qr button').isDisabled());
  assert.equal((await actual(legacyOrder)).paidMinor,0,'verification state never creates another payment');
  unknownOrder='';await p.reload();await total.waitFor();
  for(const [width,height,lang]of [[1536,816,'az'],[1366,735,'az'],[1366,685,'az'],[1366,735,'de'],[768,1024,'az'],[390,844,'az'],[390,844,'ar']]){
    await p.setViewportSize({width,height});await p.evaluate(id=>qaI18n.getState().setLang(id),lang);await p.waitForTimeout(150);
    const bounds=await p.locator('.pm-payment').evaluate(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,scroll:e.scrollHeight,client:e.clientHeight,page:document.documentElement.scrollWidth,width:innerWidth}));
    const button=await pay.boundingBox();console.log('LAYOUT',width,height,lang,bounds,'pay bottom',button.y+button.height);
    assert.ok(bounds.left>=0&&bounds.right<=width+2&&bounds.page<=width+2);
    if(width>900){assert.ok(bounds.scroll<=bounds.client+2,'desktop checkout fits without page scrolling');assert.ok(button.y+button.height<=height,'pay button stays visible');}
    await p.screenshot({path:out+`/payment-${width}-${height}-${lang}.png`,fullPage:true});
  }
  console.log('PASS: total edits, payment/change/till consistency, idempotency, split payment, deposits, below-paid validation, refund/mixed dialogs, four screen widths and localization.');
 }
 assert.deepEqual(errors,[]);
}catch(e){await p.screenshot({path:out+'/failure.png',fullPage:true});console.log('FAIL UI',(await p.locator('body').innerText()).slice(-2000));throw e;}
finally{await p.close();await b.close();await new Promise(r=>server.close(r));await core.stop();}
