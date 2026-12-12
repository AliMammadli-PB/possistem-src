const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveEdition, acceptsLicense } = require('../electron/edition.cjs');
test('Çörək POS uses independent storage, updater, and license identity', () => {
  const bakery = resolveEdition('corek');
  const market = resolveEdition();
  assert.equal(bakery.product, 'corek');
  assert.equal(bakery.label, 'Çörək POS');
  assert.notEqual(bakery.dataFolder, market.dataFolder);
  assert.notEqual(bakery.appId, market.appId);
  assert.equal(bakery.feed, 'https://possistem.az/corekpos/updates/');
  assert.equal(acceptsLicense(bakery, {product:'market',vertical:'corek'}), true);
  assert.equal(acceptsLicense(bakery, {product:'market'}), false);
  assert.equal(acceptsLicense(bakery, {product:'market',vertical:'aptek'}), false);
  assert.equal(acceptsLicense(market, {}), true);
});

test('login requests the same product as the installer', async () => {
  const { tenantLogin } = require('../electron/tenant-auth.cjs');
  const run = (product) => tenantLogin({
    endpoint: 'https://fixture.invalid/tenant/login', email:'user@example.invalid', password:'fixture', hwid:'fixture-hwid', product,
    fetchImpl: async (_url, init) => new Response(JSON.stringify({token:JSON.parse(init.body).product,customer:{id:'fixture'}})),
  });
  assert.equal((await run('corek')).token, 'corek');
  assert.equal((await run(undefined)).token, 'market');
});
