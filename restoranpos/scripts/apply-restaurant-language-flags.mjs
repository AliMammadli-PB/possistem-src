// Refresh static language flag assets and the local renderer; no application build.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath}from 'node:url';
import ts from 'typescript';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const runtime=fs.readFileSync(path.join(root,'scripts/i18n-runtime.js'),'utf8');
const syntax=ts.createSourceFile('runtime.js',runtime,99,true);
const names=['psLanguageFlag','PsLanguageSettings'];
const definitions=new Map(syntax.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)).map(n=>[n.name.text,n.getText(syntax)]));
const file=path.join(root,'index-DAmHwBc4.js');let source=fs.readFileSync(file,'utf8');
const ast=ts.createSourceFile('renderer.js',source,99,true),edits=[],seen=new Set();
for(const n of ast.statements)if(ts.isFunctionDeclaration(n)&&definitions.has(n.name?.text)){
  edits.push({start:n.getStart(ast),end:n.end,text:definitions.get(n.name.text)});seen.add(n.name.text);
}
if(!seen.has('PsLanguageSettings'))throw Error('Missing language settings component');
for(const e of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,e.start)+e.text+source.slice(e.end);
if(!seen.has('psLanguageFlag'))source+='\n'+definitions.get('psLanguageFlag')+'\n';
if(ts.createSourceFile('patched.js',source,99,true).parseDiagnostics.length)throw Error('Invalid language flag patch');
const countries=[...runtime.matchAll(/\b[a-z]{2}:'([a-z]{2})'/g)].map(m=>m[1]);
if(new Set(countries).size!==32)throw Error('Incomplete flag mapping');
const pkg=path.join(root,'node_modules/flag-icons'),target=path.join(root,'assets/flags');
fs.mkdirSync(path.join(target,'css'),{recursive:true});fs.mkdirSync(path.join(target,'flags/4x3'),{recursive:true});
fs.copyFileSync(path.join(pkg,'css/flag-icons.min.css'),path.join(target,'css/flag-icons.min.css'));
fs.copyFileSync(path.join(pkg,'LICENSE'),path.join(target,'LICENSE'));
for(const country of countries)fs.copyFileSync(path.join(pkg,'flags/4x3',country+'.svg'),path.join(target,'flags/4x3',country+'.svg'));
fs.writeFileSync(file,source);
console.log('flag-icons: 32 local flags, language list and current selection updated.');
