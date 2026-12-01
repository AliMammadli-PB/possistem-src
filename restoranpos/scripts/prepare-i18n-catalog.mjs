// Update the catalog without reindexing any of the owner's existing translations.
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {inspectCatalog} from './lib/i18n-catalog.mjs';
const root=new URL('../',import.meta.url), file=new URL('i18n/source.json',root);
const source=JSON.parse(fs.readFileSync(file));
const result=inspectCatalog(fs.readFileSync(new URL('index-DAmHwBc4.js',root),'utf8'),source);
function addPair(az,en,tr,ru){if(!az||!en)return;result.keys.push(az,en);result.aliases.az[en]=az;if(tr)result.aliases.tr[en]=tr;if(ru)result.aliases.ru[en]=ru;}
for(const file of ['sunmi-renderer.js','cloud-branches/hub.js','cloud-branches/selection.js']){
  const code=fs.readFileSync(new URL(file,root),'utf8'),tree=ts.createSourceFile(file,code,99,true);
  function visit(node){
    if(file==='sunmi-renderer.js'&&ts.isCallExpression(node)&&node.expression.getText(tree)==='t'){
      const a=node.arguments.map(n=>ts.isStringLiteralLike(n)?n.text:null);addPair(a[0],a[2],a[3],a[1]);
    }
    if(file.startsWith('cloud-branches/')&&ts.isVariableDeclaration(node)&&['labels','words'].includes(node.name.getText(tree))&&ts.isObjectLiteralExpression(node.initializer)){
      const data=vm.runInNewContext('('+node.initializer.getText(tree)+')',{}, {timeout:100});
      for(const k of Object.keys(data.en||{}))addPair(data.az?.[k],data.en[k],data.tr?.[k],data.ru?.[k]);
    }
    ts.forEachChild(node,visit);
  }visit(tree);
}
const extra={
  'Goods pages':'Mal səhifələri', 'First page':'İlk səhifə', 'Previous':'Əvvəlki', 'Next':'Növbəti', 'Last page':'Son səhifə',
  'Language':'Dil', 'Choose your application language':'Proqramın dilini seçin',
  'Search languages':'Dil axtar', 'Current language':'Hazırkı dil',
  'Language changes apply immediately.':'Dil dəyişikliyi dərhal tətbiq olunur.',
  'Product names and entered data stay unchanged.':'Məhsul adları və daxil etdiyiniz məlumatlar dəyişmir.',
  'No matching languages.':'Uyğun dil tapılmadı.', 'Clear search':'Axtarışı təmizlə',
  'Display':'Ekran', 'Appearance, window size and touch':'Görünüş, pəncərə ölçüsü və toxunma',
  'Selected':'Seçilib', 'Could not save the language. Please try again.':'Dili yadda saxlamaq alınmadı. Yenidən yoxlayın.'
};
Object.assign(result.aliases.az,extra);
const english=JSON.parse(fs.readFileSync(new URL('i18n/ui-english.json',root)));
for(const [az,en]of Object.entries(english))result.aliases.az[en]=az;
for(const key of [...result.keys,...Object.keys(extra),...Object.values(extra)])if(!source.includes(key))source.push(key);
const excluded=[];
for(let i=0;i<source.length;i++)if(/reactExports|jsxRuntimeExports|\.replace\(|=>|^['"]?>|\\"|;Kod;|^maladı$|^malınadı$|^POSSİSTEM\s*$/.test(source[i]))excluded.push(i);
fs.writeFileSync(file,JSON.stringify(source,null,2)+'\n');
fs.writeFileSync(new URL('i18n/catalog-meta.json',root),JSON.stringify({excluded,english,aliases:result.aliases},null,2)+'\n');
console.log(`Catalog: ${source.length} strings; ${excluded.length} non-UI extraction artifacts excluded.`);
