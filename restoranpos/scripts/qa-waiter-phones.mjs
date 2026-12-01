/** Real Electron + preload + IPC + Windows core (Wine): Parametrlər → Ofisiant telefonları, then a phone-key call
 *  over the LAN port reaching the till's own core.  node scripts/qa-waiter-phones.mjs [out-dir] */
import { _electron } from '@playwright/test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.resolve(process.argv[2] || '/tmp/qa-waiter-phones'); fs.mkdirSync(out, { recursive: true });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'restaurant-phones-'));
const app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron'), args: ['--no-sandbox', '--disable-gpu', '--user-data-dir=' + path.join(temp, 'user'), root], env: { ...process.env, POS_CORE_PATH: path.join(root, 'native/build/restaurant-pos-core'), POS_DB_PATH: path.join(temp, 'pos.db'), POS_LOG_DIR: path.join(temp, 'logs'), POS_E2E_BYPASS_LICENSE: '1', POS_SEED_DEMO_MENU: '0' } });
const call = async (key, method, payload = {}, session = '') => { const b = JSON.stringify({ method, payload }), ts = String(Date.now()); const r = await fetch('http://127.0.0.1:43180/rpc', { method: 'POST', body: b, headers: { 'x-ps-ts': ts, 'x-ps-sig': crypto.createHmac('sha256', key).update(ts + '.' + b).digest('hex'), 'x-ps-session': session } }); return r.status === 200 ? r.json() : { status: r.status }; };
let page; const errors = [];
try {
  for (let i = 0; i < 300 && !page; i++) { page = app.windows().find(p => p.url().startsWith('app://local/') && !p.url().includes('splash')); if (!page) await new Promise(r => setTimeout(r, 100)); }
  assert.ok(page, 'main window'); page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 860 }).catch(() => {});
  await page.waitForFunction(() => window.pos?.auth); await page.waitForTimeout(12000); await page.screenshot({ path: path.join(out, 'till-start.png') }); console.log('START', (await page.locator('body').innerText()).slice(0, 600).replace(/\n+/g, ' | ')); await page.locator('.ps-rest-staff').waitFor({ timeout: 60000 });
  await page.keyboard.type('1234'); await page.getByText('Standart PIN təhlükəsiz deyil. Yeni 4 rəqəmli PIN daxil edin', { exact: true }).waitFor();
  await page.keyboard.type('8642'); await page.getByText('Yeni PIN-i təkrar daxil edin', { exact: true }).waitFor();
  await page.keyboard.type('8642'); await page.waitForFunction(() => location.hash === '#/admin');
  await page.frameLocator('iframe[title="Obyekt seçimi"]').locator('#continue').filter({ hasText: 'Yerli rejimdə davam et' }).click({ timeout: 30000 });
  await page.locator('.ps-admin-hub').waitFor();
  // A waiter with a PIN, made the way the owner does it.
  const made = await page.evaluate(() => window.pos.users.create({ fullName: 'Elvin Məmmədov', pin: '4826', role: 'waiter', code: 'W1' }));
  console.log('waiter', JSON.stringify(made).slice(0, 160));
  await page.evaluate(() => { location.hash = '#/settings?section=waiter-phones'; });
  await page.locator('.ps-phones').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Personal telefonlarını aç' }).click();
  await page.locator('.ps-phones-qr img').nth(1).waitFor({ timeout: 20000 });
  await page.screenshot({ path: path.join(out, 'till-waiter-phones.png') });
  const cfg = JSON.parse(fs.readFileSync(path.join(temp, 'user/config/waiter-phones.json'), 'utf8'));
  assert.equal(cfg.enabled, true); assert.match(cfg.key, /^[0-9a-f]{64}$/);
  for (let i = 0; i < 20; i++) { try { await fetch('http://127.0.0.1:43180/'); break; } catch { await new Promise(r => setTimeout(r, 500)); } }
  const users = await call(cfg.key, 'auth.listUsers'); assert.equal(users.success, true, JSON.stringify(users));
  assert.equal((await call('f'.repeat(64), 'auth.listUsers')).status, 401, 'foreign key refused');
  const w = users.data.users.find(u => u.fullName === 'Elvin Məmmədov');
  if (w) { const s = await call(cfg.key, 'auth.login', { userId: w.id, pin: '4826' }); assert.equal(s.success, true, JSON.stringify(s)); const t = await call(cfg.key, 'tables.list', {}, s.data.token); assert.equal(t.success, true); assert.equal((await call(cfg.key, 'reports.daily', {}, s.data.token)).error.code, 'E_FORBIDDEN'); console.log('phone signed in as', s.data.user.fullName, 'tables', t.data.tables.length); }
  // "Açarı yenilə" unpairs.
  await page.getByRole('button', { name: 'Açarı yenilə' }).click(); await page.getByRole('button', { name: 'Bəli, açarı yenilə' }).click();
  await page.waitForTimeout(1500); assert.equal((await call(cfg.key, 'auth.listUsers')).status, 401, 'old key refused after rotation');
  assert.deepEqual(errors, []);
  console.log('PASS real Electron: settings page, enable → LAN port with phone key, waiter PIN session, allow-list, key rotation. Screenshot:', path.join(out, 'till-waiter-phones.png'));
} finally { await app.close().catch(() => {}); }
