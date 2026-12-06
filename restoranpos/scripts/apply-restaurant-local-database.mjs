#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function patch(relativePath, marker, apply) {
  const file = path.join(root, relativePath);
  const source = fs.readFileSync(file, 'utf8');
  if (!source.includes(marker)) fs.writeFileSync(file, apply(source));
}
function replaceOnce(source, target, replacement) {
  if (source.split(target).length !== 2) throw new Error('Local database panel: anchor must match once');
  return source.replace(target, replacement);
}

patch('index.js', '"database.localMaintenance":', (source) =>
  replaceOnce(source, 'Cn={', 'Cn={"database.localMaintenance":{auth:!0,perm:"database.maintainLocal",timeout:12e4,idempotent:!1},'));
patch('index-DAmHwBc4.js', '_PS_PERM_GROUP_AZ.database = "Yerli baza"', (source) =>
  replaceOnce(source, 'function _psPermGroupAz(group) {',
    'Object.assign(_PS_PERM_AZ, { "database.maintainLocal": ["Hesabatları həmişəlik silmək", "Əsas kassada xüsusi girişlə hesabat sənədlərini silmək"] });\n_PS_PERM_GROUP_AZ.database = "Yerli baza";\nfunction _psPermGroupAz(group) {'));
