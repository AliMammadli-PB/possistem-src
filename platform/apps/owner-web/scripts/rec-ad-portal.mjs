// Ad footage: the real owner portal build (dist/) with the API mocked: dashboard (desktop) and live tables (phone).
//   node scripts/rec-ad-portal.mjs <out-dir>
import {createRequire} from 'node:module';import fs from 'node:fs';import path from 'node:path';import http from 'node:http';
const root = path.resolve(new URL('../../../..', import.meta.url).pathname);
const {screencast} = await import(root + '/restoranpos/scripts/lib/screencast.mjs');
const {chromium} = createRequire(root + '/restoranpos/package.json')('playwright');
const out = path.resolve(process.argv[2] || '.');fs.mkdirSync(out, {recursive: true});
const dist = root + '/platform/apps/owner-web/dist/';
const types = {js: 'application/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', svg: 'image/svg+xml', webp: 'image/webp', json: 'application/json'};
const server = http.createServer((req, res) => {const u = new URL(req.url, 'http://x').pathname;let f = u.startsWith('/assets/') ? root + '/website/public' + u : dist + u.replace(/^\/pos\/app\//, '');if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = dist + 'index.html';res.setHeader('content-type', types[f.split('.').pop()] || 'text/html');res.end(fs.readFileSync(f));});
await new Promise(r => server.listen(0, '127.0.0.1', r));const base = 'http://127.0.0.1:' + server.address().port;
const now = new Date().toISOString(), ago = m => new Date(Date.now() - m * 60e3).toISOString();
const T = (n, status, total, extra = {}) => ({id: 't' + n, label: 'Masa ' + n, status, areaName: n > 8 ? 'Teras' : 'Əsas zal', orderId: status === 'free' ? null : 'o' + n, totalMinor: total, paidMinor: 0, ...extra});
const tables = [T(1, 'open', 4250, {guestCount: 4, itemCount: 6, waiterName: 'Elvin', openedAt: ago(38), items: [{name: 'Tikə kabab', quantity: 2, status: 'sent'}, {name: 'Çay', quantity: 4, status: 'sent'}]}),
  T(2, 'free', 0), T(3, 'open', 1700, {guestCount: 2, itemCount: 3, waiterName: 'Rauf', openedAt: ago(12), items: [{name: 'Pizza Marqarita', quantity: 1, status: 'sent'}]}),
  T(4, 'open', 6820, {guestCount: 6, itemCount: 9, waiterName: 'Elvin', openedAt: ago(55), items: [{name: 'Plov', quantity: 3, status: 'sent'}]}),
  T(5, 'free', 0), T(6, 'free', 0), T(7, 'open', 2300, {guestCount: 2, itemCount: 4, waiterName: 'Rauf', openedAt: ago(20)}), T(8, 'free', 0),
  T(9, 'open', 3150, {guestCount: 3, itemCount: 5, waiterName: 'Tural', openedAt: ago(26)}), T(10, 'free', 0)];
const open = tables.filter(t => t.status !== 'free'), openTotal = open.reduce((s, t) => s + t.totalMinor, 0);
const customer = {id: 'c1', name: 'Sahil Restoran', email: 'owner@sahil.example'};
const license = {id: 'l1', plan: 'Professional', product: 'restaurant', availableProducts: ['restaurant'], seats: 3, status: 'active', validFrom: ago(60 * 24 * 90), validUntil: '2027-11-17T00:00:00Z', features: {}};
const onboarding = {currentStep: 7, completedSteps: [1, 2, 3, 4, 5, 6, 7], installationStatus: 'verified', downloadedVersion: '1.10.31', installedVersion: '1.10.31', lastDownloadAt: ago(9000), lastCheckAt: ago(3), verifiedAt: ago(9000), completedAt: ago(9000), lastError: null};
const notifications = [{id: 'n1', kind: 'report', title: 'Z hesabatı yaradıldı', body: 'Dünənki satış: 3 842.50 ₼', readAt: null, createdAt: ago(600)}, {id: 'n2', kind: 'pos', title: 'POS onlayndır', body: 'Məlumat axını bərpa olundu.', readAt: null, createdAt: ago(40)}];
const api = p => {
  if (p.endsWith('/customer-auth/me')) return {customer, csrfToken: 'csrf', onboardingComplete: true, licenseProduct: 'restaurant', availableProducts: ['restaurant']};
  if (p.endsWith('/customer/access')) return {portal: null, restaurant: null};
  if (p.endsWith('/notifications')) return {notifications, unread: 2};
  if (p.includes('/customer/dashboard')) return {customer, onboarding, license, connection: {connected: true, everConnected: true, lastSeenAt: ago(0.3), appVersion: '1.10.31', hostname: 'KASSA-1'}, update: {latestVersion: '1.10.31', installedVersion: '1.10.31', available: false},
    floor: {tables, openTables: open.length, openTotalMinor: openTotal, todaySalesMinor: 284650, updatedAt: ago(0.3), hasSnapshot: true}, notifications};
  if (p.endsWith('/customer/insights')) {const br = (id, name, term, sales, cash, card, cnt, tabs, top) => ({deviceId: id, branchId: id, name, terminalName: term, product: 'restaurant', nativeProduct: 'restaurant', online: true, supported: true, version: '1.10.31', lastSeenAt: ago(0.3), updatedAt: ago(0.3),
      snapshot: {updatedAt: ago(0.3), salesMinor: sales, count: cnt, cashMinor: cash, cardMinor: card, openTables: tabs, topProducts: top}});
    return {product: 'restaurant', serverTime: Date.now(), branches: [
      br('d1', 'Sahil Restoran · Nərimanov', 'KASSA-1', 284650, 112300, 172350, 64, 5, [{name: 'Tikə kabab', quantity: 38, revenueMinor: 53200}, {name: 'Plov', quantity: 22, revenueMinor: 39600}, {name: 'Çay', quantity: 120, revenueMinor: 24000}]),
      br('d2', 'Sahil Restoran · 28 May', 'KASSA-2', 167900, 70100, 97800, 41, 3, [{name: 'Pizza Marqarita', quantity: 19, revenueMinor: 22800}, {name: 'Burger', quantity: 17, revenueMinor: 15300}])]};}
  if (p.endsWith('/customer/insights/live')) return {results: []};
  if (p.endsWith('/customer/tables')) return {connected: true, tables, openTables: open.length, openTotalMinor: openTotal, updatedAt: ago(0.2)};
  return {};
};
const browser = await chromium.launch({executablePath: '/home/panda/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome', headless: true, args: ['--no-sandbox']});
const shoot = async (name, url, view, fn) => {
  const ctx = await browser.newContext({viewport: view, deviceScaleFactor: 2, isMobile: view.width < 600, hasTouch: view.width < 600, locale: 'az-AZ'});const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', name, e.message));
  page.on('request', r => {const p = new URL(r.url()).pathname;if (p.includes('/pos/api/') && !Object.keys(api(p)).length) console.log('UNMOCKED', name, p);});
  await page.route('**/pos/api/**', r => r.fulfill({json: api(new URL(r.request().url()).pathname)}));
  await page.goto(base + url);await page.waitForTimeout(2500);
  const stop = await screencast(page, `${out}/${name}.mp4`);await fn(page);await stop();await page.screenshot({path: `${out}/${name}.png`});await ctx.close();
};
try {
  await shoot('portal-dash', '/pos/app/', {width: 1920, height: 1080}, async p => {await p.waitForTimeout(1500);await p.mouse.wheel(0, 420);await p.waitForTimeout(2500);});
  if (process.env.ONLY !== 'dash') await shoot('portal-tables', '/pos/app/masalar', {width: 390, height: 844}, async p => {await p.waitForTimeout(1500);await p.mouse.wheel(0, 300);await p.waitForTimeout(2500);});
  console.log('ok');
} finally {await browser.close();server.close();}
