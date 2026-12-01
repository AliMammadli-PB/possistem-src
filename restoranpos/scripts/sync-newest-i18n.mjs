// Local renderer refresh only. No assembly, compiler, installer or deployment.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath}from 'node:url';
import {patchRetainedBranchPages}from '../cloud-branches/retained-pages.mjs';
import {patchRegisterLinking}from '../market-ops/register-linking.mjs';
import {patchWarehousePerformanceI18n as patchWarehousePerformance}from '../cloud-branches/i18n-patch-compat.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const newest=path.join(os.homedir(),'Desktop/Possistem-Newest');
if(fs.realpathSync(path.join(newest,'current'))!==root)throw Error('NEWEST points to a different checkout. No files changed.');
const coverage=JSON.parse(fs.readFileSync(path.join(root,'i18n/coverage.json')));
if(!coverage.complete||coverage.languages!==32)throw Error('Incomplete language catalogs. No files changed.');
const backup=path.join(newest,'backups','language-'+new Date().toISOString().replace(/[:.]/g,'-'));
let files=0;const pending=new Map();
function write(target,contents){pending.set(target,contents);}
function commit(target,contents){
  const relative=path.relative(root,target);
  if(relative.startsWith('..'))throw Error('Outside project');
  if(fs.existsSync(target)&&Buffer.compare(fs.readFileSync(target),Buffer.from(contents))===0)return;
  if(fs.existsSync(target)){const to=path.join(backup,relative);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(target,to);}
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,contents);files++;
}
const copy=(from,to)=>write(to,fs.readFileSync(path.join(root,from)));
function copyFlags(base){
 const from=path.join(root,'assets/flags');
 for(const entry of fs.readdirSync(from,{recursive:true,withFileTypes:true}))if(entry.isFile()){
  const file=path.join(entry.parentPath,entry.name),relative=path.relative(from,file);
  write(path.join(base,'assets/flags',relative),fs.readFileSync(file));
 }
}
for(const dir of ['packaged-renderer','out/renderer']){
 const base=path.join(root,dir);if(!fs.existsSync(base))throw Error('Missing existing renderer: '+dir);
 copyFlags(base);
 for(const file of ['index.html','possistem-system.css','possistem-language.css','possistem-staff.css','possistem-payment.css','possistem-i18n.js','sunmi-renderer.js'])copy(file,path.join(base,file));
 copy('index-DAmHwBc4.js',path.join(base,'assets/index-BsrHjfOR.js'));
 if(fs.existsSync(path.join(base,'cloud-branches/hub.html'))){
  for(const file of ['hub.js','selection.js'])copy('cloud-branches/'+file,path.join(base,'cloud-branches',file));
 }
 const remote=path.join(base,'cloud-branches/remote');
 if(fs.existsSync(remote)){
  copyFlags(remote);
  for(const file of ['possistem-system.css','possistem-language.css','possistem-staff.css','possistem-payment.css','possistem-i18n.js','sunmi-renderer.js'])copy(file,path.join(remote,file));
  let html=fs.readFileSync(path.join(remote,'index.html'),'utf8');
  if(!html.includes('possistem-i18n.js'))html=html.replace('<script type="module"','<script src="./possistem-i18n.js"></script>\n<script type="module"');
  if(!html.includes('possistem-language.css'))html=html.replace('</head>','<link rel="stylesheet" href="./possistem-language.css"/>\n</head>');
  if(!html.includes('possistem-staff.css'))html=html.replace('</head>','<link rel="stylesheet" href="./possistem-staff.css"/>\n</head>');
  if(!html.includes('possistem-payment.css'))html=html.replace('</head>','<link rel="stylesheet" href="./possistem-payment.css"/>\n</head>');
  write(path.join(remote,'index.html'),html);
  const source=fs.readFileSync(path.join(root,'index-DAmHwBc4.js'),'utf8');
  write(path.join(remote,'assets/index-BsrHjfOR.js'),patchRetainedBranchPages(patchRegisterLinking(patchWarehousePerformance(source))));
 }
}
for(const [target,contents]of pending)commit(target,contents);
console.log(JSON.stringify({rendererFilesUpdated:files,backup,applicationVersion:JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version,applicationBuilt:false,published:false},null,2));
