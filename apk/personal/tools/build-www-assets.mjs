// Copies the third-party pieces the waiter UI uses into app/src/main/assets/www:
// Lucide icons (ISC) as one SVG sprite, Manrope (OFL) latin + latin-ext, jsQR (Apache-2.0).
// node tools/build-www-assets.mjs <restoranpos dir with node_modules>
import fs from 'node:fs'; import path from 'node:path';
const src = path.resolve(process.argv[2] || '../trial-access-20261030/source/restoranpos'), www = path.resolve(new URL('../app/src/main/assets/www', import.meta.url).pathname);
const icons = ['armchair','bell','bell-ring','camera','chef-hat','check','check-check','chevron-left','circle-alert','circle-check','clock','concierge-bell','delete','hand','hand-platter','layout-grid','log-out','message-square-text','minus','plus','qr-code','receipt-text','refresh-cw','scan-qr-code','search','send','settings','smartphone','trash-2','users','utensils-crossed','wifi','wifi-off','x','moon','sun','info','user','hourglass','download','eye','eye-off','log-in','shopping-bag','user-plus','banknote','credit-card','split','percent','combine','chart-column','hand-coins','cloud-off','pause','keyboard'];
let sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n<!-- Lucide icons, ISC licence, https://lucide.dev -->\n';
for (const n of icons) {
  const js = fs.readFileSync(path.join(src, 'node_modules/lucide-react/dist/esm/icons', n + '.mjs'), 'utf8');
  const node = Function('return ' + js.match(/const __iconNode = (\[[\s\S]*?\]);\n/)[1])();
  sprite += `<symbol id="i-${n}" viewBox="0 0 24 24">` + node.map(([tag, a]) => '<' + tag + Object.entries(a).filter(([k]) => k !== 'key').map(([k, v]) => ` ${k}="${v}"`).join('') + '/>').join('') + '</symbol>\n';
}
// A tabletop and four place settings, drawn in the same stroke as the Lucide sprite.
sprite += '<symbol id="i-service-table" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 3h6m-6 18h6M3 9v6m18-6v6"/></symbol>\n';
fs.writeFileSync(path.join(www, 'icons.svg'), sprite + '</svg>\n');
for (const f of ['manrope-latin-wght-normal.woff2', 'manrope-latin-ext-wght-normal.woff2']) fs.copyFileSync(path.join(src, 'node_modules/@fontsource-variable/manrope/files', f), path.join(www, 'fonts', f));
fs.copyFileSync(path.join(src, 'node_modules/jsqr/dist/jsQR.js'), path.join(www, 'jsqr.js'));
console.log('www assets:', icons.length, 'icons, 2 fonts, jsQR');
