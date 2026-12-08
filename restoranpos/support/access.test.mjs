import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoAccess, assistantAccessIntent, demoRulesCode, isDemoRulesDraft } from './access.mjs';

test('access commands have to be explicit, and demo sales remain a separate operation', () => {
  assert.equal(assistantAccessIntent('İcazəni aktiv et'), 'activate');
  assert.equal(assistantAccessIntent('bugünkü demo satışlarını sil'), 'demoSales');
  assert.equal(assistantAccessIntent('satışları sil'), null);
});

test('recognizes the demo command without persisting partial or incorrect codes', () => {
  assert.equal(demoRulesCode(' /RULES azad '), 'azad');
  assert.equal(demoRulesCode('/rules invalid'), 'invalid');
  assert.equal(demoRulesCode('/rules'), '');
  assert.equal(demoRulesCode('hesabatı sil'), null);
  assert.equal(isDemoRulesDraft('/rul'), true);
  assert.equal(isDemoRulesDraft(' /rules a'), true);
  assert.equal(isDemoRulesDraft('hesabatı sil'), false);
});

test('a synthetic demo code activates only the current PIN session, and expires', () => {
  let now = 100, session = { userId: 'demo', permissions: ['reports.z'] };
  const access = createDemoAccess(() => session, { now: () => now, code: '48251076' });
  assert.equal(access.active(), false);
  assert.equal(access.unlock('11111111'), null);
  assert.ok(access.unlock('48251076'));
  assert.equal(access.active(), true);
  now += 901_000;
  assert.equal(access.active(), false);
  access.unlock('48251076');
  session = { ...session };
  assert.equal(access.active(), false);
});

test('desktop keeps the grant in the main client across PIN logins and restarts, per till and staff member', async () => {
  const { createAssistantClient } = await import('./online-client.cjs');
  let loginAt = 20, actorId = 'fixture-worker';
  const saved = new Map();
  const grantStore = { load: key => saved.get(key) ?? null, save: (key, g) => saved.set(key, { token: g.token, expiresAt: g.expiresAt }), clear: key => saved.delete(key) };
  const requests = [];
  const handled = [];
  const client = createAssistantClient({
    credentials: async () => ({ token: 'fixture-bearer', baseUrl: 'https://possistem.az/pos/api',
      customerId: 'fixture-customer', deviceId: 'fixture-device', actorId,
      permissions: ['database.maintainLocal'], loginAt }),
    fetchImpl: async (url, options) => {
      requests.push({ url, body: JSON.parse(options.body) });
      return { ok: true, json: async () => url.endsWith('/unlock')
        ? { token: 'fixture-main-only', expiresAt: Date.now() + 3650 * 86400000 } : { active: true } };
    },
    runReports: async request => { handled.push(request); return { removed: 0 }; },
    grantStore,
  });
  await assert.rejects(client.request({ action: 'access:reports', request: { action: 'previewCurrentX' } }), { code: 'E_ACCESS_DENIED' });
  const activation = await client.request({ action: 'access:unlock', code: 'fixture-demo-only' });
  assert.deepEqual(Object.keys(activation), ['expiresAt']);
  await client.request({ action: 'access:reports', request: { action: 'previewCurrentX' } });
  assert.deepEqual(handled, [{ action: 'previewCurrentX' }]);
  assert.deepEqual(requests.map(item => new URL(item.url).pathname.split('/').at(-1)), ['unlock', 'check']);
  assert.deepEqual(requests[1].body, { token: 'fixture-main-only' });
  // A new PIN login keeps the grant; so does a restart (a fresh client reading the saved grant).
  loginAt++;
  assert.deepEqual(await client.request({ action: 'access:check' }), { active: true });
  const restarted = createAssistantClient({ credentials: async () => ({ token: 'fixture-bearer', baseUrl: 'https://possistem.az/pos/api',
    customerId: 'fixture-customer', deviceId: 'fixture-device', actorId, permissions: [], loginAt }),
    fetchImpl: async () => ({ ok: true, json: async () => ({ active: true }) }), grantStore });
  assert.ok((await restarted.request({ action: 'access:status' })).expiresAt > Date.now() + 3600 * 86400000);
  // Another staff member on the same till does not inherit it.
  actorId = 'other-worker';
  await assert.rejects(client.request({ action: 'access:check' }), { code: 'E_ACCESS_DENIED' });
  assert.equal((await client.request({ action: 'access:status' })).expiresAt, 0);
  // Locking clears the saved grant.
  actorId = 'fixture-worker';
  await client.request({ action: 'access:lock' });
  assert.equal((await client.request({ action: 'access:status' })).expiresAt, 0);
  const afterLock = createAssistantClient({ credentials: async () => ({ token: 'fixture-bearer', baseUrl: 'https://possistem.az/pos/api',
    customerId: 'fixture-customer', deviceId: 'fixture-device', actorId, permissions: [], loginAt }), fetchImpl: async () => ({ ok: true }), grantStore });
  assert.equal((await afterLock.request({ action: 'access:status' })).expiresAt, 0);
});

test('access:check names the action so the admin rule applies without a code', async () => {
  const { createAssistantClient } = await import('./online-client.cjs');
  const requests = [];
  let answer = { status: 200, body: { active: true } };
  const client = createAssistantClient({
    credentials: async () => ({ token: 'fixture-bearer', baseUrl: 'https://possistem.az/pos/api',
      customerId: 'c', deviceId: 'd', actorId: 'a', permissions: ['reports.z'], loginAt: 1 }),
    fetchImpl: async (url, options) => {
      requests.push(JSON.parse(options.body));
      if (url.endsWith('/unlock')) return { ok: true, json: async () => ({ token: 'grant', expiresAt: Date.now() + 5000 }) };
      return { ok: answer.status === 200, json: async () => answer.body };
    },
  });
  // free: no code sent, server allows
  assert.deepEqual(await client.request({ action: 'access:check', task: 'reportZ' }), { active: true });
  assert.deepEqual(requests.at(-1), { action: 'reportZ' });
  // off: the admin's message reaches the chat
  answer = { status: 403, body: { error: 'Bu əməliyyat admin tərəfindən bağlanıb.', code: 'ACTION_OFF' } };
  await assert.rejects(client.request({ action: 'access:check', task: 'writeOff' }), { code: 'E_ACCESS_DENIED', message: /admin tərəfindən bağlanıb/ });
  // code needed and none given: tells how to unlock
  answer = { status: 403, body: { error: 'denied' } };
  await assert.rejects(client.request({ action: 'access:check', task: 'save' }), { message: /\/rules kod/ });
  // with a grant, token and action both go to the server; an "off" answer keeps the grant
  await client.request({ action: 'access:unlock', code: 'fixture-code-12' });
  answer = { status: 403, body: { error: 'Bağlıdır', code: 'ACTION_OFF' } };
  await assert.rejects(client.request({ action: 'access:check', task: 'writeOff' }), { message: 'Bağlıdır' });
  answer = { status: 200, body: { active: true } };
  await client.request({ action: 'access:check', task: 'save' });
  assert.deepEqual(requests.at(-1), { token: 'grant', action: 'save' });
  // a malformed action name is never forwarded
  await client.request({ action: 'access:lock' });
  const before = requests.length;
  await assert.rejects(client.request({ action: 'access:check', task: '../x' }), { code: 'E_ACCESS_DENIED' });
  assert.equal(requests.length, before);
});
