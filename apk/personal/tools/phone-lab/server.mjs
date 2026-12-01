import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const www = fileURLToPath(new URL('../../app/src/main/assets/www/', import.meta.url));
const testHost = fileURLToPath(new URL('../../../trial-access-20261030/source/restoranpos/waiter/phone-host.mjs', import.meta.url));
const port = Number(process.env.PHONE_LAB_PORT || 5374);
const bridgePort = Number(process.env.PHONE_LAB_BRIDGE_PORT || 5376);
const corePort = Number(process.env.PHONE_LAB_CORE_PORT || 43742);
const bridge = 'http://127.0.0.1:' + bridgePort;
const roles = {
  waiter: { name: 'Ofisiant', desc: 'Masalar və sifarişlər', icon: 'hand-platter', pin: '482613' },
  cashier: { name: 'Kassir', desc: 'Açıq hesablar və ödəniş', icon: 'receipt-text', pin: '604817' },
  kitchen: { name: 'Mətbəx', desc: 'Sifarişlər və hazırlıq', icon: 'chef-hat', pin: '370248' },
  manager: { name: 'Menecer', desc: 'Növbə və işçilər', icon: 'users', pin: '926184' },
  administrator: { name: 'Administrator', desc: 'Rollar və səlahiyyətlər', icon: 'settings', pin: '815293' },
  owner: { name: 'Sahibkar', desc: 'Satış və restoran hesabatları', icon: 'chart-column', pin: '815293' },
};
const challenges = new Map();
let scenario = 'online';
let alertFixture;
const lostReply = { success: false, error: { code: 'E_NETWORK', message: 'Test bağlantısı kəsildi' } };
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2',
};
const localFiles = new Set(['index.html', 'gate.html', 'lab.css', 'gate.js', 'workspace.js', 'scenarios.js', 'architecture.html', 'architecture.png', 'architecture-dark.png']);
const send = (res, code, body, type) => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
};
const json = (res, code, body) => send(res, code, JSON.stringify(body), 'application/json');

async function readBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('JSON tələb olunur');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 256_000) throw new Error('Sorğu çox böyükdür');
  }
  return JSON.parse(raw);
}

async function forward(message, signal) {
  const response = await fetch(bridge + '/__bridge', { method: 'POST', body: JSON.stringify(message), signal });
  return response.json();
}

const server = createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (req.method === 'POST' && pathname === '/lab/pin') {
      const { pin } = await readBody(req);
      if (pin !== '123456') return json(res, 401, { error: 'PIN uyğun gəlmədi' });
      const now = Date.now();
      for (const [key, expires] of challenges) if (expires < now) challenges.delete(key);
      const challenge = randomUUID();
      challenges.set(challenge, now + 5 * 60_000);
      const choices = Object.entries(roles).map(([id, { name, desc, icon }]) => ({ id, name, desc, icon }));
      return json(res, 200, { challenge, choices });
    }
    if (req.method === 'POST' && pathname === '/lab/role') {
      const { challenge, role, device, previous } = await readBody(req);
      if (!Object.hasOwn(roles, role) || !challenges.has(challenge) || challenges.get(challenge) < Date.now()) {
        return json(res, 401, { error: 'Rol seçmək üçün test PIN-ini yenidən daxil edin' });
      }
      challenges.delete(challenge);
      if (previous) await forward({ path: '/rpc', session: previous, body: { method: 'auth.logout', payload: {} } }, AbortSignal.timeout(8_000));
      const data = await forward({ path: '/rpc', body: { method: 'auth.phonePin', payload: {
        pin: roles[role].pin, device, model: 'Personal · Yerli sınaq',
      } } }, AbortSignal.timeout(8_000));
      if (!data.success) return json(res, 400, { error: data.error?.message || 'Test kassası giriş vermədi' });
      return json(res, 200, { ...data.data, role, title: roles[role].name });
    }
    if (req.method === 'POST' && pathname === '/lab/scenario') {
      if (req.headers.origin !== 'http://127.0.0.1:' + port) return json(res, 403, {});
      const { mode } = await readBody(req);
      if (mode === 'alerts') {
        alertFixture ||= fetch(bridge + '/__test?kind=alerts', { signal: AbortSignal.timeout(10_000) })
          .then(r => r.ok, () => false);
        const ready = await alertFixture;
        if (!ready) alertFixture = null;
        return json(res, ready ? 200 : 502, { mode });
      }
      if (mode === 'price') {
        const result = await fetch(bridge + '/__test?kind=price', { signal: AbortSignal.timeout(10_000) });
        return json(res, result.ok ? 200 : 502, { mode });
      }
      if (!['online', 'offline', 'drop-accept'].includes(mode)) return json(res, 400, {});
      scenario = mode;
      return json(res, 200, { mode });
    }
    if (req.method === 'POST' && pathname === '/__bridge') {
      // The existing WebView bridge sends plain JSON via fetch, without an explicit JSON content type.
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 256_000) return json(res, 413, { error: 'Sorğu çox böyükdür' });
      }
      const message = JSON.parse(body);
      if (message.path !== '/rpc' && !/^\/events\?since=-?\d+$/.test(message.path)) return json(res, 400, {});
      if (message.body?.method === 'auth.phonePin') return json(res, 403, { success: false, error: { message: 'Rol seçimi ilə daxil olun' } });
      if (scenario === 'offline') return json(res, 200, lostReply);
      const drop = scenario === 'drop-accept' && message.body?.method === 'waiter.accept';
      if (drop) scenario = 'online';
      const answer = await forward(message, AbortSignal.timeout(33_000));
      return json(res, 200, drop && answer.success ? lostReply : answer);
    }
    if (req.method !== 'GET') return send(res, 405, '', 'text/plain');
    if (pathname === '/' || pathname === '/phone/') {
      return send(res, 200, await readFile(resolve(here, pathname === '/' ? 'index.html' : 'gate.html')), types['.html']);
    }
    if (pathname === '/phone/workspace/') {
      const index = await readFile(resolve(www, 'index.html'), 'utf8');
      const html = index.replace('<head>', '<head><base href="/assets/"><script src="/lab/workspace.js"></script>')
        .replace('</head>', '<link rel="stylesheet" href="/lab/lab.css"></head>');
      return send(res, 200, html, types['.html']);
    }
    const isLocal = pathname.startsWith('/lab/');
    const prefix = isLocal ? '/lab/' : '/assets/';
    if (!pathname.startsWith(prefix)) return send(res, 404, '', 'text/plain');
    const relative = pathname.slice(prefix.length);
    const root = isLocal ? here : www;
    const file = resolve(root, relative);
    const type = types[extname(file)];
    if (!file.startsWith(resolve(root) + sep) || !type || (isLocal && !localFiles.has(relative))) return send(res, 404, '', 'text/plain');
    return send(res, 200, await readFile(file), type);
  } catch (error) {
    if (req.method === 'POST') return json(res, 502, { success: false, error: { code: 'E_NETWORK', message: 'Yerli test kassası cavab vermir' } });
    return send(res, 404, '', 'text/plain');
  }
});

let stopping = false;
const host = spawn(process.execPath, [testHost, '--lab', '--www', www, '--port', String(corePort), '--ui', String(bridgePort)], { stdio: ['ignore', 'pipe', 'inherit'] });
host.stdout.resume(); // The host prints its demo account list on startup.
host.on('exit', (code, signal) => {
  if (!server.listening) console.error('Test kassası başladıla bilmədi:', code ?? signal);
  server.close();
  process.exitCode = stopping ? 0 : code ?? 1;
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  stopping = true;
  host.kill();
  server.closeAllConnections();
  server.close();
});
let pairingReady = false;
for (let attempt = 0; attempt < 45 && host.exitCode === null; attempt += 1) {
  try {
    const response = await fetch(bridge + '/__pairing', { signal: AbortSignal.timeout(1000) });
    pairingReady = response.ok;
  } catch {}
  if (pairingReady) break;
  await new Promise(r => setTimeout(r, 1000));
}
if (!pairingReady) {
  host.kill();
  throw new Error('Test kassası cavab vermədi. Restoran POS test nüvəsini və Wine quraşdırmasını yoxlayın.');
}
server.on('error', error => {
  host.kill();
  console.error(error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log(`Personal test · http://127.0.0.1:${port}/`));
