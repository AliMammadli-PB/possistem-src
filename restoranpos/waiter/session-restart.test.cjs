'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inflateRawSync } = require('node:zlib');
const { test } = require('node:test');
const createPhones = require('./phones.cjs');

test('phone sessions survive a POS restart and still honor logout and PIN replacement', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'possistem-phone-sessions-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'phones.json');
  const start = () => createPhones({ file, invoke: async (method, _data, options) => {
    assert.equal(options.actor.userId, 'elvin');
    return { success: true, data: method === 'staff.identity'
      ? { fullName: 'Elvin', role: 'waiter', permissions: ['order.create'] }
      : { tables: [{ id: 't1' }] } };
  } });
  let till = start();
  const staff = pin => till.config('staff', { waiters: [{ id: 'elvin' }], staff: { userId: 'elvin', pin } });
  till.config('enable');
  staff('482613');
  async function call(method, payload = {}, session = '') {
    const body = JSON.stringify({ method, payload }), ts = String(Date.now());
    const r = await till.relay({ method: 'POST', path: '/rpc', body, ts, sig: till.sign(ts, body), session });
    assert.equal(r.status, 200);
    return JSON.parse(inflateRawSync(Buffer.from(r.z, 'base64')));
  }
  const login = async pin => {
    const r = await call('auth.phonePin', { pin, device: 'test-phone' });
    assert.equal(r.success, true);
    return r.data.token;
  };
  const first = await login('482613');
  assert.ok(!fs.readFileSync(file, 'utf8').includes(first), 'the raw session token must never be stored at the till');
  till = start();
  assert.equal((await call('phone.me', {}, first)).success, true);
  assert.equal((await call('tables.list', {}, first)).data.tables[0].id, 't1');
  assert.equal((await call('auth.logout', {}, first)).success, true);
  till = start();
  assert.equal((await call('phone.me', {}, first)).error.code, 'E_UNAUTHORIZED');

  const second = await login('482613');
  staff('691427');
  till = start();
  assert.equal((await call('phone.me', {}, second)).error.code, 'E_UNAUTHORIZED');
  const third = await login('691427');
  till.config('rotate');
  till = start();
  assert.equal((await call('phone.me', {}, third)).error.code, 'E_UNAUTHORIZED');
});
