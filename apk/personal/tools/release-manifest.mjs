// Copies the signed APK to release/<ver>/ and writes release/latest.json (same shape as the admin feed).
// node tools/release-manifest.mjs <apk> <versionName> <versionCode> "<notes>"
import fs from 'node:fs'; import crypto from 'node:crypto'; import path from 'node:path';
const [,, apk, version, code, notes] = process.argv;
if (!/^\d+\.\d+\.\d+$/.test(version) || !(Number(code) >= 1) || !notes) throw Error('usage: <apk> <x.y.z> <code> <notes>');
const data = fs.readFileSync(apk); if (data.subarray(0, 2).toString() !== 'PK') throw Error('not an APK');
const root = new URL('../release/', import.meta.url).pathname, file = `possistem-waiter-${version}.apk`;
fs.mkdirSync(path.join(root, version), { recursive: true }); fs.writeFileSync(path.join(root, version, file), data);
const manifest = { versionCode: Number(code), versionName: version, packageName: 'az.possistem.waiter', apkUrl: `https://possistem.az/downloads/android/waiter/${version}/${file}`,
  sha256: crypto.createHash('sha256').update(data).digest('hex'), sizeBytes: data.length, minSdk: 26, releaseNotes: notes, publishedAt: new Date().toISOString() };
fs.writeFileSync(path.join(root, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n'); console.log(manifest);
