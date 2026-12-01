// node waiter/paircode.qa.cjs waiter/phones.cjs  (absolute or ./ path): pair-by-code at the till.
const assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const phones = require(path.resolve(process.argv[2] || path.join(__dirname, 'phones.cjs')));
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pc-')), 'p.json');
const lan = phones({ file, invoke: async () => ({ success: true, data: {} }) });
const call = (body, ip = '10.0.0.9') => new Promise(r => { const res = { writeHead(c) { this.c = c; }, end(b) { r([this.c, JSON.parse(b)]); } }; assert.equal(lan.serve({ method: 'POST', url: '/pair', headers: {}, socket: { remoteAddress: ip } }, res, JSON.stringify(body)), true); });
(async () => {
  assert.equal((await call({ code: '000000' }))[0], 404);            // off: nothing to hand out
  const cfg = lan.config('enable', { addresses: ['10.0.0.5:43180'], name: 'Test' });
  assert.match(cfg.pairCode, /^\d{6}$/);
  assert.equal(lan.config('get', { addresses: ['10.0.0.5:43180'] }).pairCode, cfg.pairCode); // stable within its life
  const [c, out] = await call({ code: cfg.pairCode });
  assert.equal(c, 200); assert.equal(JSON.parse(out.pairing).k.length, 64); assert.equal(out.pairing, cfg.pairing);
  const wrong = cfg.pairCode === '111111' ? '222222' : '111111';
  for (let i = 0; i < 4; i++) assert.equal((await call({ code: wrong }, '10.0.0.7'))[0], 403);
  assert.equal((await call({ code: wrong }, '10.0.0.7'))[0], 403);   // 5th miss locks this address
  assert.equal((await call({ code: cfg.pairCode }, '10.0.0.7'))[0], 429);
  for (let i = 0; i < 15; i++) await call({ code: wrong }, '10.0.1.' + i); // 20 misses in all burn the code
  assert.equal((await call({ code: cfg.pairCode }, '10.0.0.8'))[0], 403);
  assert.notEqual(lan.config('get', { addresses: ['10.0.0.5:43180'] }).pairCode, '');
  lan.config('disable', {}); assert.equal((await call({ code: cfg.pairCode }))[0], 404);
  console.log('paircode PASS');
})();
