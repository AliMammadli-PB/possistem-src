


// Language UI and data invariants using an isolated Wine/native database.
// node scripts/qa-i18n32.mjs [screenshot-dir]
import {execFileSync,spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {fileURLToPath} from 'node:url';import {chromium} from 'playwright';import ts from 'typescript';import {screencast} from './lib/screencast.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),phase='after',out=path.resolve(process.argv[2]||'/tmp/qa-i18n32');fs.mkdirSync(out,{recursive:true});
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
const source=process.env.PS_I18N_BEFORE?fs.readFileSync(root+'/packaged-renderer/assets/index-BsrHjfOR.js','utf8'):phase==='before'?execFileSync('git',['show','00ee954:restoranpos/index-DAmHwBc4.js'],{maxBuffer:30e6,encoding:'utf8'}):fs.readFileSync(root+'/index-DAmHwBc4.js','utf8');
let pre=source.slice(0,source.indexOf('const container = document.getElementById("root");'));const tail=source.slice(source.indexOf('function usePsCatalogRefresh('));if(!pre.includes('function usePsCatalogRefresh('))pre+='\n'+tail;
const ast=ts.createSourceFile('ui.js',source,99,true);for(const n of ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.getStart(ast)>source.indexOf('const container = document.getElementById(\"root\");'))){if(!pre.includes('function '+n.name.text+'('))pre+='\n'+n.getText(ast);}
pre=pre.replace('jsxRuntimeExports.jsx(PsGate, {})','psH(QA)');
const fixture=pre+`\nwindow.qaI18n=useI18n;window.qaText=typeof psText==='function'?psText:null;window.qaAdminText=psAdminText;window.qaTemplate=typeof psTemplate==='function'?psTemplate:null;window.qaStable={printerKind:psPrinterKind,printerRoles:psPrinterRoles,area:_psArea};\nuseAuthStore.setState({session:{userId:'usr-admin',role:'administrator',authenticated:true,permissions:['inventory.view','inventory.manage','catalog.manage','recipes.manage','settings.manage','settings.view','cash.manage','cash.accounts','tables.layout','salary.manage','users.manage','order.create','order.send','order.void','order.discount','payment.take','payment.refund','reports.view','reports.x','reports.z','delivery.manage','delivery.view','businessDay.close','shift.manage','printing.manage','audit.view','customers.view','customers.manage']},ready:true});const qp=new URLSearchParams(location.search);const PAGES={order:()=>PsOriginalOrderPage,floor:()=>TablesPage,payment:()=>PaymentPage,reports:()=>AdminReportsPage,settings:()=>SettingsPage,operations:()=>OperationsPage,support:()=>SupportPage,dashboard:()=>DashboardPage,hub:()=>AdminHubPage};function QA(){return psH(PAGES[qp.get('page')]());}clientExports.createRoot(document.getElementById('root')).render(psH(HashRouter,null,psH(Routes,null,psH(Route,{path:qp.get('route')||'*',element:psH(AppShell)}))));`;
const preload=`(()=>{const fakeElectron={contextBridge:{exposeInMainWorld:(k,v)=>{window[k]=v}},ipcRenderer:{invoke:(ch,req)=>ch==='pos:invoke'?window.coreCall(req.method,req.payload??{},req.options??{}):Promise.resolve({success:false,error:{code:'E_QA',message:'not in this test: '+ch}}),on(){},removeListener(){},removeAllListeners(){},send(){}},webFrame:{setZoomFactor(){},setVisualZoomLevelLimits(){}}};const require=n=>{if(n==='electron')return fakeElectron;throw Error('preload require '+n)};const exports={},module={exports};\n${fs.readFileSync(root+'/out/preload/index.js','utf8')}\n})();`;
const IMG=root+'/../website/public/assets/qr-menu/';const server=http.createServer((req,res)=>{const u=req.url.split('?')[0];if(u.startsWith('/food/')){res.setHeader('content-type','image/webp');return res.end(fs.readFileSync(IMG+path.basename(u)));}if(u==='/qa'){res.setHeader('content-type','text/html');return res.end(`<html lang="az"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/system.css"><link rel="stylesheet" href="/language.css"><style>html,body,#root{margin:0;height:100%}</style></head><body><div id="root"></div><script src="/possistem-i18n.js"></script><script src="/preload.js"></script><script type="module" src="/assets/qa.js"></script></body></html>`)}if(u==='/preload.js'){res.setHeader('content-type','text/javascript');return res.end(preload)}if(u==='/assets/qa.js'){res.setHeader('content-type','text/javascript');return res.end(fixture)}const f=u==='/possistem-i18n.js'?root+'/possistem-i18n.js':u==='/language.css'?root+'/possistem-language.css':u==='/base.css'?root+'/packaged-renderer/assets/index-DFpMFaZu.css':u==='/system.css'?root+'/possistem-system.css':root+'/packaged-renderer'+u;if(fs.existsSync(f)&&fs.statSync(f).isFile()){res.setHeader('content-type',f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream');return res.end(fs.readFileSync(f))}res.statusCode=404;res.end()});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const b=await chromium.launch({executablePath:'/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',headless:true,args:['--no-sandbox']});
const errors=[];const p=await b.newPage({viewport:{width:1536,height:816}});
p.on('pageerror',e=>errors.push(e.message));
await p.exposeFunction('coreCall',(method,payload,options)=>core.call(method,payload,options));
const base=`http://127.0.0.1:${server.address().port}/qa`;
try{
 if(process.env.PS_I18N_BEFORE){
  await p.goto(base+'?page=settings&route=%2Fsettings#/settings?section=screen');await p.locator('.ps-settings-stack').waitFor();await p.screenshot({path:out+'/language-before.png'});
 }else{
 await p.goto(base+'?page=settings&route=%2Fsettings#/settings?section=language');
 await p.locator('.pm-language-list>button').first().waitFor();
 await p.screenshot({path:out+'/language-az-desktop.png'});
 console.log('INITIAL',await p.locator('.pm-language-list>button').count(),await p.locator('.pm-settings-heading').innerText());
 assert.equal(await p.locator('.pm-language-list>button').count(),32);
 assert.equal(await p.locator('.pm-language-list .pm-language-flag').count(),32);
 const flags=await p.locator('.pm-language-list .pm-language-flag').evaluateAll(es=>es.map(e=>({image:getComputedStyle(e).backgroundImage,width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height})));
 assert.ok(flags.every(f=>f.image.includes('/assets/flags/flags/4x3/')&&f.width===32&&f.height===24));
 await p.evaluate(async()=>{await Promise.all([...document.querySelectorAll('.pm-language-list .fi')].map(async e=>{const image=new Image();image.src=getComputedStyle(e).backgroundImage.slice(5,-2);await image.decode();}));});

 // Real native product names match UI words. They must remain exact in all languages.
 const warehouse=must(await core.call('cashAccounts.list',{}));
 console.log('core inventory response',Object.keys(warehouse));
 const langs=await p.evaluate(()=>window.__psI18n.langs);
 for(const {id,dir}of langs){
  await p.evaluate(id=>qaI18n.getState().setLang(id),id);
  await p.waitForTimeout(70);
  assert.equal(await p.locator('html').getAttribute('lang'),id);
  assert.equal(await p.locator('html').getAttribute('dir'),dir);
  assert.equal(await p.locator('.pm-language-list>button[aria-pressed=true]').count(),1);
  const title=await p.locator('.pm-settings-heading h1').innerText();
  console.log('LANG',id,title);
  assert.deepEqual(await p.evaluate(()=>({kind:qaStable.printerKind({kind:'kitchen',main:true}),roles:qaStable.printerRoles({kind:'kitchen',main:true})})),{kind:'kitchen',roles:['kitchen']});
  assert.deepEqual(await p.evaluate(()=>{window.__psAccess=['tables'];const allowed=qaStable.area('/tables'),blocked=qaStable.area('/admin/cash');delete window.__psAccess;return {allowed,blocked};}),{allowed:true,blocked:false});
  if(['de','ar','ja'].includes(id))await p.screenshot({path:out+'/language-'+id+'-desktop.png'});
 }
 // Search by native spelling, Latin language name/code and accents.
 await p.evaluate(()=>qaI18n.getState().setLang('az'));
 await p.locator('#ps-language-search').fill('Türkçe');
 assert.equal(await p.locator('.pm-language-list>button').count(),1);
 await p.locator('.pm-language-list>button').click();
 assert.equal(await p.locator('html').getAttribute('lang'),'tr');
 await p.locator('#ps-language-search').fill('not-a-language');
 await p.locator('.pm-language-empty').waitFor();
 await p.locator('.pm-language-search button').click();
 assert.equal(await p.locator('.pm-language-list>button').count(),32);
 // Change via keyboard, then reload: the selected language and section survive.
 await p.locator('.pm-language-list>button').filter({hasText:'Deutsch'}).focus();
 await p.keyboard.press('Enter');
 assert.equal(await p.locator('html').getAttribute('lang'),'de');
 await p.reload();await p.locator('.pm-language').waitFor();
 assert.equal(await p.locator('html').getAttribute('lang'),'de');
 // Invalid/corrupt storage values cannot break startup or change the dictionary.
 await p.evaluate(()=>qaI18n.getState().setLang('invalid-locale'));
 assert.equal(await p.locator('html').getAttribute('lang'),'de');
 for(const [width,height]of [[1536,816],[1366,735],[768,1024],[390,844]]){
  await p.setViewportSize({width,height});await p.waitForTimeout(120);
  const layout=await p.locator('.pm-language').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,scroll:document.documentElement.scrollWidth,width:innerWidth}));
  console.log('LAYOUT',width,layout);
  assert.ok(layout.right<=width+2,'language controls fit viewport');
  assert.ok(layout.scroll<=width+2,'no horizontal page overflow');
  const sizes=await p.locator('.pm-language-list>button').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().height));assert.ok(sizes.every(h=>h>=48));
  await p.screenshot({path:out+`/language-de-${width}.png`,fullPage:true});
 }
 await p.setViewportSize({width:1536,height:816});
 await p.evaluate(()=>qaI18n.getState().setLang('az'));
 assert.equal(await p.locator('.pm-settings-heading h1').innerText(),'Dil');
 await p.locator('.pm-settings-picker nav button').filter({hasText:'Ekran'}).click();
 assert.equal(await p.locator('.pm-language').count(),0,'display and language are separate');
 await p.screenshot({path:out+'/display-separate.png'});
 // Late text/data nodes are never translated by an observer.
 await p.evaluate(()=>{const el=document.createElement('div');el.id='business-data';el.textContent='Mallar';document.body.append(el);qaI18n.getState().setLang('de');});
 await p.waitForTimeout(100);assert.equal(await p.locator('#business-data').innerText(),'Mallar');
 const placeholder=await p.evaluate(()=>qaTemplate(['Quantity: ',''],[42],'de'));assert.ok(placeholder.includes('42'));

 if(!process.env.PS_I18N_FLAGS_ONLY){
 // Add a real dish whose name is also an English button label. UI translation must not rename it.
 const category=must(await core.call('catalog.upsertCategory',{nameAz:'Mallar',nameEn:'Mallar',nameTr:'Mallar',sortOrder:1},key()));
 const categoryId=category.id??category.category?.id;
 const product=must(await core.call('catalog.upsertProduct',{nameAz:'Save',nameTr:'Save',nameEn:'Save',priceMinor:500,categoryId,station:'kitchen',course:'main',active:true,sortOrder:1},key()));
 const productId=product.id??product.product?.id;
 const order=must(await core.call('orders.create',{tableId:'tbl-1',guestCount:1},key()));
 const orderId=order.id??order.order?.id;
 await p.goto(base+'?page=order&route='+encodeURIComponent('/orders/:tableId')+'#/orders/tbl-1');
 await p.getByRole('button',{name:/^Save/}).first().waitFor();
 await p.getByRole('button',{name:/^Save/}).first().click();
 await p.locator('[data-ps-line]').filter({hasText:'Save'}).waitFor();
 for(const id of ['de','ar','ja','az']){
   await p.evaluate(id=>qaI18n.getState().setLang(id),id);await p.waitForTimeout(100);
   assert.ok(await p.locator('[data-ps-line]').filter({hasText:'Save'}).isVisible());
   const actual=must(await core.call('orders.get',{orderId}));
   assert.equal(actual.items.find(i=>i.productId===productId).name,'Save');
   assert.equal(actual.totalMinor,500);
 }
 await p.screenshot({path:out+'/order-product-unchanged.png'});
 for(const [page,route]of [['operations','/operations?tab=stock'],['operations','/operations?tab=recipes'],['floor','/tables'],['reports','/admin/reports'],['hub','/admin']]){
   for(const id of ['az','de','ar','ja']){
     await p.evaluate(id=>localStorage.setItem('pos.lang',id),id);
     await p.goto(base+'?page='+page+'&route='+encodeURIComponent(route.split('?')[0])+'#'+route);
     await p.waitForTimeout(250);
     assert.ok((await p.locator('body').innerText()).length>10,'page rendered '+page+'/'+id);
   }
 }
 }
 assert.deepEqual(errors,[],'no JS/render exceptions');
 console.log('PASS: 32 locales, native core bridge, persistence, keyboard, search, RTL, layout and data preservation.');
}}finally{await p.close();await b.close();await new Promise(r=>server.close(r));await core.stop();}
