import fs from 'node:fs';
import ts from 'typescript';
import {inspectCatalog}from './lib/i18n-catalog.mjs';
const root=new URL('../',import.meta.url),file=new URL('index-DAmHwBc4.js',root);
let source=fs.readFileSync(file,'utf8');
const mark='/* POS_I18N_STATIC_V3 */';
if(source.includes(mark)){console.log('i18n safety already applied');process.exit(0);}
let tree=ts.createSourceFile('ui.js',source,99,true),edits=[];
function visit(n){
 if(ts.isCallExpression(n)&&n.expression.getText(tree)==='psText'&&ts.isStringLiteralLike(n.arguments[0])&&(/^[a-z][a-z0-9_-]*$/.test(n.arguments[0].text)||n.arguments[0].text==='Aあ')){edits.push({start:n.getStart(tree),end:n.end,text:n.arguments[0].getText(tree)});return;}
 ts.forEachChild(n,visit);
}visit(tree);
for(const e of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,e.start)+e.text+source.slice(e.end);
const result=inspectCatalog(source,JSON.parse(fs.readFileSync(new URL('i18n/source.json',root))));
tree=ts.createSourceFile('ui.js',source,99,true);const ranges=[];
for(const n of tree.statements)if(ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>['PS_QR_SCENES','PS_REFUND_REASONS','PS_EXPENSE_KINDS','PS_INCOME_KINDS'].includes(d.name.getText(tree))))ranges.push([n.getStart(tree),n.end]);
edits=result.edits.filter(e=>!ranges.some(([a,b])=>e.start>=a&&e.end<=b));
for(const e of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,e.start)+e.text+source.slice(e.end);
// Device and branch UI dates use the chosen locale; business timezone is unchanged.
source=source.replace(/\.toLocale(DateString|TimeString|String)\((['"])az-AZ\2/g,'.toLocale$1(psLocale()');
fs.writeFileSync(file,source+'\n'+mark+'\n');
console.log('Static labels completed; protocol values kept unchanged:',edits.length);
