/** 1.5.85: the İdarə page has one search that also finds settings sections (owner typed "yeniləmə" and got nothing). */
import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import{fileURLToPath}from'node:url';import{build}from'esbuild';
const {chromium}=await import(new URL('../../restoranpos/node_modules/playwright/index.mjs',import.meta.url));
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=process.env.QA_OUT||path.join(root,'../artifacts/market-1.5.85/manage');fs.mkdirSync(out,{recursive:true});
await build({stdin:{resolveDir:root,loader:'tsx',contents:`import React from'react';import{createRoot}from'react-dom/client';import{ManagementPage}from'./src/ManagementPage';import'./src/styles.css';import'./src/market-visuals.css';
window.qa={opened:[]};createRoot(document.getElementById('root')).render(<div className="market-shell" style={{display:'block',height:'100dvh',overflow:'auto'}}><ManagementPage lang="az" views={['dashboard','ops','customers','registers','returns','reports','settings','branches','mobile']} can={()=>true} canUsers canManageSettings onView={(v,s)=>window.qa.opened.push(v+':'+(s||''))}/></div>);`},bundle:true,external:['/assets/*','./assets/*'],outfile:path.join(out,'app.js'),jsx:'automatic',loader:{'.woff2':'file','.woff':'file','.png':'file','.jpg':'file','.webp':'file','.svg':'file'},logLevel:'silent'});
const pub=path.join(root,'public');
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://x');if(u.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<html><head><link rel="stylesheet" href="/app.css"><style>html,body,#root{margin:0;height:100%}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');return}let f=path.join(out,u.pathname);if(!fs.existsSync(f))f=path.join(pub,u.pathname);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.statusCode=404;res.end();return}res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.webp')?'image/webp':'image/png');res.end(fs.readFileSync(f))});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,...(process.env.QA_CHROME?{executablePath:process.env.QA_CHROME}:{})});const page=await browser.newPage({viewport:{width:1366,height:768}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForTimeout(500);
 const search=page.getByRole('searchbox');const cards=()=>page.locator('.market-directory-card strong').allInnerTexts();
 for(const [q,want] of [['yeniləmə','Yeniləmələr'],['yenileme','Yeniləmələr'],['versiya','Yeniləmələr'],['printer','Printer'],['lisenziya','Lisenziya'],['bolt','İnteqrasiyalar'],['tərəzi','Tərəzi'],['qaytar','Geri qaytarma']]){
  await search.fill(q);await page.waitForTimeout(80);const got=await cards();assert.ok(got.some(x=>x.includes(want)),q+' -> '+got.join(', '));}
 await search.fill('yeniləmə');await page.screenshot({path:path.join(out,'search-yenileme.png')});
 await page.locator('.market-directory-card').first().click();assert.deepEqual(await page.evaluate(()=>window.qa.opened),['settings:update']);
 await search.fill('');await page.screenshot({path:path.join(out,'groups.png')});
 assert.deepEqual(errors,[]);console.log('PASS manage search',out);
}finally{await browser.close();server.close()}
