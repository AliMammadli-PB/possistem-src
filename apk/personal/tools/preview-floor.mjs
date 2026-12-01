// Local, disposable fixtures for reviewing the actual Android WebView UI in a browser.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const www = fileURLToPath(new URL('../app/src/main/assets/www/', import.meta.url));
const user = { fullName: 'Elvin Məmmədov' };
const restaurant = 'Dadlı Restoran';
const assigned = ['zal-1', 'zal-2', 'zal-3', 'zal-4', 'zal-5', 'zal-6', 'terras-1'];
const time = minutes => Date.now() - minutes * 60_000;

const tables = [
  ['zal-1', 'Masa 1', 4, 0],
  ['zal-2', 'Masa 2', 4, 4270, 18, 3],
  ['zal-3', 'Masa 3', 6, 6350, 12, 4],
  ['zal-4', 'Masa 4', 2, 0],
  ['zal-5', 'Masa 5', 6, 8150, 43, 5],
  ['zal-6', 'Masa 6', 4, 3080, 34, 2],
  ['zal-7', 'Masa 7', 8, 0],
  ['zal-8', 'Masa 8', 4, 2480, 9, 2],
  ['terras-1', 'Terras 1', 2, 0],
  ['terras-2', 'Terras 2', 4, 3920, 15, 3],
  ['terras-3', 'Terras 3', 6, 0],
  ['terras-4', 'Terras 4', 2, 0],
].map(([id, label, seats, totalMinor, minutes, guestCount]) => {
  const areaId = id.split('-')[0];
  return {
    id, label, seats, areaId, areaName: areaId === 'zal' ? 'Əsas zal' : 'Terras',
    totalMinor, guestCount, orderId: totalMinor ? 'order-' + id : '',
    openedAt: minutes ? time(minutes) : null, billPrinted: id === 'zal-6',
    waiterName: assigned.includes(id) ? user.fullName : 'Nigar Əliyeva',
  };
});

const notes = [
  { kind: 'ready', tableId: 'zal-3', title: 'Masa 3 · Yemək hazırdır', body: 'Tikə kabab', at: time(0) },
  { kind: 'call', tableId: 'zal-4', title: 'Masa 4 · Qonaq çağırır', body: 'Qonaq masaya yaxınlaşmağınızı istəyir', at: time(0) },
  { kind: 'bill', tableId: 'zal-5', title: 'Masa 5 · Hesab istəyir', body: 'Qonaq hesabı istəyir', at: time(0) },
];

const menu = [
  { id: 'kabab', categoryId: 'isti', nameAz: 'Tikə kabab', priceMinor: 1400, available: true },
  { id: 'borani', categoryId: 'isti', nameAz: 'Balqabaq boranısı', priceMinor: 900, available: true },
  { id: 'dovga', categoryId: 'isti', nameAz: 'Dovğa', priceMinor: 450, available: true },
];
const replies = {
  'phone.me': () => ({ tables: assigned, permissions: ['order.create'] }),
  'tables.list': () => ({ tables }),
  'catalog.categories': () => ({ categories: [{ id: 'isti', nameAz: 'İsti yeməklər' }] }),
  'catalog.products': () => ({ products: menu }),
  'catalog.modifierGroups': () => ({ groups: [] }),
  'orders.get': payload => {
    const t = tables.find(({ orderId }) => orderId === payload.orderId);
    return { order: { totalMinor: t?.totalMinor, subtotalMinor: t?.totalMinor,
      items: t ? [{ id: t.orderId, name: 'Masa sifarişi', quantity: 1, status: t.id === 'zal-3' ? 'ready' : 'sent', lineTotalMinor: t.totalMinor }] : [] } };
  },
};

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2',
};
const preview = `<!doctype html>
<html lang="az"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Masalar · POSSİSTEM Ofisiant önizləməsi</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#e3e8f0;color:#253c77;font:14px system-ui,sans-serif}
  main{display:grid;justify-items:center;align-content:start;gap:12px;min-height:100dvh;padding:16px}
  header{width:min(100%,412px);display:flex;align-items:baseline;justify-content:space-between;gap:12px}
  strong{font-size:16px} header span{font-size:12px}
  iframe{display:block;width:min(100%,412px);height:min(850px,calc(100dvh - 64px));border:1px solid #bac8dd;border-radius:18px;background:#f1f4f8}
  @media(max-width:500px){main{padding:0;gap:0}header{width:100%;padding:8px 12px}iframe{width:100%;height:calc(100dvh - 38px);border:0;border-radius:0}}
</style>
<main><header><strong>POSSİSTEM Ofisiant</strong><span>Demo masalar · Yerli önizləmə</span></header>
<iframe src="/phone/" title="Ofisiant tətbiqi · Masalar"></iframe></main></html>`;

const port = Number(process.env.WAITER_PREVIEW_PORT || 5373);
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (code, data, type = types['.html']) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(data);
  };
  const json = data => send(200, JSON.stringify(data), 'application/json');
  try {
    if (req.method === 'POST' && url.pathname === '/__bridge') {
      let raw = '';
      for await (const part of req) {
        raw += part;
        if (raw.length > 64_000) return send(413, 'Sorğu çox böyükdür');
      }
      const { body } = JSON.parse(raw);
      if (!body) return json({});
      const run = Object.hasOwn(replies, body.method) && replies[body.method];
      return json(run ? { success: true, data: run(body.payload) }
        : { success: false, error: { message: 'Bu əməliyyat demo önizləməsində mövcud deyil' } });
    }
    if (req.method !== 'GET') return send(405, 'Metod dəstəklənmir');
    if (url.pathname === '/') return send(200, preview);
    if (url.pathname === '/phone/') {
      const state = { paired: true, session: 'preview', restaurant, user };
      const demoNotes = notes.map(note => ({ ...note, at: time(1) }));
      const seed = { 'ps-state': state, 'ps-notes': demoNotes, 'ps-tables': assigned, 'ps-perms': ['order.create'] };
      const code = `<script>Object.entries(${JSON.stringify(seed)}).forEach(([key, value]) => localStorage.setItem(key, JSON.stringify(value)));</script>`;
      const page = await readFile(resolve(www, 'index.html'), 'utf8');
      return send(200, page.replace('<body>', '<body>' + code));
    }
    if (!url.pathname.startsWith('/phone/')) return send(404, 'Tapılmadı');
    const file = resolve(www, decodeURIComponent(url.pathname.slice('/phone/'.length)));
    const type = types[extname(file)];
    if (!file.startsWith(resolve(www) + sep) || !type) return send(404, 'Tapılmadı');
    return send(200, await readFile(file), type);
  } catch {
    return send(404, 'Tapılmadı');
  }
}).listen(port, '127.0.0.1', () => console.log(`Masalar · http://127.0.0.1:${port}/`));
