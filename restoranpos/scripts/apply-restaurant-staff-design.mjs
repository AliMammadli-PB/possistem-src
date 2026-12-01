// Update the existing renderer without building native code/an installer.
import fs from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url);
const runtime=fs.readFileSync(new URL('scripts/staff-permissions-ui.js',root),'utf8');
const ast=ts.createSourceFile('staff.js',runtime,99,true);
if(ast.parseDiagnostics.length)throw Error('Invalid staff UI');
const replacements=new Map(ast.statements.filter(ts.isFunctionDeclaration).map(n=>[n.name.text,n.getText(ast)]));
const file=new URL('index-DAmHwBc4.js',root);let source=fs.readFileSync(file,'utf8');
const tree=ts.createSourceFile('renderer.js',source,99,true),edits=[],found=new Set();
for(const n of tree.statements)if(ts.isFunctionDeclaration(n)&&replacements.has(n.name?.text)){
 edits.push({start:n.getStart(tree),end:n.end,text:replacements.get(n.name.text)});found.add(n.name.text);
}
if(!found.has('RolePermissionsPanel')||!found.has('PsStaffHub'))throw Error('Existing staff components missing');
for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+edit.text+source.slice(edit.end);
for(const [name,definition]of replacements)if(!found.has(name))source+='\n'+definition+'\n';
if(ts.createSourceFile('patched.js',source,99,true).parseDiagnostics.length)throw Error('Invalid patched renderer');
fs.writeFileSync(file,source);
const htmlFile=new URL('index.html',root);let html=fs.readFileSync(htmlFile,'utf8');
if(!html.includes('possistem-staff.css'))html=html.replace('</head>','    <link rel="stylesheet" href="./possistem-staff.css" />\n</head>');
fs.writeFileSync(htmlFile,html);
console.log('Staff UI: icon navigation, role rail, grouped permission switches and search.');
