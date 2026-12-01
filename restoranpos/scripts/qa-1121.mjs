


// QA for apply-restaurant-1121 on the real core (Wine): merged cart lines with +/- after send, the cart never hides
// lines, the editable payment total (up and down), and the Russian language.  node scripts/qa-1121.mjs [out-dir]
import {execFileSync,spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {fileURLToPath} from 'node:url';import {chromium} from 'playwright';import ts from 'typescript';import {screencast} from './lib/screencast.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),phase='after',out=path.resolve(process.argv[2]||'/tmp/qa1121');fs.mkdirSync(out,{recursive:true});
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
const source=phase==='before'?execFileSync('git',['show','00ee954:restoranpos/index-DAmHwBc4.js'],{maxBuffer:30e6,encoding:'utf8'}):fs.readFileSync(root+'/index-DAmHwBc4.js','utf8');
let pre=source.slice(0,source.indexOf('const container = document.getElementById("root");'));const tail=source.slice(source.indexOf('function usePsCatalogRefresh('));if(!pre.includes('function usePsCatalogRefresh('))pre+='\n'+tail;
const ast=ts.createSourceFile('ui.js',source,99,true);for(const n of ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.getStart(ast)>source.indexOf('const container = document.getElementById(\"root\");'))){if(!pre.includes('function '+n.name.text+'('))pre+='\n'+n.getText(ast);}
pre=pre.replace('jsxRuntimeExports.jsx(PsGate, {})','psH(QA)');
const fixture=pre+`\nuseAuthStore.setState({session:{userId:'usr-admin',role:'administrator',authenticated:true,permissions:['inventory.view','inventory.manage','catalog.manage','recipes.manage','settings.manage','settings.view','cash.manage','cash.accounts','tables.layout','salary.manage','users.manage','order.create','order.send','order.void','order.discount','payment.take','payment.refund','reports.view','reports.x','reports.z','delivery.manage','delivery.view','businessDay.close','shift.manage','printing.manage','audit.view','customers.view','customers.manage']},ready:true});const qp=new URLSearchParams(location.search);const PAGES={order:()=>PsOriginalOrderPage,floor:()=>TablesPage,payment:()=>PaymentPage,reports:()=>AdminReportsPage,settings:()=>SettingsPage,operations:()=>OperationsPage,support:()=>SupportPage,dashboard:()=>DashboardPage,hub:()=>AdminHubPage};function QA(){return psH(PAGES[qp.get('page')]());}clientExports.createRoot(document.getElementById('root')).render(psH(HashRouter,null,psH(Routes,null,psH(Route,{path:qp.get('route')||'*',element:psH(AppShell)}))));`;
const preload=`(()=>{const fakeElectron={contextBridge:{exposeInMainWorld:(k,v)=>{window[k]=v}},ipcRenderer:{invoke:(ch,req)=>ch==='pos:invoke'?window.coreCall(req.method,req.payload??{},req.options??{}):Promise.resolve({success:false,error:{code:'E_QA',message:'not in this test: '+ch}}),on(){},removeListener(){},removeAllListeners(){},send(){}},webFrame:{setZoomFactor(){},setVisualZoomLevelLimits(){}}};const require=n=>{if(n==='electron')return fakeElectron;throw Error('preload require '+n)};const exports={},module={exports};\n${fs.readFileSync(root+'/out/preload/index.js','utf8')}\n})();`;
const IMG=root+'/../website/public/assets/qr-menu/';const server=http.createServer((req,res)=>{const u=req.url.split('?')[0];if(u.startsWith('/food/')){res.setHeader('content-type','image/webp');return res.end(fs.readFileSync(IMG+path.basename(u)));}if(u==='/qa'){res.setHeader('content-type','text/html');return res.end(`<html lang="az"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/system.css"><style>html,body,#root{margin:0;height:100%}</style></head><body><div id="root"></div><script src="/preload.js"></script><script type="module" src="/assets/qa.js"></script></body></html>`)}if(u==='/preload.js'){res.setHeader('content-type','text/javascript');return res.end(preload)}if(u==='/assets/qa.js'){res.setHeader('content-type','text/javascript');return res.end(fixture)}const f=u==='/base.css'?root+'/packaged-renderer/assets/index-DFpMFaZu.css':u==='/system.css'?root+'/possistem-system.css':root+'/packaged-renderer'+u;if(fs.existsSync(f)&&fs.statSync(f).isFile()){res.setHeader('content-type',f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'application/octet-stream');return res.end(fs.readFileSync(f))}res.statusCode=404;res.end()});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const b=await chromium.launch({executablePath:'/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',headless:true,args:['--no-sandbox']});
let failNext='';const qrCalls=[];let merchant=null;const qrPay=(m,x)=>{qrCalls.push([m,x]);if(m==='qr.payments.merchant')return{success:true,data:{globallyEnabled:true,merchant,ready:{available:!!merchant?.active,reason:merchant?null:'Parametrlər → QR ödəniş bölməsində restoranın Epoint açarlarını daxil edin.'}}};if(m==='qr.payments.saveMerchant'){merchant={publicKey:x.publicKey,active:x.active,verified:true,callbackUrl:'https://possistem.az/pos/api/billing/table/epoint/callback/m-1'};return{success:true,data:{id:'m-1',callbackUrl:merchant.callbackUrl}}}return{success:false,error:{message:'qa'}}};
const RIPPLE=`addEventListener('pointerdown',e=>{const d=document.createElement('div');d.style.cssText='position:fixed;z-index:99999;pointer-events:none;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(25,88,174,.35);border:3px solid rgba(25,88,174,.8);left:'+e.clientX+'px;top:'+e.clientY+'px;transition:transform .45s ease,opacity .45s ease';document.body.appendChild(d);requestAnimationFrame(()=>{d.style.transform='scale(1.6)';d.style.opacity='0'});setTimeout(()=>d.remove(),600)},true);`;const ctx=await b.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:2,});await ctx.addInitScript({path:root+'/possistem-i18n.js'});await ctx.addInitScript(RIPPLE);const open=async(query,hash)=>{const p=await ctx.newPage();p.setDefaultTimeout(8000);p.errors=[];p.on('pageerror',e=>{p.errors.push(e.message);console.log('PAGEERROR',e.message.slice(0,300))});p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,300))});await p.exposeFunction('coreCall',(m,x,o)=>{if(m==='print.xprinterDiscover')return new Promise(r=>setTimeout(()=>r({success:true,data:{firewall:true,adapters:[{name:'Ethernet',ip:'192.168.1.20',mask:'255.255.255.0',gateway:'192.168.1.1'}],devices:[{mac:'00:1B:82:4A:3C:7E',ip:'192.168.1.87',mask:'255.255.255.0',gateway:'192.168.1.1',dhcp:false}]}}),1400));if(m.startsWith('qr.payments.'))return qrPay(m,x);if(failNext&&m==='catalog.upsertProduct'&&x.id===failNext){failNext='';return {success:false,error:{message:'Sınaq: bir məhsul saxlanılmadı'}};}return core.call(m,x,o)});await p.goto(`http://127.0.0.1:${server.address().port}/qa?${query}#/${hash}`);await p.waitForTimeout(1200);return p};
try{
 const cats={};for(const [i,n] of ['Fast food','Əsas yeməklər','İçkilər','Desertlər'].entries()){const c=must(await core.call('catalog.upsertCategory',{nameAz:n,nameTr:n,nameEn:n,sortOrder:i+1},key()));cats[n]=c.id??c.category?.id;}
 const add=async(cat,nameAz,priceMinor,img,sort)=>{const m=must(await core.call('catalog.upsertProduct',{nameAz,nameTr:nameAz,nameEn:nameAz,priceMinor,categoryId:cats[cat],image:img.startsWith('itm-')?'builtin:'+img:'/food/'+img+'.webp',station:'kitchen',course:'main',active:true,sortOrder:sort},key()));return m.id??m.product?.id;};
 let n=0;for(const [c,name,price,img] of [['Fast food','Burger',900,'itm-ff-02'],['Fast food','Toyuq burger',850,'itm-ff-03'],['Fast food','Şaurma',600,'itm-ff-05'],['Fast food','Hot-doq',500,'itm-ff-06'],['Fast food','Naggets',700,'itm-ff-04'],['Fast food','Klub sendviç',750,'itm-ff-01'],
  ['Əsas yeməklər','Tikə kabab',1400,'grill'],['Əsas yeməklər','Pizza Marqarita',1200,'pizza'],['Əsas yeməklər','Pasta',1000,'pasta'],['Əsas yeməklər','Saç qovurma',1600,'itm-et-05'],['Əsas yeməklər','Sezar salatı',750,'salad'],['Əsas yeməklər','Menemen',650,'itm-im-01'],
  ['İçkilər','Çay',200,'itm-ii-01'],['İçkilər','Qəhvə',350,'itm-ii-11'],['İçkilər','Kapuçino',450,'itm-ii-12'],['Desertlər','Şokoladlı desert',550,'dessert'],['Desertlər','Meyvə boşqabı',1200,'itm-my-01']])await add(c,name,price,img,++n);
 const prods=must(await core.call('catalog.products',{categoryId:cats['Əsas yeməklər']})).products;const kabab=prods.find(x=>x.nameAz==='Tikə kabab').id;
 must(await core.call('catalog.setPortions',{productId:kabab,halfPriceMinor:800},key()));
 const only=(process.argv.find(a=>a.startsWith('only='))||'').slice(5).split(',').filter(Boolean),want=n=>!only.length||only.includes(n);
 const menu={};for(const c of Object.values(cats))for(const pr of must(await core.call('catalog.products',{categoryId:c})).products)menu[pr.nameAz]=pr.id;
 const openOrder=async(tableId,names,send=true)=>{const o=must(await core.call('orders.create',{tableId,guestCount:2},key()));const id=o.id??o.order?.id;for(const n of names)must(await core.call('orders.addItem',{orderId:id,productId:menu[n],quantity:1,modifiers:[]},key()));if(send){const r=await core.call('orders.submit',{orderId:id},key());if(!r.success)console.log('submit:',r.error?.message);}return id;};
 const o2=await openOrder('tbl-2',['Burger','Şaurma','Çay']);await openOrder('tbl-4',['Pizza Marqarita','Kapuçino']);await openOrder('tbl-7',['Saç qovurma','Sezar salatı','Çay','Çay']);await openOrder('tbl-9',['Toyuq burger','Qəhvə'],false);
 for(const [name,phone] of [['Elvin','050 555 12 12'],['Rəşad','055 444 23 23']]){const r=await core.call('couriers.save',{name,phone},key());if(!r.success)console.log('courier:',r.error?.message);}
 for(const d of [{address:'Nizami küç. 45, mənzil 12',customerName:'Tural',phone:'050 211 34 56'},{address:'28 May küç. 7',customerName:'Kamran',phone:'055 678 90 12'}]){const r=await core.call('delivery.start',d,key());console.log('delivery.start',r.success?JSON.stringify(r.data).slice(0,160):r.error?.message);}

 const shot=async(p,n)=>{await p.screenshot({path:`${out}/qa1121-${n}.png`});};
 const lines=async()=>{const o=must(await core.call('orders.get',{orderId:o7}));return (o.items||[]).filter(i=>i.status!=='voided').map(i=>i.name+'×'+i.quantity+':'+i.status).join(', ');};
 const tbl7=must(await core.call('tables.get',{tableId:'tbl-7'}));const o7=tbl7.orderId;
 // 1. Cart: a sent dish shows once; + adds a new round to the same line; nothing is hidden.
 {const p=await open('page=order&route='+encodeURIComponent('/orders/:tableId'),'orders/tbl-7');await p.waitForTimeout(2500);
  const rows=async()=>p.locator('[data-ps-line]').count();
  console.log('T1 rows before',await rows(),'|',await lines());
  const cay=p.locator('[data-ps-line]').filter({hasText:'Çay'});assert.equal(await cay.count(),1,'two Çay lines show as one');
  assert.match(await cay.innerText(),/\n2\n|×2| 2 /,'Çay quantity 2');
  await cay.getByRole('button',{name:'Bir ədəd artır'}).click();await p.waitForTimeout(1500);
  console.log('T1 after +',await lines());
  assert.equal(await p.locator('[data-ps-line]').filter({hasText:'Çay'}).count(),1,'still one Çay line');
  assert.match(await p.locator('[data-ps-line]').filter({hasText:'Çay'}).innerText(),/2 göndərilib · 1 yeni/);
  // tap Çay in the menu: merges into the same line, others stay visible
  await p.getByRole('button',{name:'İçkilər'}).first().click();await p.waitForTimeout(900);await p.getByRole('button',{name:/^Çay/}).first().click();await p.waitForTimeout(1500);
  assert.equal(await p.locator('[data-ps-line]').filter({hasText:'Çay'}).count(),1,'menu tap merges');
  assert.ok(await p.locator('[data-ps-line]').filter({hasText:'Saç qovurma'}).isVisible(),'other dishes stay visible');
  assert.equal(await rows(),3,'three dish lines');
  await shot(p,'cart-merged');
  // − on the new units removes them before touching what the kitchen has
  await p.locator('[data-ps-line]').filter({hasText:'Çay'}).getByRole('button',{name:'Bir ədəd azalt'}).click();await p.waitForTimeout(1200);
  console.log('T1 after -',await lines());
  // send the new round; then − on a sent dish voids one with a reason
  await p.getByRole('button',{name:'Mətbəxə göndər'}).click();await p.waitForTimeout(1800);
  console.log('T1 after send',await lines());
  await p.locator('[data-ps-line]').filter({hasText:'Sezar'}).getByRole('button',{name:'Bir ədəd azalt'}).click();await p.waitForTimeout(500);
  await p.locator('input').last().fill('qonaq imtina etdi');await p.keyboard.press('Enter');await p.waitForTimeout(1500);
  console.log('T1 after void',await lines());
  assert.ok(!(await lines()).includes('Sezar'),'Sezar voided');
  // many lines: the list scrolls instead of paging
  for(const n of ['Burger','Şaurma','Hot-doq','Pasta','Qəhvə','Kapuçino']){const r=await core.call('orders.addItem',{orderId:o7,productId:menu[n],quantity:1},key());assert.equal(r.success,true,n);}
  await p.reload();await p.waitForTimeout(2500);
  const total=await rows();const scroll=await p.locator('.ps-cart-scroll').evaluate(e=>({h:e.scrollHeight,c:e.clientHeight,ov:getComputedStyle(e).overflowY}));
  console.log('T1 rows',total,'scroll',JSON.stringify(scroll));assert.ok(total>=8);assert.equal(scroll.ov,'auto');
  await p.getByRole('button',{name:'İçkilər'}).first().click();await p.waitForTimeout(900);await p.getByRole('button',{name:/^Qəhvə/}).first().click();await p.waitForTimeout(1500);
  assert.equal(await rows(),total,'adding Qəhvə again merges, no new row');
  await shot(p,'cart-long');console.log('T1 errors',p.errors);assert.deepEqual(p.errors,[]);await p.close();}
 // 2. Payment total: 34 → up and down.
 {const pay=must(await core.call('payments.list',{orderId:o7}));const before=must(await core.call('orders.get',{orderId:o7})).totalMinor;
  const p=await open('page=payment&route='+encodeURIComponent('/payments/:orderId'),'payments/'+o7);await p.waitForTimeout(2000);
  const up=before+600;
  await p.getByRole('button',{name:/Dəyiş/}).first().click();await p.waitForTimeout(400);await p.getByRole('dialog').locator('input').fill((up/100).toFixed(2));await p.keyboard.press('Enter');await p.waitForTimeout(1800);
  let o=must(await core.call('orders.get',{orderId:o7}));console.log('T2 up',before,'->',o.totalMinor,'min',o.minimumTableMinor);assert.equal(o.totalMinor,up);
  await shot(p,'total-up');
  const down=before-500;
  await p.getByRole('button',{name:/Dəyiş/}).first().click();await p.waitForTimeout(400);await p.getByRole('dialog').locator('input').fill((down/100).toFixed(2));await p.keyboard.press('Enter');await p.waitForTimeout(1800);
  o=must(await core.call('orders.get',{orderId:o7}));console.log('T2 down ->',o.totalMinor,'discount',o.discountMinor,'deposit',o.depositMinor);assert.ok(Math.abs(o.totalMinor-down)<=1,'down to target');
  await shot(p,'total-down');console.log('T2 errors',p.errors);assert.deepEqual(p.errors,[]);await p.close();}
 // 3. Russian: dictionary, admin texts and the cart in Russian.
 {const p=await open('page=order&route='+encodeURIComponent('/orders/:tableId'),'orders/tbl-4');await p.evaluate(()=>localStorage.setItem('pos.lang','ru'));await p.reload();await p.waitForTimeout(2500);
  const txt=await p.locator('body').innerText();console.log('T3 ru has Корзина',txt.includes('Корзина'),'Отправить на кухню',txt.includes('Отправить на кухню'),'Активный заказ',txt.toLowerCase().includes('активный заказ'));
  assert.ok(txt.includes('Корзина')&&txt.includes('Отправить на кухню')&&txt.toLowerCase().includes('активный заказ'));
  await shot(p,'ru-order');await p.evaluate(()=>localStorage.setItem('pos.lang','az'));console.log('T3 errors',p.errors);assert.deepEqual(p.errors,[]);await p.close();}

 // 4. German: dictionary, hardcoded texts via the DOM translator, settings list of 32 languages; Arabic is RTL.
 {const p=await open('page=order&route='+encodeURIComponent('/orders/:tableId'),'orders/tbl-4');await p.evaluate(()=>localStorage.setItem('pos.lang','de'));await p.reload();await p.waitForTimeout(2500);
  const txt=await p.locator('body').innerText();console.log('T4 de Warenkorb',txt.includes('Warenkorb'),'An die Küche senden',txt.includes('An die Küche senden'));
  assert.ok(txt.includes('Warenkorb')&&txt.includes('An die Küche senden'));await shot(p,'de-order');
  await p.evaluate(()=>localStorage.setItem('pos.lang','ar'));await p.reload();await p.waitForTimeout(2000);
  console.log('T4 ar dir',await p.evaluate(()=>document.documentElement.dir));assert.equal(await p.evaluate(()=>document.documentElement.dir),'rtl');await shot(p,'ar-order');
  await p.evaluate(()=>localStorage.setItem('pos.lang','az'));console.log('T4 errors',p.errors);assert.deepEqual(p.errors,[]);await p.close();}
 {const p=await open('page=settings','settings?section=screen');await p.waitForTimeout(2500);const n=await p.getByRole('button',{name:'Русский'}).count();console.log('T4 settings has Русский',n, 'Deutsch',await p.getByRole('button',{name:'Deutsch'}).count(),'中文',await p.getByRole('button',{name:'中文'}).count());await shot(p,'settings-langs');await p.close();}
 console.log('QA 1121: PASS');
}finally{await ctx.close();await b.close();server.close();await core.stop();fs.rmSync(dir,{recursive:true,force:true});}
console.log('screens:',out);
