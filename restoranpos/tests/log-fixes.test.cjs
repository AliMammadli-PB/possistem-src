'use strict';
// Behaviour of the 1.10.61 main-process fixes (scripts/apply-restaurant-log-fixes.mjs),
// checked on the patched bundle itself. Run: node --test tests/log-fixes.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');

function slice(from, to) {
  const start = main.indexOf(from);
  assert.ok(start >= 0, `missing: ${from}`);
  const end = main.indexOf(to, start + from.length);
  assert.ok(end > start, `missing end: ${to}`);
  return main.slice(start, end);
}

test('the patch is applied once and the bundle still parses', () => {
  assert.equal(main.split('/* POS_LOG_FIXES_1061 */').length, 2);
  execFileSync(process.execPath, ['--check', path.join(ROOT, 'index.js')]);
  const copy = path.join(require('node:os').tmpdir(), `log-fixes-${process.pid}`);
  fs.mkdirSync(path.join(copy, 'scripts'), {recursive: true});
  fs.writeFileSync(path.join(copy, 'index.js'), main);
  const renderer = fs.readFileSync(path.join(ROOT, 'index-DAmHwBc4.js'), 'utf8');
  assert.equal(renderer.split('/* POS_KITCHEN_PRINT_WARN_1062 */').length, 2);
  fs.writeFileSync(path.join(copy, 'index-DAmHwBc4.js'), renderer);
  fs.copyFileSync(path.join(ROOT, 'scripts/apply-restaurant-log-fixes.mjs'), path.join(copy, 'scripts/apply-restaurant-log-fixes.mjs'));
  execFileSync(process.execPath, [path.join(copy, 'scripts/apply-restaurant-log-fixes.mjs')]);
  assert.equal(fs.readFileSync(path.join(copy, 'index.js'), 'utf8'), main, 'idempotent');
  assert.equal(fs.readFileSync(path.join(copy, 'index-DAmHwBc4.js'), 'utf8'), renderer, 'renderer idempotent');
  fs.rmSync(copy, {recursive: true, force: true});
});

test('a signed command delivered twice is skipped, a bad one is still refused', () => {
  const ctx = {_psVerifyLicenseEnvelope: (s) => s && s.sig === 'ok', Date};
  vm.runInNewContext(slice('const _psSeenCommands=new Set;', 'async function _psRevokeLicense') +
    ';this.verify=_psVerifyCommand', ctx);
  const device = {deviceId: 'dev-1', customerId: 'cust-1'};
  const cmd = {id: 'c1', signed: {sig: 'ok', payload: {type: 'pos-command', id: 'c1', deviceId: 'dev-1', customerId: 'cust-1',
    expiresAt: Date.now() + 60000, issuedAt: Date.now(), command: 'waiter.phone', args: {a: 1}}}};
  assert.deepEqual(ctx.verify(cmd, device), {id: 'c1', command: 'waiter.phone', args: {a: 1}});
  assert.deepEqual(ctx.verify(cmd, device), {seen: true});
  assert.equal(ctx.verify({...cmd, id: 'c2', signed: {...cmd.signed, sig: 'forged', payload: {...cmd.signed.payload, id: 'c2'}}}, device), null);
  assert.equal(ctx.verify({...cmd, id: 'c3', signed: {...cmd.signed, payload: {...cmd.signed.payload, id: 'c3', deviceId: 'other'}}}, device), null);
  assert.equal(ctx.verify({...cmd, id: 'c4', signed: {...cmd.signed, payload: {...cmd.signed.payload, id: 'c4', expiresAt: 1}}}, device), null);
  // Both poll loops skip a replay before reporting anything.
  assert.equal(main.split('if(ok&&ok.seen){v.debug("command_duplicate_skipped"').length, 3);
});

test('waiter phones use the license customer when the website login expired', async () => {
  const ctx = {ft: () => null, J: async () => ({deviceId: 'dev-1', customerId: 'cust-1'})};
  vm.runInNewContext(slice('async function _psPhonesCloud(){', '\n') + ';this.ids=_psPhonesCloud', ctx);
  assert.deepEqual(await ctx.ids(), {customerId: 'cust-1', deviceId: 'dev-1'});
  ctx.ft = () => ({customerId: 'tenant-1'});
  assert.deepEqual(await ctx.ids(), {customerId: 'tenant-1', deviceId: 'dev-1'});
  ctx.J = async () => null;
  assert.equal(await ctx.ids(), null);
});

test('live sync backs off while the server is down and logs 1st, 2nd, 4th, 8th failures', () => {
  const logged = [];
  const ctx = {v: {info: (e, d) => logged.push([e, d])}, Date, Math};
  vm.runInNewContext(slice('const _psSyncWait=', 'async function nt(){') + 'this.w=_psSyncWait', ctx);
  const w = ctx.w;
  const decisions = [];
  const waits = [];
  for (let i = 0; i < 9; i++) { decisions.push(w.fail()); waits.push(Math.round((w.until - Date.now()) / 1000)); }
  assert.deepEqual(decisions, [true, true, false, true, false, false, false, true, false]);
  assert.deepEqual(waits, [5, 10, 20, 40, 80, 120, 120, 120, 120]);
  w.ok();
  assert.equal(w.until, 0);
  assert.deepEqual(logged, [['live_sync_recovered', {failures: 9}]]);
});

test('owner live sync reads go through the administrator scope', () => {
  for (const fn of ['xs', 'tt', 'gt']) {
    const body = slice(`async function ${fn}(`, 'function ');
    assert.ok(!body.includes('await b('), `${fn}() still reads as the signed-in user`);
    assert.ok(body.includes('await _psSyncB('), fn);
  }
  const helper = slice('async function _psSyncB(', 'async function xs(');
  assert.match(helper, /actor:\{userId:a\.id\}/);
  assert.match(helper, /globalThis\.__psLanRoute/);
});

test('a second program start does no start-up work', () => {
  assert.ok(main.includes('c.app.requestSingleInstanceLock()||(globalThis.__psSecondInstance=!0,c.app.quit());'));
  assert.ok(main.includes('c.app.whenReady().then(()=>{if(globalThis.__psSecondInstance)return;'));
  assert.ok(main.includes('function _psLanStart(){if(_psLan.server||globalThis.__psSecondInstance)return;'));
  assert.ok(main.includes('c.app.once?.("will-quit",()=>{try{_psLanStop()}catch{}})'));
});

test('after "send" the till warns while a kitchen ticket waits for its printer', async () => {
  const renderer = fs.readFileSync(path.join(ROOT, 'index-DAmHwBc4.js'), 'utf8');
  const start = renderer.indexOf('async function psWatchKitchen(');
  const body = renderer.slice(start, renderer.indexOf('function toast(message', start));
  const run = async (states) => {
    const toasts = [];
    let call = 0;
    const ctx = {
      psText: (s) => s, toast: (m, tone) => toasts.push(tone), setTimeout: (f) => f(),
      window: {pos: {print: {jobs: async () => ({success: true, data: {jobs: (states[Math.min(call++, states.length - 1)])
        .map((status) => ({orderId: 'o1', kind: 'kitchen_ticket', createdAt: 1000, status}))}})}}},
    };
    vm.runInNewContext(body + ';this.watch=psWatchKitchen', ctx);
    await ctx.watch('o1', 1000);
    return toasts;
  };
  assert.deepEqual(await run([['completed']]), []);                                  // printed: nothing to say
  assert.deepEqual(await run([['retrying'], ['retrying'], ['completed']]), ['danger', 'danger', 'success']);
  assert.equal((await run([['retrying']])).length, 30);                              // stays up for 90 s, then stops
  assert.ok(renderer.includes('void psWatchKitchen(order.id, psSentAt);'));
});
