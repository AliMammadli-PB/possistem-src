'use strict';

const { isIPv4 } = require('node:net');
const { networkInterfaces } = require('node:os');
const { endpoint, post } = require('./fiscal.cjs');

const MAX_NETWORKS = 4;
const CONCURRENCY = 32;
const PROBE_MS = 550;
const FISCAL_INFO_REQUEST = JSON.stringify({ operationId: 'getInfo', version: 1 });
const numericIp = (ip) => ip.split('.').reduce((number, octet) => number * 256 + Number(octet), 0);
const dottedIp = (ip) => [ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255].join('.');

function addressesFor(current, interfaces) {
  const addresses = new Set([endpoint(current), endpoint('127.0.0.1')]);
  const seen = new Set();
  for (const items of Object.values(interfaces)) {
    for (const { address, netmask, internal } of items || []) {
      if (internal || !isIPv4(address) || !isIPv4(netmask)) continue;
      let local;
      try { local = endpoint(address); } catch { continue; }
      const mask = Math.max(numericIp(netmask), 0xffffff00);
      const network = (numericIp(address) & mask) >>> 0;
      const key = `${network}/${mask}`;
      if (seen.has(key)) continue;
      if (seen.size >= MAX_NETWORKS) return [...addresses];
      seen.add(key);
      addresses.add(local);
      const broadcast = network + (0xffffffff - mask);
      const pointToPoint = broadcast - network <= 1;
      for (let ip = network + Number(!pointToPoint); ip <= broadcast - Number(!pointToPoint); ip++) {
        addresses.add(endpoint(dottedIp(ip)));
      }
    }
  }
  return [...addresses];
}

const text = (value) => typeof value === 'string' ? value.trim().slice(0, 100) : '';

function fiscalDevice(info, address) {
  const id = text(info?.cashbox_factory_number), factory = text(info?.cashregister_factory_number);
  if (!id || !factory || !text(info?.firmware_version)) return null;
  return { endpoint: address, id, factoryNumber: factory.toLowerCase() === 'all' ? '' : factory, label: text(info.object_name) || text(info.cashregister_model) };
}

async function discoverFiscal(current, { interfaces = networkInterfaces(), transport = post } = {}) {
  const addresses = addressesFor(current, interfaces);
  const results = new Array(addresses.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, addresses.length) }, async () => {
    while (cursor < addresses.length) {
      const index = cursor++, address = addresses[index];
      try {
        const { status, json } = await transport(address, FISCAL_INFO_REQUEST, PROBE_MS);
        if (status === 200 && json?.code === 0) results[index] = fiscalDevice(json.data, address);
      } catch { /* This address did not answer as an NBA FiscalService. */ }
    }
  }));
  const devices = new Map();
  for (const device of results) if (device && !devices.has(device.id)) devices.set(device.id, device);
  return [...devices.values()];
}

/** Check only the selected terminal or its paired address. Never broadcast its API key. */
function bankAddresses(fiscalAddress, configuredAddress, previousFiscalAddress) {
  const host = new URL(fiscalAddress).hostname;
  if (!configuredAddress) return ['8885', '9999'].map((port) => endpoint(`${host}:${port}`));
  const bank = new URL(configuredAddress);
  if (previousFiscalAddress && bank.hostname === new URL(previousFiscalAddress).hostname) return [endpoint(`${host}:${bank.port}`)];
  return [configuredAddress];
}

module.exports = { discoverFiscal, fiscalDevice, bankAddresses };
