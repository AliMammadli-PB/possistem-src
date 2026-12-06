import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoAccess, assistantAccessIntent, demoRulesCode, isDemoRulesDraft, revealedLength } from './access.mjs';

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

test('a new reply reveals incrementally and finishes even for a long answer', () => {
  assert.equal(revealedLength(100, 0), 0);
  assert.ok(revealedLength(100, 200) > 0 && revealedLength(100, 200) < 100);
  assert.equal(revealedLength(10_000, 3220), 10_000);
});

test('desktop keeps the grant in the main client and clears it for a new PIN session', async () => {
  const { createAssistantClient } = await import('./online-client.cjs');
  let loginAt = 20;
  const requests = [];
  const handled = [];
  const client = createAssistantClient({
    credentials: async () => ({ token: 'fixture-bearer', baseUrl: 'https://possistem.az/pos/api',
      customerId: 'fixture-customer', deviceId: 'fixture-device', actorId: 'fixture-worker',
      permissions: ['database.maintainLocal'], loginAt }),
    fetchImpl: async (url, options) => {
      requests.push({ url, body: JSON.parse(options.body) });
      return { ok: true, json: async () => url.endsWith('/unlock')
        ? { token: 'fixture-main-only', expiresAt: Date.now() + 5000 } : { active: true } };
    },
    runReports: async request => { handled.push(request); return { removed: 0 }; },
  });
  await assert.rejects(client.request({ action: 'access:reports', request: { action: 'previewCurrentX' } }), { code: 'E_ACCESS_DENIED' });
  const activation = await client.request({ action: 'access:unlock', code: 'fixture-demo-only' });
  assert.deepEqual(Object.keys(activation), ['expiresAt']);
  await client.request({ action: 'access:reports', request: { action: 'previewCurrentX' } });
  assert.deepEqual(handled, [{ action: 'previewCurrentX' }]);
  assert.deepEqual(requests.map(item => new URL(item.url).pathname.split('/').at(-1)), ['unlock', 'check']);
  assert.deepEqual(requests[1].body, { token: 'fixture-main-only' });
  loginAt++;
  await assert.rejects(client.request({ action: 'access:check' }), { code: 'E_ACCESS_DENIED' });
});
