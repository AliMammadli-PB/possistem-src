#!/usr/bin/env node
/**
 * Assembles the Restaurant POS desktop app into out/ - the one build path.
 *
 * The restaurant renderer ships as a packaged bundle (index-DAmHwBc4.js) and
 * main as index.js; their TypeScript sources are not part of this repository.
 * Behaviour changes are idempotent patch scripts (scripts/apply-restaurant-*.mjs)
 * applied in the order below, then the renderer is staged in packaged-renderer/
 * and copied with main into out/, which electron-builder packages.
 *
 * Fail-closed: the first patch that exits non-zero stops the build, so a
 * release can never carry a partially patched bundle. Only an interactive dev
 * launch may pass --allow-partial to keep going with a warning.
 *
 *   node scripts/assemble-restaurant.mjs [--allow-partial]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOW_PARTIAL = process.argv.includes('--allow-partial');

export const PATCH_ORDER = [
  'apply-restaurant-ux.mjs',
  'apply-restaurant-brand.mjs',
  'apply-restaurant-shell.mjs',
  'apply-restaurant-layout.mjs',
  'apply-restaurant-login.mjs',
  'apply-restaurant-pin.mjs',
  'apply-restaurant-ops.mjs',
  'apply-restaurant-catalog.mjs',
  'apply-restaurant-fix.mjs',
  'apply-restaurant-pin-only.mjs',
  'apply-restaurant-claude-login.mjs',
  'apply-restaurant-table-photos.mjs',
  'apply-restaurant-admin-links.mjs',
  'apply-restaurant-logo.mjs',
  'apply-restaurant-roles.mjs',
  'apply-restaurant-admin-ia.mjs',
  'apply-restaurant-table-bill.mjs',
  'apply-restaurant-no-whatsapp.mjs',
  'apply-restaurant-operations.mjs',
  'apply-restaurant-operations-v3.mjs',
  'apply-restaurant-branch.mjs',
  'apply-restaurant-contract.mjs',
  'apply-restaurant-perm-az.mjs',
  'apply-restaurant-staff-role.mjs',
  'apply-restaurant-ops-doors.mjs',
  'apply-restaurant-role-home.mjs',
  'apply-restaurant-ops-header.mjs',
  'apply-restaurant-stock-ui.mjs',
  'apply-restaurant-ops-tabsync.mjs',
  'apply-restaurant-supply-ui.mjs',
  'apply-restaurant-settings-ui.mjs',
  'apply-restaurant-admin-refresh.mjs',
  'apply-restaurant-settings-design.mjs',
  'apply-restaurant-settings-pro.mjs',
  'apply-restaurant-settings-form.mjs',
  'apply-restaurant-settings-exact.mjs',
  'apply-restaurant-settings-space.mjs',
  'apply-restaurant-settings-legibility.mjs',
  'apply-restaurant-settings-receipt.mjs',
  'apply-restaurant-settings-receipt-brand.mjs',
  'apply-restaurant-touch-receipt.mjs',
  'apply-restaurant-destination-refresh.mjs',
  'apply-restaurant-printer-discovery.mjs',
  'apply-restaurant-refund-code.mjs',
  'apply-restaurant-cash-kinds.mjs',
  'apply-restaurant-printer-roles.mjs',
  'apply-restaurant-printer-roles-v2.mjs',
  'apply-restaurant-warehouse-slip.mjs',
  'apply-restaurant-printer-setup.mjs',
  'apply-restaurant-kitchen-stations.mjs',
  'apply-restaurant-catalog-bulk.mjs',
  'apply-restaurant-live-tables.mjs',
  'apply-restaurant-catalog-simple.mjs',
  'apply-restaurant-focus-fix.mjs',
  'apply-restaurant-stock-recipe.mjs',
  'apply-restaurant-recipe-v2.mjs',
  'apply-restaurant-partners.mjs',
  'apply-restaurant-cash-accounts.mjs',
  'apply-restaurant-objects.mjs',
  'apply-restaurant-purchases.mjs',
  'apply-restaurant-purchases-v2.mjs',
  'apply-restaurant-sales.mjs',
  'apply-restaurant-procurement.mjs',
  'apply-restaurant-expiry-block.mjs',
  'apply-restaurant-portal-rpc.mjs',
  'apply-restaurant-waiter-portal.mjs',
  'apply-restaurant-delivery-dispatch.mjs',
  'apply-restaurant-costing.mjs',
  'apply-restaurant-recipe-editor.mjs',
  'apply-restaurant-recipe-editor-v2.mjs',
  'apply-restaurant-receipt-panel.mjs',
  'apply-restaurant-license-area-tabs.mjs',
  'apply-restaurant-sidebar-access.mjs',
  'apply-restaurant-live-access.mjs',
  'apply-restaurant-lan.mjs',
  'apply-restaurant-locked-visible.mjs',
  'apply-restaurant-locked-pages.mjs',
  'apply-restaurant-license-refresh.mjs',
  'apply-restaurant-license-revoke.mjs',
  'apply-restaurant-license-signature.mjs',
  'apply-restaurant-command-signature.mjs',
  'apply-restaurant-default-pin.mjs',
  'apply-restaurant-i18n-fixes.mjs',
  'apply-restaurant-legacy-names.mjs',
  'apply-restaurant-erp-v2.mjs',
  'apply-restaurant-market-receipt.mjs',
  'apply-restaurant-sold-profit.mjs',
  'apply-restaurant-business-links.mjs',
  'apply-restaurant-touch-nav.mjs',
  'apply-restaurant-cloud-branches.mjs',
  'apply-restaurant-object-management.mjs',
  'apply-restaurant-object-login.mjs',
  'apply-restaurant-documents-access.mjs',
  'apply-restaurant-bootstrap-login.mjs',
  'apply-restaurant-home-tables.mjs',
  'apply-restaurant-platform-auth.mjs',
  'apply-restaurant-platform-pin.mjs',
  'apply-restaurant-buildstamp.mjs',
  'apply-restaurant-sunmi.mjs',
  'apply-restaurant-billing.mjs',
  'apply-restaurant-qr-orders.mjs',
  'apply-restaurant-1917.mjs',
  'apply-restaurant-pin1919.mjs',
  'apply-restaurant-1920.mjs',
  'apply-restaurant-1921.mjs',
  'apply-restaurant-1924.mjs',
  'apply-restaurant-sizes1924.mjs',
  'apply-restaurant-backup-usb.mjs',
  'apply-restaurant-xprinter-access.mjs',
  'apply-restaurant-1925.mjs',
  'apply-restaurant-1926.mjs',
  'apply-restaurant-1927.mjs',
  'apply-restaurant-1928.mjs',
  'apply-restaurant-1929.mjs',
  'apply-restaurant-1930.mjs',
  'apply-restaurant-1933.mjs',
  'apply-restaurant-1934.mjs',
  'apply-restaurant-local1935.mjs',
  'apply-restaurant-local-staff.mjs',
  'apply-restaurant-cloud-backup.mjs',
  'apply-restaurant-1936.mjs',
  'apply-restaurant-1100.mjs',
  'apply-restaurant-1102.mjs',
  'apply-restaurant-1103.mjs',
  'apply-restaurant-1103-documents.mjs',
  'apply-restaurant-1103-deposits.mjs',
  'apply-restaurant-1104.mjs',
  'apply-restaurant-1105.mjs',
  'apply-restaurant-1106.mjs',
  'apply-restaurant-1107.mjs',
  'apply-restaurant-1108.mjs',
  'apply-restaurant-management.mjs',
  'apply-restaurant-operational-reset.mjs',
  'apply-restaurant-qr-sync-print.mjs',
  'apply-restaurant-support.mjs',
  'apply-restaurant-assistant-files.mjs',
  'apply-restaurant-staff-courier.mjs',
  'apply-restaurant-cash-money.mjs',
  'apply-restaurant-texts-1110.mjs',
  'apply-restaurant-owner-requests-1116.mjs',
  'apply-restaurant-portions-1116.mjs',
  'apply-restaurant-catalog-compact.mjs',
  'apply-restaurant-qr3d.mjs',
  'apply-restaurant-table-payments.mjs',
  'apply-restaurant-qr-merchant-1116.mjs',
  'apply-restaurant-1121.mjs',
  'build-i18n.mjs',
  'apply-restaurant-i18n32.mjs',
  'apply-restaurant-i18n-complete.mjs',
  'apply-restaurant-i18n-safety.mjs',
  'apply-restaurant-i18n-integrations.mjs',
  'apply-restaurant-language-flags.mjs',
  'apply-restaurant-staff-design.mjs',
  'apply-restaurant-payment-design.mjs',
  'apply-restaurant-cart-fit-1122.mjs',
  'apply-restaurant-qr-table-pay-1122.mjs',
  'apply-restaurant-void-dialog-1122.mjs',
  'apply-restaurant-beep-void-1123.mjs',
  'apply-restaurant-waiter-phones-1124.mjs',
  'apply-restaurant-takeaway-printcats-1124.mjs',
  'apply-restaurant-touch-fixes-1126.mjs',
  'apply-restaurant-floor-size-1201.mjs',
  'apply-restaurant-1045.mjs',
  'apply-restaurant-watchdog.mjs',
  'apply-restaurant-local-database.mjs',
  'apply-restaurant-report-workspace.mjs',
  'apply-restaurant-lan-sessions.mjs',
  'apply-restaurant-log-fixes.mjs',
  'apply-restaurant-nba.mjs',
  'apply-restaurant-movement-history.mjs',
  'apply-restaurant-staff-audit.mjs',
];

const STAGE = path.join(ROOT, 'packaged-renderer');
const OUT = path.join(ROOT, 'out');

function log(msg) {
  process.stdout.write(`[assemble] ${msg}\n`);
}

function applyPatches() {
  const failed = [];
  for (const script of PATCH_ORDER) {
    if(process.env.POS_BUILD_TRACE)log('patch '+script);
    const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts', script)], { cwd: ROOT, encoding: 'utf8' });
    if (result.status === 0) continue;
    const detail = `${result.stderr || ''}${result.stdout || ''}`.trim().split('\n').slice(-3).join(' | ');
    if (!ALLOW_PARTIAL) {
      process.stderr.write(`[assemble] ERROR: ${script} failed (exit ${result.status}): ${detail}\n`);
      process.exit(1);
    }
    failed.push(script);
    process.stderr.write(`[assemble] WARN: ${script} failed - continuing (--allow-partial): ${detail}\n`);
  }
  log(`${PATCH_ORDER.length - failed.length}/${PATCH_ORDER.length} patches applied`);
}

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(ROOT, from), to);
}

function stageRenderer() {
  copy('sunmi-renderer.js', path.join(STAGE, 'sunmi-renderer.js'));
  copy('nba-renderer.js', path.join(STAGE, 'nba-renderer.js'));

  fs.cpSync(path.join(ROOT, 'assets/nav'), path.join(STAGE, 'assets/nav'), {recursive:true});
  fs.cpSync(path.join(ROOT, 'assets/modules'), path.join(STAGE, 'assets/modules'), {recursive:true});
  fs.cpSync(path.join(ROOT, 'assets/flags'), path.join(STAGE, 'assets/flags'), {recursive:true});
  copy('index.js', path.join(STAGE, 'index.js'));
  copy('index.html', path.join(STAGE, 'index.html'));
  copy('splash.html', path.join(STAGE, 'splash.html'));
  copy('possistem-system.css', path.join(STAGE, 'possistem-system.css'));
  copy('possistem-language.css', path.join(STAGE, 'possistem-language.css'));
  copy('possistem-staff.css', path.join(STAGE, 'possistem-staff.css'));
  copy('possistem-payment.css', path.join(STAGE, 'possistem-payment.css'));
  copy('possistem-i18n.js', path.join(STAGE, 'possistem-i18n.js'));
  copy('index-DAmHwBc4.js', path.join(STAGE, 'assets', 'index-BsrHjfOR.js'));
  copy('qr-orders/qr3d-icon.png', path.join(STAGE, 'qr3d-icon.png'));
  copy('assets/brands/logo.png', path.join(STAGE, 'assets', 'brands', 'logo.png'));
  copy('../website/public/assets/brand-ribbon/possistem-pattern-20261023.webp',
    path.join(STAGE, 'assets', 'brands', 'possistem-pattern.webp'));
  copy('assets/backgrounds/login-bg.png', path.join(STAGE, 'assets', 'backgrounds', 'login-bg.png'));
  copy('assets/backgrounds/login-bg.png', path.join(STAGE, 'assets', 'login-bg-Dobpt4ta.png'));
}

function buildOut() {
  copy('cloud-backup/client.cjs', path.join(OUT,'main/cloud-backup-client.cjs'));
  copy('operational-reset/client.cjs', path.join(OUT,'main/operational-reset.cjs'));
  fs.copyFileSync(path.join(ROOT,'../platform/packages/security/cloud-backup.cjs'),path.join(OUT,'main/cloud-backup-format.cjs'));

  fs.cpSync(path.join(ROOT,'integrations/sunmi'),path.join(OUT,'main/sunmi'),{recursive:true});
  fs.cpSync(path.join(ROOT,'integrations/nba'),path.join(OUT,'main/nba'),{recursive:true,filter:f=>!/(mock\.cjs|\.md)$/.test(f)});

  copy('cloud-branches/object-selection.cjs', path.join(OUT,'main','object-selection.cjs'));
  copy('cloud-branches/client.cjs', path.join(OUT, 'main', 'cloud-branches.cjs'));
  fs.copyFileSync(path.join(ROOT,'../marketpos/electron/branch-presence.cjs'),path.join(OUT,'main/branch-presence.cjs'));
  copy('cloud-branches/methods.json', path.join(OUT, 'main', 'cloud-branches-methods.json'));
  // Fail the build before an installer can contain an unresolved local module.
  for(const name of ['cloud-branches.cjs','branch-presence.cjs']){
    const source=fs.readFileSync(path.join(OUT,'main',name),'utf8');
    for(const match of source.matchAll(/require\(['"](\.\/[^'"]+)['"]\)/g)){
      if(!fs.existsSync(path.resolve(OUT,'main',match[1])))throw Error('Missing packaged module: '+name+' -> '+match[1]);
    }
  }

  copy('index.js', path.join(OUT, 'main', 'index.js'));
  copy('update-first.cjs', path.join(OUT, 'main', 'update-first.cjs'));
  const renderer = path.join(OUT, 'renderer');
  fs.rmSync(renderer, { recursive: true, force: true });
  fs.cpSync(STAGE, renderer, { recursive: true, filter: (src) => path.relative(STAGE, src) !== 'index.js' });
  for (const stale of ['index.js', path.join('assets', 'index-Wq1QJL_s.js')]) {
    fs.rmSync(path.join(renderer, stale), { force: true });
  }
  const preload = path.join(OUT, 'preload', 'index.js');
  for (const file of [path.join(OUT, 'main', 'index.js'), preload, path.join(renderer, 'index.html'), path.join(renderer, 'assets', 'index-BsrHjfOR.js')]) {
    if (!fs.existsSync(file)) {
      process.stderr.write(`[assemble] ERROR: missing ${path.relative(ROOT, file)}\n`);
      process.exit(1);
    }
  }
  log('out/ ready (main, preload, renderer)');
}

// Patches that remove and re-add their marked block leave a newline behind each time, and older builds repeated
// a few inline dispatcher/policy entries. Fold both so assembling the committed output changes nothing (CI checks).
function normalizePatched() {
  const fold = {
    'index.js': (s) => s
      .replace(/((?:case"[\w.]+":return [\w$]+\(t\);)+?)\1+/g, '$1')
      .replace(/((?:"[\w.]+":\{auth:![01],perm:(?:null|"[^"]*"),timeout:[\w.]+,idempotent:![01]\},)+?)\1+/g, '$1'),
    'index-DAmHwBc4.js': (s) => s.replace(/\n{3,}(?=\/\*|function )/g, '\n\n'),
    'possistem-system.css': (s) => s.replace(/\n{3,}(?=\/\*)/g, '\n\n'),
  };
  for (const [file, f] of Object.entries(fold)) {
    const p = path.join(ROOT, file), s = fs.readFileSync(p, 'utf8'), t = f(s);
    if (t !== s) fs.writeFileSync(p, t);
  }
}

applyPatches();
normalizePatched();
stageRenderer();
buildOut();
{const cloud=spawnSync(process.execPath,[path.join(ROOT,"cloud-branches/build.mjs"),path.join(OUT,"renderer/cloud-branches")],{cwd:ROOT,stdio:"inherit"});if(cloud.status!==0)process.exit(1);}

// Static local requires must resolve within the assembled tree. This catches
// missing transitive helpers before a cashier ever installs the application.
function verifyMainModules(dir){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name);
  if(entry.isDirectory())verifyMainModules(file);
  else if(/\.(c?js)$/.test(file)){
   const require=createRequire(file),source=fs.readFileSync(file,'utf8');
   for(const match of source.matchAll(/require\(["'](\.{1,2}\/[^"']+)["']\)/g)){
    try{require.resolve(match[1]);}catch{throw Error('Missing packaged module: '+path.relative(OUT,file)+' -> '+match[1]);}
   }
  }
 }
}
verifyMainModules(path.join(OUT,'main'));
