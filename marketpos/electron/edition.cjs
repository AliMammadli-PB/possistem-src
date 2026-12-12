'use strict';

const market = Object.freeze({
  product: 'market',
  label: 'Market POS',
  name: 'MarketPos',
  dataFolder: 'MarketPOS',
  appId: 'com.cyberplus.market.pos',
  installationId: 'market-pos',
  feed: 'https://possistem.az/marketpos/updates/',
});
const corek = Object.freeze({
  product: 'corek',
  label: 'Çörək POS',
  name: 'CorekPos',
  dataFolder: 'CorekPOS',
  appId: 'az.possistem.corek.pos',
  installationId: 'corek-pos',
  feed: 'https://possistem.az/corekpos/updates/',
});

function resolveEdition(id) {
  if (id === 'corek') return corek;
  if (id === undefined || id === 'market') return market;
  throw new Error('POS buraxılışı tanınmır');
}

function acceptsLicense(edition, features) {
  return edition.product === 'market' || (features?.product === 'market' && features?.vertical === edition.product);
}

module.exports = { resolveEdition, acceptsLicense };
