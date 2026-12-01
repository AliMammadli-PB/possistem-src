import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
const root=new URL('../',import.meta.url),read=p=>fs.readFileSync(new URL(p,root),'utf8');
const source=JSON.parse(read('i18n/source.json')),meta=JSON.parse(read('i18n/catalog-meta.json'));
const sandbox={window:{}};vm.runInNewContext(read('possistem-i18n.js'),sandbox);
const {langs,tables}=sandbox.window.__psI18n;
assert.equal(langs.length,32);assert.equal(new Set(langs.map(l=>l.id)).size,32);
assert.deepEqual(langs.filter(l=>l.dir==='rtl').map(l=>l.id).sort().join(','),'ar,fa');
const tokens=s=>(s.match(/\$?\{\w+\}|%[sdif]/g)||[]).sort().join('|');
for(const lang of langs){
 for(let i=0;i<source.length;i++){
  if(meta.excluded.includes(i))continue;
  const key=source[i],translated=tables[lang.id]?.[key];
  assert.ok(typeof translated==='string'&&translated.trim(),`${lang.id}:${i} is missing`);
  assert.equal(tokens(key),tokens(translated),`${lang.id}:${i} changed interpolation`);
 }
 assert.ok(tables[lang.id]['Language']);
}
for(const [az,en]of Object.entries(meta.english))assert.equal(tables.en[az],en.trim(),'English UI label: '+az);
const renderer=read('index-DAmHwBc4.js'),ast=ts.createSourceFile('ui.js',renderer,99,true);
assert.equal(ast.parseDiagnostics.length,0);
assert.ok(!renderer.includes('function psStartDomTranslator('));
const hasTranslation=n=>/\bpsText\(|\bpsTemplate\(/.test(n.getText(ast));
function visit(n){
 if(ts.isFunctionDeclaration(n)&&['psPrinterKind','psPrinterRoles','_psArea'].includes(n.name?.text))assert.ok(!hasTranslation(n),'Stable device/permission enums were translated: '+n.name.text);
 if(ts.isCallExpression(n)){
  const name=n.expression.getText(ast);
  if(name==='toast')for(const argument of n.arguments.slice(1))assert.ok(!hasTranslation(argument),'Toast severity must remain a protocol value');
  if(/^jsxRuntimeExports\.(jsx|jsxs)$/.test(name))for(const key of n.arguments.slice(2))assert.ok(!hasTranslation(key),'React identity keys must remain stable');
 }
 ts.forEachChild(n,visit);
}visit(ast);
const html=read('index.html');assert.ok(html.indexOf('possistem-i18n.js')<html.indexOf('type="module"'));
assert.ok(html.includes('possistem-language.css'));
assert.equal(JSON.parse(read('i18n/coverage.json')).complete,true);
console.log(`PASS: ${langs.length} complete catalogs × ${source.length-meta.excluded.length} UI entries; interpolation, English labels, device/permission IDs, toast severity and React identities preserved.`);
