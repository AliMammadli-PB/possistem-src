/** 1.5.84 sale screen: banner left, scanned lines in the middle, cart/total right, barcode field on top.
 *  Renders the real SalePage with isolated IPC and writes screenshots (empty, with items, after typing a barcode). */
import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import{fileURLToPath}from'node:url';import{build}from'esbuild';const{chromium}=(await import(new URL('../../restoranpos/node_modules/playwright/index.mjs',import.meta.url))).default??await import(new URL('../../restoranpos/node_modules/playwright/index.mjs',import.meta.url));
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),label=process.argv[2]||'after',out=path.join(process.env.QA_OUT||path.join(root,'../artifacts/market-1.5.84/sale'),label);fs.mkdirSync(out,{recursive:true});
await build({stdin:{resolveDir:root,loader:'tsx',contents:`import React,{useState}from'react';import{createRoot}from'react-dom/client';import{SalePage}from'./src/App';import{createDemoState}from'./src/data.demo';import'./src/styles.css';import'./src/market-visuals.css';
const fixture=createDemoState();fixture.settings.storeName='MARKET';fixture.settings.defaultRegisterId=fixture.registers[0].id;fixture.registers[0].status='open';fixture.heldCarts=[];
window.qa={adds:0};window.marketSystem={printer:{receipt:async()=>({ok:true})},fiscal:{processPending:async()=>({})},ads:{current:async()=>window.__qaAd||null}};
function Test(){const[state,setState]=useState(fixture),[cart,setCart]=useState([]);window.qa.cart=cart;window.qa.products=state.products.slice(0,3).map(p=>({id:p.id,barcode:p.barcode}));window.qa.setCart=setCart;return<div className="market-shell" style={{display:'block',height:'100dvh'}}><main className="page-area" style={{height:'100%'}}><SalePage state={state} setState={setState} session={{id:'u-manager',name:'QA',role:'manager',sessionToken:'qa'}} lang="az" cart={cart} setCart={setCart} coreReady notify={()=>{}} onRefresh={async()=>state} audit={fn=>setState(fn)} onOpenShift={async()=>{}}/></main></div>}
createRoot(document.getElementById('root')).render(<Test/>);`},bundle:true,external:['/assets/*','./assets/*'],outfile:path.join(out,'app.js'),jsx:'automatic',loader:{'.woff2':'file','.woff':'file','.png':'file','.jpg':'file','.webp':'file','.svg':'file'},logLevel:'silent'});
const pub=path.join(root,'public');
const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost');if(url.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>html,body,#root{margin:0;height:100%}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');return}let f=path.join(out,url.pathname);if(!fs.existsSync(f))f=path.join(pub,url.pathname);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.statusCode=404;res.end();return}res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.png')?'image/png':f.endsWith('.webp')?'image/webp':'application/octet-stream');res.end(fs.readFileSync(f))});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.QA_CHROME?{executablePath:process.env.QA_CHROME}:{})});const page=await browser.newPage({viewport:{width:1366,height:768}}),errors=[];if(process.env.QA_AD){const d='data:image/png;base64,'+fs.readFileSync(process.env.QA_AD).toString('base64');await page.addInitScript(d=>{window.__qaAd={id:'qa-ad',title:'Test reklam',dataUrl:d}},d)}page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForTimeout(600);
 await page.screenshot({path:path.join(out,'empty-1366.png')});
 const bc=page.locator('.sale-barcode-entry input');
 if(await bc.count()){
  const products=await page.evaluate(()=>window.qa.products);
  for(const p of products.slice(0,2)){await bc.fill(p.barcode);await bc.press('Enter');}
  await bc.fill(products[0].barcode);await bc.press('Enter');
  await page.waitForTimeout(300);
  const cart=await page.evaluate(()=>window.qa.cart);
  assert.equal(cart.length,2,'two products in the cart');assert.equal(cart.find(l=>l.productId===products[0].id)?.qty,2,'typed barcode twice adds 2');
  await bc.fill('0000000000000');await bc.press('Enter');await page.waitForTimeout(200);
  assert.equal((await page.evaluate(()=>window.qa.cart)).length,2,'unknown barcode adds nothing');
 }else{await page.evaluate(()=>{const p=window.qa.products;window.qa.setCart([{productId:p[0].id,qty:2},{productId:p[1].id,qty:1}])});await page.waitForTimeout(300)}
 for(const [w,h] of [[1366,768],[1920,1080],[1024,768],[800,600]]){await page.setViewportSize({width:w,height:h});await page.waitForTimeout(150);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal scroll at '+w);
  await page.screenshot({path:path.join(out,'items-'+w+'.png')});}
 assert.deepEqual(errors,[]);console.log('PASS sale layout',label,out);
}catch(e){await page.screenshot({path:path.join(out,'failure.png')});console.error(errors);throw e}finally{await browser.close();await new Promise(r=>server.close(r))}
