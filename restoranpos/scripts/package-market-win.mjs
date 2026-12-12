#!/usr/bin/env node
/** Build verified NSIS and portable Windows executables for Market POS. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import {writeReleaseReceipt} from './release-receipt.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import {verifyMarketModules} from './verify-market-package.mjs';
import {APP_DIR, ARTIFACT_NAME, CORE_NAME, ICON_FILE, POS_APP} from './pos-app.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARKET = APP_DIR;
const BUILD = path.join(MARKET, 'build');
const corek = POS_APP === 'marketpos' && process.env.VITE_POS_EDITION === 'corek';
const RELEASE = path.join(MARKET, corek ? 'release-corek' : 'release');
const artifact = corek ? 'CorekPos' : ARTIFACT_NAME;
const marketPackage = JSON.parse(fs.readFileSync(path.join(MARKET, 'package.json'), 'utf8'));
const marketVersion = corek ? fs.readFileSync(path.join(MARKET, 'electron-builder.corek.yml'), 'utf8').match(/^  version: (\d+\.\d+\.\d+)$/m)?.[1] : marketPackage.version;
if (!marketVersion) throw new Error('POS build version is missing');
const allowUnsigned = process.argv.includes('--allow-unsigned');
const signingConfigured = Boolean(process.env.CSC_LINK || process.env.WIN_CSC_LINK);

function fail(message) {
  process.stderr.write(`[market-package] ERROR: ${message}\n`);
  process.exit(1);
}

function run(command, args, cwd = ROOT) {
  const result = spawnSync(command, args, {
    cwd,
    env: process.env,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) fail(`${command} exited with ${result.status}`);
}

async function generateIcon() {
  const source = path.join(MARKET, 'public', 'assets', ICON_FILE);
  const iconPng = path.join(BUILD, 'icon.png');
  await sharp(source).resize(512, 512).png().toFile(iconPng);
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const files = [];
  for (const size of sizes) {
    const file = path.join(BUILD, `icon-${size}.png`);
    await sharp(source).resize(size, size).png().toFile(file);
    files.push(file);
  }
  fs.writeFileSync(path.join(BUILD, 'icon.ico'), await pngToIco(files));
}

if (!signingConfigured && !allowUnsigned) {
  fail('Code-signing certificate missing. Set CSC_LINK/CSC_KEY_PASSWORD or pass --allow-unsigned for a local test build.');
}
if (!signingConfigured) {
  process.stdout.write('[market-package] WARNING: unsigned local build; Windows SmartScreen may warn.\n');
}

fs.cpSync(path.join(ROOT,'integrations/sunmi'),path.join(MARKET,'electron/sunmi'),{recursive:true});
verifyMarketModules();
await generateIcon();
run(process.execPath, [path.join(ROOT, 'scripts', 'build-market-core.mjs')]);
const coreExe = path.join(MARKET, 'native', 'build', `${CORE_NAME}.exe`);
const coreLinux = path.join(MARKET, 'native', 'build', CORE_NAME);
let builderConfig = corek ? 'electron-builder.corek.yml' : 'electron-builder.yml';
if (!fs.existsSync(coreExe)) {
  if (!corek && fs.existsSync(coreLinux) && process.platform !== 'win32') {
    process.stdout.write('[market-package] WARNING: market-pos-core.exe missing (Linux host without mingw). Packaging Electron UI without native sidecar resource.\n');
    const raw = fs.readFileSync(path.join(MARKET, 'electron-builder.yml'), 'utf8');
    const stripped = raw.replace(/\nextraResources:[\s\S]*?\nwin:/, '\nwin:');
    const tmp = path.join(BUILD, 'electron-builder.no-core.yml');
    fs.mkdirSync(BUILD, { recursive: true });
    fs.writeFileSync(tmp, stripped);
    builderConfig = tmp;
  } else {
    fail('market-pos-core.exe missing — install mingw cross toolchain or build on Windows');
  }
}
run(process.execPath, [path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit', '-p', path.join(MARKET, 'tsconfig.json')]);
run(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', path.join(MARKET, 'vite.config.ts')]);
// Market POS 1.5.0: Əməliyyatlar is the restaurant's warehouse system - its
// screens (dist/ops) and its core (restaurant-pos-core.exe, see electron-builder.yml).
if (POS_APP === 'marketpos') {
  if (!fs.existsSync(path.join(ROOT, 'native', 'build', 'restaurant-pos-core.exe'))) {
    fail('restaurant-pos-core.exe missing - run node scripts/build-core.mjs --config Release first');
  }
  run(process.execPath, [path.join(ROOT, 'scripts', 'assemble-restaurant.mjs')]);
  run(process.execPath, [path.join(ROOT, 'market-ops', 'build.mjs'), path.join(MARKET, 'dist', 'ops')]);
}
run(process.execPath, [
  path.join(ROOT, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js'),
  '--win',
  '--x64',
  '--config',
  builderConfig,
  '--publish',
  'never',
], MARKET);
verifyMarketModules({archive:true, releaseDir: RELEASE});

const expected = [
  path.join(RELEASE, `${artifact}-Setup-${marketVersion}.exe`),
  path.join(RELEASE, `${artifact}-Portable-${marketVersion}.exe`),
];
for (const file of expected) {
  if (!fs.existsSync(file)) fail(`Missing artifact: ${file}`);
  if (fs.statSync(file).size < 10 * 1024 * 1024) fail(`Suspiciously small artifact: ${file}`);
  process.stdout.write(`[market-package] ready: ${file}\n`);
}

writeReleaseReceipt({release:RELEASE,app:corek ? 'corek' : path.basename(MARKET).replace(/pos$/,''),version:marketVersion,installer:expected[0],config:path.resolve(MARKET,builderConfig)});
