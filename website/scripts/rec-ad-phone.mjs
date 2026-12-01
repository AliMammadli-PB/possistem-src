// Ad footage: the guest's phone, recorded from the real site code (local `next dev` on :3218) with the API mocked the
// same way qa-qr-menu.mjs and test-table-payments.mjs mock it. 1) QR menu order  2) QR table payment.
//   node scripts/rec-ad-phone.mjs <out-dir>
import {createRequire} from 'node:module';import fs from 'node:fs';import path from 'node:path';
import {screencast} from '../../restoranpos/scripts/lib/screencast.mjs';
const require = createRequire(new URL('../../restoranpos/package.json', import.meta.url));const {chromium} = require('playwright');
const out = path.resolve(process.argv[2] || '.');fs.mkdirSync(out, {recursive: true});
const ORIGIN = process.env.QR_QA_ORIGIN || 'http://127.0.0.1:3218';
const RIPPLE = `addEventListener('pointerdown',e=>{const d=document.createElement('div');d.style.cssText='position:fixed;z-index:99999;pointer-events:none;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(25,88,174,.30);border:2px solid rgba(25,88,174,.75);left:'+e.clientX+'px;top:'+e.clientY+'px;transition:transform .45s ease,opacity .45s ease';document.documentElement.appendChild(d);requestAnimationFrame(()=>{d.style.transform='scale(1.7)';d.style.opacity='0'});setTimeout(()=>d.remove(),600)},true);`;
const img = n => '/assets/qr-menu/' + n + '.webp';
const menu = {revision: 1, ordersAvailable: true, table: {id: 't7', label: 'Masa 7'}, document: {
  name: 'Sahil Restoran', description: 'Təzə məhsullar, isti süfrə.', logo: '', cover: img('grill'), accent: 'blue', layout: 'cards',
  categories: [{id: 'food', name: 'Yeməklər'}, {id: 'drinks', name: 'İçkilər'}],
  items: [
    {id: 'kabab', categoryId: 'food', name: 'Tikə kabab', description: 'Kömür üstündə, lavaş və göyərti ilə.', image: img('grill'), priceMinor: 1400, available: true,
      groups: [{id: 'por', name: 'Porsiya', min: 1, max: 1, options: [{id: 'full', name: '1 porsiya', priceDeltaMinor: 0}, {id: 'half', name: 'Yarım porsiya', priceDeltaMinor: -600}]}]},
    {id: 'pizza', categoryId: 'food', name: 'Pizza Marqarita', description: 'Mosarella, pomidor sousu, reyhan.', image: img('pizza'), priceMinor: 1200, available: true, groups: []},
    {id: 'burger', categoryId: 'food', name: 'Burger', description: 'Mal əti, çedar, təzə tərəvəz.', image: img('burger'), priceMinor: 900, available: true, groups: []},
    {id: 'pasta', categoryId: 'food', name: 'Pasta', description: 'Pomidorlu sous, parmezan.', image: img('pasta'), priceMinor: 1000, available: true, groups: []},
    {id: 'salad', categoryId: 'food', name: 'Sezar salatı', description: 'Toyuq, kahı, parmezan.', image: img('salad'), priceMinor: 750, available: true, groups: []},
    {id: 'dessert', categoryId: 'food', name: 'Şokoladlı desert', description: 'Ev üsulu.', image: img('dessert'), priceMinor: 550, available: true, groups: []},
    {id: 'tea', categoryId: 'drinks', name: 'Çay', description: 'Armudu stəkanda.', image: '', priceMinor: 200, available: true, groups: []}]}};
const browser = await chromium.launch({executablePath: '/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome', headless: true, args: ['--no-sandbox']});
const phone = async () => {const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'az-AZ'});await ctx.addInitScript(RIPPLE);await ctx.addInitScript(()=>{const st=document.createElement('style');st.textContent='nextjs-portal,[data-nextjs-toast],[data-next-badge-root]{display:none!important}';document.addEventListener('DOMContentLoaded',()=>document.head.appendChild(st));});const page = await ctx.newPage();page.on('pageerror', e => console.log('PAGEERROR', e.message));return page;};
try {
  // 1) QR menu: browse, choose a portion, send the order, the till accepts it.
  {
    const page = await phone();let status = 'pending';
    await page.route('**/pos/api/public/qr/**', async r => {const q = r.request();
      const order = () => ({order: {id: 'd'.repeat(36), status, tableLabel: 'Masa 7', subtotalMinor: 2600, createdAt: new Date().toISOString(), reason: ''}});
      if (q.url().endsWith('/session') || q.url().endsWith('/session/')) {const now = new Date();return r.fulfill({json: {token: 'e'.repeat(48), active: true, serverNow: now.toISOString(), expiresAt: new Date(+now + 3600e3).toISOString()}});}
      if (q.method() === 'POST') return r.fulfill({json: {receiptToken: 'c'.repeat(48), ...order()}});
      if (q.url().includes('/orders/')) return r.fulfill({json: order()});
      return r.fulfill({json: menu});});
    await page.goto(`${ORIGIN}/qr/${'a'.repeat(48)}/${'b'.repeat(48)}/`);
    await page.getByRole('heading', {name: 'Sahil Restoran', exact: true}).waitFor();await page.waitForTimeout(1200);
    const stop = await screencast(page, out + '/phone-menu.mp4');await page.waitForTimeout(900);
    await page.mouse.wheel(0, 380);await page.waitForTimeout(900);
    await page.getByRole('button', {name: 'Səbətə əlavə et — Tikə kabab'}).click();await page.waitForTimeout(800);
    await page.getByLabel('1 porsiya').check();await page.waitForTimeout(500);
    await page.getByRole('button', {name: /Səbətə əlavə et ·/}).click();await page.waitForTimeout(700);
    await page.getByRole('button', {name: 'Səbətə əlavə et — Pizza Marqarita'}).click();await page.waitForTimeout(700);
    const again = page.getByRole('button', {name: /Səbətə əlavə et ·/});if (await again.count()) {await again.click();await page.waitForTimeout(700);}
    await page.getByRole('button', {name: /Səbət · 2/}).click();await page.waitForTimeout(1100);
    await page.getByRole('button', {name: 'Sifarişi göndər', exact: true}).click();
    await page.getByRole('heading', {name: 'Sifarişiniz kassaya göndərildi'}).waitFor();await page.waitForTimeout(1300);
    status = 'accepted';await page.getByRole('heading', {name: 'Sifarişiniz qəbul edildi'}).waitFor({timeout: 9000});await page.waitForTimeout(1600);
    await stop();await page.screenshot({path: out + '/phone-menu-end.png'});await page.context().close();
  }
  // 2) QR table payment: the whole bill, by card, confirmed.
  {
    const page = await phone();let stage = 'paid';
    const bill = {snapshot: {orderNumber: '0084', tableLabel: 'Masa 7', totalMinor: 3000, paidMinor: 0, lines: [
      {id: 'kabab', name: 'Tikə kabab', quantityMilli: 1000, amountMinor: 1400}, {id: 'pizza', name: 'Pizza Marqarita', quantityMilli: 1000, amountMinor: 1200}, {id: 'tea', name: 'Çay', quantityMilli: 2000, amountMinor: 400}]},
      state: 'open', expiresAt: new Date(Date.now() + 30 * 60e3).toISOString(), expired: false, paidMinor: 0, pendingMinor: 0, remainingMinor: 3000, availableMinor: 3000, available: true, holds: []};
    await page.route('**/pos/api/billing/table/**', async r => {const u = new URL(r.request().url());
      if (u.pathname.endsWith('/quote')) return r.fulfill({json: {amountMinor: 3000}});
      if (u.pathname.endsWith('/checkout')) return r.fulfill({json: {id: 'aaaaaaaa-2222-4333-8444-555555555555', status: 'paid', amountMinor: 3000}});
      if (u.pathname.includes('/payments/')) {const s = stage;stage = 'applied';return r.fulfill({json: {id: 'aaaaaaaa-2222-4333-8444-555555555555', status: s, amountMinor: 3000}});}
      return r.fulfill({json: stage === 'applied' ? bill : bill});});
    await page.goto(`${ORIGIN}/qr/hesab/11111111-2222-4333-8444-555555555555.${'A'.repeat(43)}/`);
    await page.getByRole('heading', {name: 'Hesabınızı ödəyin'}).waitFor();await page.waitForTimeout(1000);
    const stop = await screencast(page, out + '/phone-pay.mp4');await page.waitForTimeout(1200);
    await page.getByRole('radio', {name: /Hamısını ödə/}).check();await page.waitForTimeout(900);
    await page.getByRole('button', {name: 'Kartla ödə'}).click();
    await page.waitForTimeout(1800);const check = page.getByRole('button', {name: 'Nəticəni yoxla'});if (await check.count()) await check.click();
    await page.getByText('Ödənişiniz alındı və kassada qeyd edildi.').waitFor({timeout: 15000});await page.waitForTimeout(1800);
    await stop();await page.screenshot({path: out + '/phone-pay-end.png'});await page.context().close();
  }
  console.log('recorded', fs.readdirSync(out).filter(f => f.startsWith('phone')));
} finally {await browser.close();}
