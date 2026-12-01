


// Language UI and data invariants using an isolated Wine/native database.
// node scripts/qa-i18n32.mjs [screenshot-dir]
import {execFileSync,spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {fileURLToPath} from 'node:url';import {chromium} from 'playwright';import ts from 'typescript';import {screencast} from './lib/screencast.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),phase='after',out=path.resolve(process.argv[2]||'/tmp/qa-staff-design');fs.mkdirSync(out,{recursive:true});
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
const source=fs.readFileSync(process.env.PS_STAFF_SOURCE||root+'/index-DAmHwBc4.js','utf8');
let pre=source.slice(0,source.indexOf('const container = document.getElementById("root");'));const tail=source.slice(source.indexOf('function usePsCatalogRefresh('));if(!pre.includes('function usePsCatalogRefresh('))pre+='\n'+tail;
const ast=ts.createSourceFile('ui.js',source,99,true);for(const n of ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.getStart(ast)>source.indexOf('const container = document.getElementById(\"root\");'))){if(!pre.includes('function '+n.name.text+'('))pre+='\n'+n.getText(ast);}
pre=pre.replace('jsxRuntimeExports.jsx(PsGate, {})','psH(QA)');
const fixture=pre+`\nwindow.qaAuthStore=useAuthStore;window.qaI18n=useI18n;window.qaText=typeof psText==='function'?psText:null;window.qaAdminText=psAdminText;window.qaTemplate=typeof psTemplate==='function'?psTemplate:null;window.qaStable={printerKind:psPrinterKind,printerRoles:psPrinterRoles,area:_psArea};\nuseAuthStore.setState({session:{userId:'usr-admin',role:'administrator',authenticated:true,permissions:['inventory.view','inventory.manage','catalog.manage','recipes.manage','settings.manage','settings.view','cash.manage','cash.accounts','tables.layout','salary.manage','users.manage','roles.manage','order.create','order.send','order.void','order.discount','payment.take','payment.refund','reports.view','reports.x','reports.z','delivery.manage','delivery.view','businessDay.close','shift.manage','printing.manage','audit.view','customers.view','customers.manage']},ready:true});const qp=new URLSearchParams(location.search);const PAGES={staff:()=>AdminStaffPage,order:()=>PsOriginalOrderPage,floor:()=>TablesPage,payment:()=>PaymentPage,reports:()=>AdminReportsPage,settings:()=>SettingsPage,operations:()=>OperationsPage,support:()=>SupportPage,dashboard:()=>DashboardPage,hub:()=>AdminHubPage};function QA(){return psH(PAGES[qp.get('page')]());}clientExports.createRoot(document.getElementById('root')).render(psH(HashRouter,null,psH(Routes,null,psH(Route,{path:qp.get('route')||'*',element:psH(AppShell)}))));`;
const preload=`(()=>{const fakeElectron={contextBridge:{exposeInMainWorld:(k,v)=>{window[k]=v}},ipcRenderer:{invoke:(ch,req)=>ch==='pos:invoke'?window.coreCall(req.method,req.payload??{},req.options??{}):Promise.resolve({success:false,error:{code:'E_QA',message:'not in this test: '+ch}}),on(){},removeListener(){},removeAllListeners(){},send(){}},webFrame:{setZoomFactor(){},setVisualZoomLevelLimits(){}}};const require=n=>{if(n==='electron')return fakeElectron;throw Error('preload require '+n)};const exports={},module={exports};\n${fs.readFileSync(root+'/out/preload/index.js','utf8')}\n})();`;
const IMG=root+'/../website/public/assets/qr-menu/';const server=http.createServer((req,res)=>{const u=req.url.split('?')[0];if(u.startsWith('/food/')){res.setHeader('content-type','image/webp');return res.end(fs.readFileSync(IMG+path.basename(u)));}if(u==='/qa'){res.setHeader('content-type','text/html');return res.end(`<html lang="az"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/system.css"><link rel="stylesheet" href="/language.css"><link rel="stylesheet" href="/staff.css"><style>html,body,#root{margin:0;height:100%}</style></head><body><div id="root"></div><script src="/possistem-i18n.js"></script><script src="/preload.js"></script><script type="module" src="/assets/qa.js"></script></body></html>`)}if(u==='/preload.js'){res.setHeader('content-type','text/javascript');return res.end(preload)}if(u==='/assets/qa.js'){res.setHeader('content-type','text/javascript');return res.end(fixture)}const f=u==='/staff.css'?root+'/possistem-staff.css':u==='/possistem-i18n.js'?root+'/possistem-i18n.js':u==='/language.css'?root+'/possistem-language.css':u==='/base.css'?root+'/packaged-renderer/assets/index-DFpMFaZu.css':u==='/system.css'?root+'/possistem-system.css':root+'/packaged-renderer'+u;if(fs.existsSync(f)&&fs.statSync(f).isFile()){res.setHeader('content-type',f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream');return res.end(fs.readFileSync(f))}res.statusCode=404;res.end()});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const b=await chromium.launch({executablePath:'/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',headless:true,args:['--no-sandbox']});
const errors=[],writes=[];let failSave=false;
const p=await b.newPage({viewport:{width:1536,height:816}});
p.on('pageerror',e=>errors.push(e.message));
await p.exposeFunction('coreCall',(method,payload,options)=>{
 if(method==='roles.save'){writes.push(structuredClone(payload));if(failSave)return {success:false,error:{code:'QA_FAILED_SAVE',message:'QA: save failed'}};}
 return core.call(method,payload,options);
});
const base=`http://127.0.0.1:${server.address().port}/qa?page=staff&route=%2Fadmin%2Fstaff#/admin/staff?tab=roles`;
try{
 console.log('Native role catalogue:',JSON.stringify(must(await core.call('roles.list',{})).roles.map(r=>({id:r.id,name:r.name,count:r.staffCount}))));
 await p.goto(base);
 await p.locator('.ps-staff-tabs button').filter({hasText:'Səlahiyyətlər'}).click();
 if(process.env.PS_STAFF_SOURCE){
  await p.getByRole('button',{name:/Kassir/}).click();
  await p.screenshot({path:out+'/before-desktop.png'});
 }else{
  await p.locator('[data-role-id="role-cashier"]').click();
  await p.waitForTimeout(250);
  assert.equal(await p.locator('[data-role-id][aria-pressed=true]').count(),1);
  assert.equal(await p.locator('[data-role-id="role-cashier"]').getAttribute('aria-pressed'),'true');
  await p.screenshot({path:out+'/after-desktop.png'});
  if(!process.env.PS_STAFF_VISUAL_ONLY){
  const list=must(await core.call('roles.list',{})),cashier=list.roles.find(r=>r.id==='role-cashier');
  await p.locator('[data-permission-group="order"] summary').click();
  const permission=p.locator('input[data-permission="order.void"]');
  const initial=await permission.isChecked();
  await permission.click();
  assert.equal(await permission.isChecked(),!initial);
  assert.deepEqual(must(await core.call('roles.list',{})).roles.find(r=>r.id===cashier.id).permissions,cashier.permissions,'draft is not saved implicitly');
  await p.screenshot({path:out+'/permissions-expanded.png'});
  await p.locator('.ps-role-actions .is-primary').click();
  await p.waitForFunction(()=>{const button=document.querySelector('.ps-role-actions .is-primary');return button?.disabled&&button.textContent==='Saxla';});
  assert.equal(writes[0].id,cashier.id);assert.equal(writes[0].name,cashier.name);assert.equal(writes[0].rank,cashier.rank);
  const expected=initial?cashier.permissions.filter(k=>k!=='order.void'):[...cashier.permissions,'order.void'];
  assert.deepEqual([...must(await core.call('roles.list',{})).roles.find(r=>r.id===cashier.id).permissions].sort(),[...expected].sort());
  await p.locator('.ps-role-search input').fill('ləğv');
  await permission.waitFor({state:'visible'});await permission.focus();await p.keyboard.press('Space');
  failSave=true;await p.locator('.ps-role-actions .is-primary').click();
  await p.locator('.ps-role-error').filter({hasText:'QA: save failed'}).waitFor();
  assert.equal(await permission.isChecked(),initial,'failed save retains draft');
  assert.equal(await p.locator('.ps-role-actions .is-primary').isEnabled(),true);
  failSave=false;
  await p.locator('[data-role-id="role-administrator"]').click();
  await p.locator('[data-permission-group="order"] summary').click();
  assert.ok(await permission.isChecked());assert.ok(await permission.isDisabled());
  assert.ok(await p.locator('.ps-role-actions .is-primary').isDisabled());
  await p.screenshot({path:out+'/administrator-locked.png'});
  await p.locator('.ps-role-add').click();
  await p.locator('.ps-role-name input').fill('QA custom role');
  await p.locator('[data-permission-group="order"] summary').click();await p.locator('[data-permission="order.create"]').check();
  await p.locator('.ps-role-actions .is-primary').click();
  await p.locator('.ps-role-choices button').filter({hasText:'QA custom role'}).waitFor();
  const custom=must(await core.call('roles.list',{})).roles.find(r=>r.name==='QA custom role');assert.ok(custom?.custom);assert.deepEqual(custom.permissions,['order.create']);
  await p.locator('[data-role-id="'+custom.id+'"]').click();await p.locator('.ps-role-actions .is-danger').click();
  await p.locator('[data-role-id="'+custom.id+'"]').waitFor({state:'detached'});
  assert.ok(!must(await core.call('roles.list',{})).roles.some(r=>r.id===custom.id));
  }
  for(const [width,height,lang]of [[1536,816,'az'],[1366,735,'de'],[768,1024,'az'],[390,844,'az'],[390,844,'ar']]){
    await p.setViewportSize({width,height});await p.evaluate(id=>qaI18n.getState().setLang(id),lang);
    await p.locator('[data-role-id="role-cashier"]').click();
    if(!await p.locator('[data-permission-group="order"]').evaluate(e=>e.open))await p.locator('[data-permission-group="order"] summary').click();await p.waitForTimeout(200);
    const layout=await p.locator('.ps-role-layout').evaluate(e=>({right:e.getBoundingClientRect().right,left:e.getBoundingClientRect().left,width:innerWidth,scroll:document.documentElement.scrollWidth}));
    console.log('LAYOUT',width,lang,layout);assert.ok(layout.left>=0&&layout.right<=width+2&&layout.scroll<=width+2);
    assert.ok(await p.locator('.ps-role-actions .is-primary').isVisible());
    await p.screenshot({path:out+`/staff-${width}-${lang}.png`,fullPage:true});
  }
  await p.evaluate(()=>{const state=window.qaAuthStore.getState();window.qaAuthStore.setState({session:{...state.session,permissions:['salary.manage']}});});
  await p.locator('.ps-staff-tabs button').waitFor();
  assert.equal(await p.locator('.ps-staff-tabs button').count(),1,'restricted employee only sees allowed staff tab');
  assert.equal(await p.locator('.ps-role-workspace').count(),0,'permission editor is unmounted when permission is removed');
  console.log(process.env.PS_STAFF_VISUAL_ONLY?'PASS: expanded permission layouts, restricted tabs and localization at four viewport sizes.':'PASS: real core save/create/delete; exact permission payload, failed save, admin lock, keyboard, filtering, restricted tabs, localization and four layouts.');
 }
 assert.deepEqual(errors,[]);
}catch(error){await p.screenshot({path:out+'/failure.png',fullPage:true});console.log('FAIL UI:',(await p.locator('body').innerText()).slice(-1800));throw error;}finally{await p.close();await b.close();await new Promise(r=>server.close(r));await core.stop();}
