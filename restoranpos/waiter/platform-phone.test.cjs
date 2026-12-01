'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inflateRawSync } = require('node:zlib');
const { test } = require('node:test');
const createPhones = require('./phones.cjs');
const { createPlatformAuth } = require('../auth/platform-superadmin.cjs');
const proof = require('../out/main/superadmin-record.cjs');

test('paired phones use the signed platform PIN without creating a staff or till session', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'possistem-platform-phone-'));
  const file = path.join(directory, 'phones.json');
  const pairingContext = { customerId: 'test-restaurant', deviceId: 'test-till' };
  const signing = crypto.generateKeyPairSync('ed25519');
  const issuer = signing.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  const randomPin = () => String(crypto.randomInt(0, 10 ** 10)).padStart(10, '0');
  const pin = randomPin();
  const replacement = pin.startsWith('1') ? '2' + pin.slice(1) : '1' + pin.slice(1);

  function signedPin(value, updatedAt) {
    const payload = { type: 'possistem-superadmin', ...pairingContext, issuedAt: Date.now(), updatedAt,
      kdf: 'scrypt', N: 131072, prefixN: 16384, r: 8, p: 1 };
    for (const [input, n, saltName, hashName] of [[value, payload.N, 'salt', 'hash'],
      [value.slice(0, 4), payload.prefixN, 'prefixSalt', 'prefixHash']]) {
      const salt = crypto.randomBytes(16);
      payload[saltName] = salt.toString('hex');
      payload[hashName] = crypto.scryptSync(input, salt, 32, { N: n, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }).toString('hex');
    }
    return { payload, signature: crypto.sign(null, Buffer.from(JSON.stringify(payload)), signing.privateKey).toString('hex') };
  }

  try {
    let record = signedPin(pin, 1);
    const fail = (code, message) => ({ success: false, error: { code, message } });
    const supported = createPlatformAuth({
      ...proof, fail, keys: () => [issuer], context: async () => pairingContext,
      load: async () => null, fetch: async () => record, save: async () => {},
      session: () => null, invoke: () => assert.fail('Phone verification started a desktop session'),
    });
    const bridge = createPhones({ file, verifyPlatformPin: p => supported.verifyPhonePin(p),
      invoke: () => assert.fail('Platform verification invoked employee RPC') });
    const pairing = JSON.parse(bridge.config('enable', { addresses: ['10.0.2.2:43180'] }).pairing);
    const key = crypto.createPublicKey({ key: Buffer.from(pairing.ak, 'base64'), type: 'spki', format: 'der' });
    function seal(value, at = Date.now()) {
      const nonce = crypto.randomBytes(32).toString('hex');
      const claim = { pin: value, nonce, at };
      const envelope = crypto.publicEncrypt({ key, oaepHash: 'sha256',
        oaepLabel: Buffer.from('possistem-phone-platform-pin-v1') }, Buffer.from(JSON.stringify(claim))).toString('base64');
      return { nonce, envelope };
    }
    async function call(method, payload = {}, sign = true) {
      const body = JSON.stringify({ method, payload }), ts = String(Date.now());
      const r = await bridge.relay({ method: 'POST', path: '/rpc', body, ts, sig: sign ? bridge.sign(ts, body) : '' });
      return { status: r.status, ...JSON.parse(inflateRawSync(Buffer.from(r.z, 'base64'))) };
    }
    const verify = ({ envelope }) => call('auth.phonePlatformPin', { envelope });
    assert.equal((await call('auth.phonePlatformPin', seal(pin), false)).status, 401);
    assert.equal((await call('auth.phonePlatformPin', { pin })).error.code, 'E_VALIDATION');
    assert.equal((await verify(seal(pin, Date.now() - 600_000))).error.code, 'E_VALIDATION');
    assert.equal((await verify(seal(replacement))).error.code, 'E_AUTH');
    const request = seal(pin);
    const result = await verify(request);
    assert.deepEqual(result.data, { proof: request.nonce });
    assert.equal((await verify(request)).error.code, 'E_AUTH');
    assert.equal((await call('phone.me')).error.code, 'E_UNAUTHORIZED');

    record = signedPin(replacement, 2);
    assert.equal(await supported.accept(record, pairingContext), true);
    assert.equal((await verify(seal(pin))).error.code, 'E_AUTH');
    const changed = seal(replacement);
    assert.deepEqual((await verify(changed)).data, { proof: changed.nonce });
    assert.equal(await supported.accept(null, pairingContext), true);
    assert.equal((await verify(seal(replacement))).error.code, 'E_PLATFORM_PIN_UNAVAILABLE');
    assert.equal(await supported.accept(record, pairingContext), true);

    for (let i = 0; i < 5; i++) assert.equal((await verify(seal(pin))).error.code, 'E_AUTH');
    assert.equal((await verify(seal(replacement))).error.code, 'E_PIN_LOCKED');
    const panel = bridge.config('get', {});
    assert.ok(panel.journal.some(e => e.admin && e.ok));
    for (const value of [pin, replacement, request.envelope, request.nonce]) {
      assert.ok(!fs.readFileSync(file, 'utf8').includes(value));
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
