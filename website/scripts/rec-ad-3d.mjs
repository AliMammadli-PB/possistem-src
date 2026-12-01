// Ad footage: the real QR menu 3D food view (model-viewer + pizza-28.glb) on a phone, API mocked as in rec-ad-phone.mjs.
//   node scripts/rec-ad-3d.mjs <out-dir>
import {createRequire} from 'node:module';import fs from 'node:fs';import path from 'node:path';
import {screencast} from '../../restoranpos/scripts/lib/screencast.mjs';
const require = createRequire(new URL('../../restoranpos/package.json', import.meta.url));const {chromium} = require('playwright');
const out = path.resolve(process.argv[2] || '.');fs.mkdirSync(out, {recursive: true});
const ORIGIN = process.env.QR_QA_ORIGIN || 'http://127.0.0.1:3218';
const img = n => '/assets/qr-menu/' + n + '.webp';
const menu = {revision: 1, ordersAvailable: true, table: {id: 't7', label: 'Masa 7'}, document: {
  name: 'Sahil Restoran', description: 'Təzə məhsullar, isti süfrə.', logo: '', cover: img('pizza'), accent: 'blue', layout: 'cards',
  categories: [{id: 'food', name: 'Yeməklər'}],
  items: [
    {id: 'pizza', categoryId: 'food', name: 'Pizza Marqarita', description: 'Mosarella, pomidor sousu, reyhan.', image: img('pizza'), priceMinor: 1200, available: true, groups: [],
      models3d: [{id: 'p28', optionIds: [], url: '/assets/qr/pizza-28.glb', widthCm: 28}]},
    {id: 'burger', categoryId: 'food', name: 'Burger', description: 'Mal əti, çedar, təzə tərəvəz.', image: img('burger'), priceMinor: 900, available: true, groups: []},
    {id: 'pasta', categoryId: 'food', name: 'Pasta', description: 'Pomidorlu sous, parmezan.', image: img('pasta'), priceMinor: 1000, available: true, groups: []}]}};
const browser = await chromium.launch({executablePath: '/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome', headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']});
try {
  const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'az-AZ'});
  await ctx.addInitScript(()=>{const st=document.createElement('style');st.textContent='nextjs-portal,[data-nextjs-toast],[data-next-badge-root]{display:none!important}';document.addEventListener('DOMContentLoaded',()=>document.head.appendChild(st));});
  const page = await ctx.newPage();page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.route('**/pos/api/public/qr/**', async r => {const u = r.request().url();
    if (u.endsWith('/session') || u.endsWith('/session/')) {const now = new Date();return r.fulfill({json: {token: 'e'.repeat(48), active: true, serverNow: now.toISOString(), expiresAt: new Date(+now + 3600e3).toISOString()}});}
    return r.fulfill({json: menu});});
  await page.goto(`${ORIGIN}/qr/${'a'.repeat(48)}/${'b'.repeat(48)}/`);
  await page.getByRole('heading', {name: 'Sahil Restoran', exact: true}).waitFor();await page.waitForTimeout(1500);
  const stop = await screencast(page, out + '/phone-3d.mp4');await page.waitForTimeout(700);
  await page.locator('.qr-3d-link').first().click();await page.waitForTimeout(900);
  await page.getByRole('button', {name: '3D bax'}).click();
  await page.locator('model-viewer').waitFor();await page.waitForFunction(() => document.querySelector('model-viewer')?.loaded, null, {timeout: 30000});
  await page.evaluate(() => {const v = document.querySelector('model-viewer');v.cameraOrbit = '-30deg 52deg auto';v.jumpCameraToGoal();});await page.waitForTimeout(600);
  const box = await page.locator('model-viewer').boundingBox();const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx - 90, cy);await page.mouse.down();
  for (let i = 0; i <= 50; i++) {await page.mouse.move(cx - 90 + i * 3.6, cy);await page.waitForTimeout(40);}
  await page.mouse.up();await page.waitForTimeout(1500);
  await stop();await page.screenshot({path: out + '/phone-3d-end.png'});
  console.log('recorded', out + '/phone-3d.mp4');
} finally {await browser.close();}
