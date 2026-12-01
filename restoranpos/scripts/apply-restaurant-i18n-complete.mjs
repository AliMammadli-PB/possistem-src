// Local renderer patch; no native/installer build or publication.
import fs from 'node:fs';
import ts from 'typescript';
import {inspectCatalog}from './lib/i18n-catalog.mjs';
const root=new URL('../',import.meta.url),file=new URL('index-DAmHwBc4.js',root);
let s=fs.readFileSync(file,'utf8');
const htmlFile=new URL('index.html',root),html=fs.readFileSync(htmlFile,'utf8');
if(!html.includes('possistem-language.css'))fs.writeFileSync(htmlFile,html.replace('<link rel="stylesheet" href="./possistem-system.css" />','<link rel="stylesheet" href="./possistem-system.css" />\n    <link rel="stylesheet" href="./possistem-language.css" />'));
const mark='/* POS_I18N_COMPLETE_V1 */';
if(s.includes(mark)){
  if(s.includes('/* POS_I18N_STATIC_V2 */')){console.log('Complete i18n already applied');process.exit(0);}
  const r=inspectCatalog(s,JSON.parse(fs.readFileSync(new URL('i18n/source.json',root))));
  const tree=ts.createSourceFile('ui.js',s,99,true),ranges=[];
  for(const n of tree.statements)if(ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>['PS_QR_SCENES','PS_REFUND_REASONS','PS_EXPENSE_KINDS','PS_INCOME_KINDS'].includes(d.name.getText(tree))))ranges.push([n.getStart(tree),n.end]);
  const edits=r.edits.filter(e=>!ranges.some(([a,b])=>e.start>=a&&e.end<=b));
  for(const e of edits.sort((a,b)=>b.start-a.start))s=s.slice(0,e.start)+e.text+s.slice(e.end);
  s=s.replaceAll('kind: k }) }, k)))','kind: k }) }, psText(k))))');
  s+='\n/* POS_I18N_STATIC_V2 */\n';
  fs.writeFileSync(file,s);console.log('Additional static labels:',edits.length);process.exit(0);
}
const replace=(a,b)=>{if(s.split(a).length!==2)throw Error('i18n anchor changed: '+a.slice(0,100));s=s.replace(a,()=>b);};
// Remove the experimental DOM translator entirely (React owns its text nodes).
const dom=s.indexOf('\n/* POS_I18N32 */\n// Texts written straight');
if(dom<0)throw Error('Missing legacy translator anchor');
s=s.slice(0,dom);
let ast=ts.createSourceFile('ui.js',s,99,true),removals=[];
for(const n of ast.statements)if(ts.isFunctionDeclaration(n)&&['psI18nTable','psLangList','psLangIds','psLangDir','psMapDict','psDictFor','psAdminText','psLang4'].includes(n.name?.text))removals.push([n.getStart(ast),n.end]);
for(const [a,b]of removals.sort((a,b)=>b[0]-a[0]))s=s.slice(0,a)+s.slice(b);
replace('    setLang: (next) => {','    setLang: (next) => {\n      if (!psLangIds().includes(next)) return;');
// UI languages are device-local preferences; do not send unsupported locale ids to business APIs.
replace('      void window.pos.settings.set("locale.language", next).catch(() => void 0);','');
replace('{ id: "screen", label: psAdminText("Dil və ekran", "Dil ve ekran", "Language & display", "Язык и экран"), hint: psAdminText("Proqramın dili, görünüş və touch", "Uygulama dili, görünüm ve dokunmatik", "App language, display and touch", "Язык программы, вид и сенсор"), icon: SlidersHorizontal, tone: "purple" },',
`{id:"language", label:psAdminText("Dil","Dil","Language"),hint:psAdminText("Proqramın dilini seçin","Uygulamanın dilini seçin","Choose your application language"),icon:SlidersHorizontal,tone:"blue"},
    {id:"screen",label:psAdminText("Ekran","Ekran","Display"),hint:psAdminText("Görünüş, pəncərə ölçüsü və toxunma","Görünüm, pencere boyutu ve dokunmatik","Appearance, window size and touch"),icon:SlidersHorizontal,tone:"purple"},`);
const screen=s.indexOf('jsxRuntimeExports.jsxs(SettingsAccordion, { id: "screen"');
const from=s.indexOf('jsxRuntimeExports.jsxs("section", { className: "space-y-3", children: [',screen);
const to=s.indexOf('jsxRuntimeExports.jsx("section", { className: "glass rounded-2xl p-5"',from);
if(from<0||to<0)throw Error('Language/display split anchor changed');
s=s.slice(0,from)+s.slice(to);
replace('      settingsSection === "qr-orders"', '      settingsSection === "language" && jsxRuntimeExports.jsx(PsLanguageSettings, {}),\n      settingsSection === "qr-orders"');
replace('id: "screen", title: t.settings.sectionScreen, hint: t.settings.sectionScreenHint,','id: "screen", title: psText("Display"), hint: psText("Appearance, window size and touch"),');
replace('restaurant: "branches", screen: "devices"','restaurant: "branches", language: "language", screen: "devices"');
replace('psH(PsModuleImage, { name: images[section.id] || "settings" })','section.id === "language" ? psH("span",{className:"pm-language-nav-icon","aria-hidden":true},"Aあ") : psH(PsModuleImage, { name: images[section.id] || "settings" })');
// Refresh the whole tree on a locale change; all order data remains in the core.
// Short helper functions used by older screens now use the same dictionaries.
s=s.replace('function psBizText(lang,az,tr,en){return lang==="tr"?tr:lang==="en"?en:az;}','function psBizText(lang,az,tr,en){return psAdminText(az,tr,en);}');
s=s.replaceAll('lang === "tr" ? tr : lang === "en" ? en : az','psAdminText(az,tr,en)');
s=s.replaceAll('lang==="tr"?tr:lang==="en"?en:az','psAdminText(az,tr,en)');
// Format dates in the selected locale while keeping numeric amounts/currency untouched.
s=s.replaceAll('lang === "en" ? "en-GB" : lang === "tr" ? "tr-TR" : "az-AZ"','psLocale(lang)');
s=s.replaceAll('useI18n.getState().lang === "en" ? "en-GB" : useI18n.getState().lang === "tr" ? "tr-TR" : "az-AZ"','psLocale(useI18n.getState().lang)');
const catalog=JSON.parse(fs.readFileSync(new URL('i18n/source.json',root)));
const result=inspectCatalog(s,catalog);
// Global constants are stable business values. Translate their labels at render time.
ast=ts.createSourceFile('ui.js',s,99,true);
const constants=[];
for(const n of ast.statements)if(ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>['PS_QR_SCENES','PS_REFUND_REASONS','PS_EXPENSE_KINDS','PS_INCOME_KINDS'].includes(d.name.getText(ast))))constants.push([n.getStart(ast),n.end]);
const edits=result.edits.filter(e=>!constants.some(([a,b])=>e.start>=a&&e.end<=b));
for(const e of edits.sort((a,b)=>b.start-a.start))s=s.slice(0,e.start)+e.text+s.slice(e.end);
s=s.replace('chip(k, k, ret.reason','chip(k, psText(k), ret.reason');
// These enum labels are displayed separately from their original stored values.
s=s.replaceAll('chip(k, k, form.kind','chip(k, psText(k), form.kind');
s=s.replaceAll('kind: k }) }, k)))','kind: k }) }, psText(k))))');
s=s.replace('const DICTS = {',()=>mark+'\n'+fs.readFileSync(new URL('scripts/i18n-runtime.js',root),'utf8')+'\nconst DICTS = {');
s+='\n/* POS_I18N_STATIC_V2 */\n';
const parsed=ts.createSourceFile('patched.js',s,99,true);
if(parsed.parseDiagnostics.length)throw Error('Invalid i18n patch: '+parsed.parseDiagnostics.map(d=>d.messageText).join('; '));
fs.writeFileSync(file,s);
console.log(`Static UI translations: ${edits.length} sites. Separate language settings; no DOM observer.`);
