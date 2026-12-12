const { test } = require('node:test');
const assert = require('node:assert/strict');
const { periodRange, createCorekAssistant } = require('../electron/corek-assistant.cjs');

test('today starts at midnight in Baku', () => {
  const now = Date.parse('2026-12-12T07:08:00Z');
  assert.deepEqual(periodRange('today', now), {from: Date.parse('2026-12-11T20:00:00Z'), to: now});
  assert.throws(() => periodRange('unlimited', now));
});

test('assistant never executes a write or leaks session secrets to the renderer', async () => {
  let dispatched = 0;
  const chat = createCorekAssistant({
    credentials: async () => ({ token:'private', actorId:'actor', deviceId:'device', customerId:'customer', canReport:true }),
    readSales: async () => { dispatched++; },
    request: async (route) => route === 'sessions' ? { protocol:1,sessionId:'id',secret:'secret' } :
      { protocol:1,task:{ protocol:1,id:'task',name:'reportZ',mutating:true,args:[] } },
  });
  await assert.rejects(chat('session', 'günü bağla', 'az'), /əlçatan deyil/);
  assert.equal(dispatched, 0);
});

test('a sales reply is returned only after the permitted local aggregate', async () => {
  let read = 0;
  const chat = createCorekAssistant({
    credentials: async () => ({ token:'private', actorId:'actor', deviceId:'device', customerId:'customer', canReport:true }),
    readSales: async () => { read++; return {revenueMinor:700,periodRefundsMinor:100}; },
    request: async (route, body) => {
      if (route==='sessions') return { protocol:1,sessionId:'id',secret:'secret' };
      if (route==='message') return { protocol:1,task:{protocol:1,id:'task',name:'sales',mutating:false,args:['today']} };
      assert.equal(body.outcome.value.report.sales.netMinor,600);
      return { protocol:1,reply:{body:'Xalis satış 6 AZN'} };
    },
  });
  assert.deepEqual(await chat('session','bu gün satış','az'), {body:'Xalis satış 6 AZN'});
  assert.equal(read,1);
});
