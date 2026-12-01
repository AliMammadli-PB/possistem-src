// QA: table QR menu → "Hesabı ödə" (2026-11-22). Needs `next dev -p 3218` (or QR_QA_ORIGIN). node scripts/qa-qr-pay-bill.mjs [out]
import {createRequire} from 'node:module';import fs from 'node:fs';import assert from 'node:assert/strict';
const require=createRequire(new URL('../../restoranpos/package.json',import.meta.url));const {chromium}=require('playwright');
const out=process.argv[2]||'/tmp/qr-pay-bill';fs.mkdirSync(out,{recursive:true});
const menuToken='a'.repeat(48),tableToken='b'.repeat(48),visit='c'.repeat(48),url=`${process.env.QR_QA_ORIGIN||'http://127.0.0.1:3218'}/qr/${menuToken}/${tableToken}/`;
const bill='https://possistem.az/qr/hesab/00000000-0000-4000-8000-000000000000.'+'A'.repeat(43)+'/';
const fixture={revision:1,ordersAvailable:true,table:{id:'t1',label:'Masa 2'},document:{name:'Pizza Home',description:'',logo:'',accent:'blue',layout:'cards',categories:[{id:'food',name:'Yeməklər'}],items:[{id:'tea',categoryId:'food',name:'Çay',description:'',image:'',priceMinor:200,available:true,groups:[]}]}};
const browser=await chromium.launch({headless:true,executablePath:'/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',args:['--no-sandbox']});
try{for(const [lang,available,width] of [['az',true,360],['en',true,390],['az',false,390]]){
 const page=await browser.newPage({viewport:{width,height:780}}),errors=[],posts=[];page.on('pageerror',e=>errors.push(e.message));
 let payTries=0;
 await page.route('https://possistem.az/qr/hesab/**',r=>r.fulfill({contentType:'text/html',body:'<h1>BILL PAGE</h1>'}));
 await page.route('**/pos/api/public/qr/**',async r=>{const q=r.request(),u=new URL(q.url());
  if(u.pathname.endsWith('/session'))return r.fulfill({json:{token:visit,expiresAt:new Date(Date.now()+18e5).toISOString(),serverNow:new Date().toISOString(),active:true}});
  if(u.pathname.endsWith('/pay')&&q.method()==='GET')return r.fulfill({json:{available,online:true}});
  if(u.pathname.endsWith('/pay')){posts.push(q.headers()['x-qr-session']);payTries++;return payTries===1?r.fulfill({status:409,json:{error:'Bu masada açıq hesab yoxdur. Əməkdaşa müraciət edin.'}}):r.fulfill({json:{url:bill}});}
  return r.fulfill({json:fixture});});
 await page.goto(url);await page.getByRole('heading',{name:'Pizza Home'}).waitFor();
 if(lang==='en')await page.locator('.qr-lang select').selectOption('en');
 const name=lang==='en'?'Pay the bill':'Hesabı ödə',btn=page.getByRole('button',{name});
 await page.waitForTimeout(600);
 if(!available){assert.equal(await btn.count(),0,'no pay button without QR payment');assert.ok((await page.locator('.qr-footer').innerText()).includes('Ödəniş kassada edilir'));await page.screenshot({path:`${out}/off-${width}.png`});await page.close();continue;}
 await btn.waitFor();await page.screenshot({path:`${out}/${lang}-${width}.png`});
 await btn.click();await page.getByRole('alert').filter({hasText:'açıq hesab yoxdur'}).waitFor();await page.screenshot({path:`${out}/${lang}-${width}-error.png`});
 await page.getByRole('alert').filter({hasText:'açıq hesab yoxdur'}).getByRole('button').click();
 await page.waitForURL(bill);assert.equal(await page.locator('h1').innerText(),'BILL PAGE');
 assert.deepEqual(posts,[visit,visit],'the visit session goes with the request');assert.deepEqual(errors,[]);console.log(lang,width,'PASS');await page.close();}
 console.log('QA qr-pay-bill: PASS');}finally{await browser.close();}
