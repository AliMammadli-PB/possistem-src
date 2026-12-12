#!/usr/bin/env node
import { publishBrowserAssets } from '../../restoranpos/demo-web/browser-assets.mjs';
/**
 * Packs MarketPos for the possistem.az live demo:
 *   dist/ (the Vite build) + the market core built to WebAssembly + a bridge
 *   that stands in for Electron main.
 *
 *   npm run market:build            (from restoranpos/)
 *   node demo-web/build.mjs <out-dir> [wasm-build-dir]
 *
 * The WebAssembly core: source ~/.cache/emsdk/emsdk_env.sh, then
 *   emcmake cmake -S native -B native/build-wasm -G Ninja -DCMAKE_BUILD_TYPE=Release
 *   cmake --build native/build-wasm --target market_core_wasm
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../../restoranpos/node_modules/esbuild/lib/main.js';
import { brandBridge } from '../../brands/offline/brand.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.resolve(process.argv[2] ?? path.join(HERE, 'dist'));
const WASM = path.resolve(process.argv[3] ?? path.join(ROOT, 'native', 'build-wasm'));
const corek = process.env.VITE_POS_EDITION === 'corek';
const version = corek ? fs.readFileSync(path.join(ROOT, 'electron-builder.corek.yml'), 'utf8').match(/^  version: (\d+\.\d+\.\d+)$/m)?.[1] : JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
if (!version) throw new Error('Missing demo edition version');
const DIST = path.join(ROOT, corek ? 'dist-corek-demo' : process.env.VITE_BRAND === 'offline' ? 'dist-offline' : 'dist');

/**
 * Writes `content` under a content-addressed name. Cloudflare gives .js files
 * a 4-hour browser cache, so a fixed name (bridge.js) could pair yesterday's
 * bridge with today's UI; a new version now always has a new name.
 */
function publish(dir, name, content) {
  const ext = path.extname(name);
  const hashed = `${path.basename(name, ext)}-${createHash('sha256').update(content).digest('hex').slice(0, 10)}${ext}`;
  fs.writeFileSync(path.join(dir, hashed), content);
  return hashed;
}


for (const file of [path.join(DIST, 'index.html'), path.join(WASM, 'market-pos-core.wasm')]) {
  if (!fs.existsSync(file)) throw new Error(`missing ${file}`);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(DIST, OUT, { recursive: true, dereference: true });
const demo = path.join(OUT, 'demo');
fs.mkdirSync(demo, { recursive: true });
const wasm = publish(demo, 'market-pos-core.wasm', fs.readFileSync(path.join(WASM, 'market-pos-core.wasm')));
const loader = fs.readFileSync(path.join(WASM, 'market-pos-core.mjs'), 'utf8');
if (!loader.includes('"market-pos-core.wasm"')) throw new Error('core loader: wasm file name not found');
const core = publish(demo, 'market-pos-core.mjs', loader.replaceAll('"market-pos-core.wasm"', `"${wasm}"`));

// Seed sample records only in the browser build. Production keeps its empty defaults.
const sampleBundle = await build({entryPoints:[path.join(ROOT,corek?'src/bakery/demo.ts':'src/data.demo.ts')],bundle:true,write:false,format:'esm',platform:'node'});
const sampleModule = await import('data:text/javascript;base64,'+Buffer.from(sampleBundle.outputFiles[0].text).toString('base64'));
const snapshot = sampleModule.createDemoState();
// The public demo shows no alcohol or tobacco (owner's request, 2026-10-21); the desktop catalogue is unchanged.
const RESTRICTED_CATEGORIES = new Set(['Spirtli içkilər', 'Tütün']);
// Word start only (Azerbaijani suffixes allowed): keeps Narşərab sauce and Qəlyanaltı snacks.
const RESTRICTED_NAME = /(?<!\p{L})(pivə|pivo|beer|bira|şərab|wine|araq|vodka|votka|konyak|cognac|brendi|brandy|viski|whisk(e)?y|likör|liqueur|tekila|tequila|martini|siqaret|sigaret|cigarette|tütün|terea|iqos|heets|qəlyan(?!altı)|nargile|hookah|marlboro|winston|parliament|camel|vape)/iu;
snapshot.products = snapshot.products.filter((p) => !RESTRICTED_CATEGORIES.has(p.category) && !RESTRICTED_NAME.test(`${p.name?.az ?? ''} ${p.name?.en ?? ''}`));
// A representative sample keeps the mobile demo fast; actual catalogue UI is unchanged.
const categories = [...new Set(snapshot.products.map(p=>p.category))];
snapshot.products = categories.flatMap(category=>snapshot.products.filter(p=>p.category===category).slice(0,6)).slice(0,144);
snapshot.sales=[];snapshot.purchaseOrders=[];snapshot.audits=[];
snapshot.settings={...snapshot.settings,storeName:corek?'Demo Çörək Mağazası':'Demo Market',deviceRegisterId:'reg-2'};
const sample = publish(demo, 'sample.js', 'export default '+JSON.stringify(snapshot));
const opsWasmDir = path.resolve(process.argv[4] ?? path.join(ROOT,'../restoranpos/native/build-wasm'));
const opsWasm = publish(demo,'ops-core.wasm',fs.readFileSync(path.join(opsWasmDir,'restaurant-pos-core.wasm')));
const opsCore = publish(demo,'ops-core.mjs',fs.readFileSync(path.join(opsWasmDir,'restaurant-pos-core.mjs'),'utf8').replaceAll('"restaurant-pos-core.wasm"',`"${opsWasm}"`));
const ops = publish(demo,'ops.js',fs.readFileSync(path.join(HERE,'ops.template.js'),'utf8').replace("'./ops-core.mjs'",`'./${opsCore}'`));

const template = brandBridge(fs.readFileSync(path.join(HERE, 'bridge.template.js'), 'utf8'));
for (const slot of ['/*PRELOAD*/', '/*CORE_PAYLOAD*/', "'./market-pos-core.mjs'"]) {
  if (!template.includes(slot)) throw new Error(`bridge template lost its ${slot} slot`);
}
const read = (file) => fs.readFileSync(path.join(ROOT, 'electron', file), 'utf8');
const bridge = publish(
  demo,
  'bridge.js',
  template
    .replace("'./sample.js'", `'./${sample}'`)
    .replace("'./ops.js'", `'./${ops}'`)
    .replace('/*CORE_PAYLOAD*/', () => read('core-payload.cjs'))
    .replace('/*PRELOAD*/', () => read('preload.cjs'))
    .replaceAll('__APP_VERSION__', version)
    .replace("'./market-pos-core.mjs'", `'./${core}'`),
);

// Product photos resolve to market-pos://app/assets/…, a scheme Electron main
// serves from dist/. In the browser that is simply ./assets/… of this page.
const assetsDir = path.join(OUT, 'assets');
let rewritten = 0;
for (const file of fs.readdirSync(assetsDir).filter((name) => name.endsWith('.js'))) {
  const full = path.join(assetsDir, file);
  const js = fs.readFileSync(full, 'utf8');
  const next = js.replaceAll('`market-pos://app${', '`.${').replaceAll('`market-pos://app/${', '`./${');
  if (next !== js) {
    fs.writeFileSync(full, next);
    rewritten += 1;
  }
}
if (!rewritten) throw new Error('product image URL resolver not found in the bundle');

const indexPath = path.join(OUT, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
const bundleTag = html.match(/<script type="module"[^>]*src="\.\/assets\/index-[^"]+\.js"><\/script>/);
if (!bundleTag) throw new Error('index.html: bundle script tag not found');
// The core is WebAssembly, which the till's CSP does not need to allow.
if (!html.includes("script-src 'self'")) throw new Error('index.html: CSP script-src not found');
html = html
  .replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com")
  // possistem.az is behind Cloudflare, which injects its analytics beacon.
  .replace("connect-src 'self'", "connect-src 'self' https://cloudflareinsights.com")
  .replace('<title>MarketPos</title>', corek ? '<title>possistem · Çörək POS demo</title>' : '<title>possistem · Market POS demo</title>')
  .replace(bundleTag[0], `<script type="module" src="./demo/${bridge}"></script>\n    ${bundleTag[0]}`);
fs.writeFileSync(indexPath, html);
process.stdout.write(`[market demo-web] ${OUT}\n`);

publishBrowserAssets(OUT, version);
