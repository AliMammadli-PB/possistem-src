// Translate only known UI labels in imperative/shadow/iframe settings modules.
import fs from 'node:fs';
const root=new URL('../',import.meta.url);
let file=new URL('sunmi-renderer.js',root),s=fs.readFileSync(file,'utf8');
s=s.replace('({az,ru,en,tr}[language()]||az)','({az,ru,en,tr}[language()]||window.psI18nText?.(en,language())||az)');
fs.writeFileSync(file,s);
for(const module of ['hub.js','selection.js']){
 file=new URL('cloud-branches/'+module,root);s=fs.readFileSync(file,'utf8');
 if(!s.includes('/* POS_I18N_IFRAME */')){
  s=s.replace("const lang=new URLSearchParams(location.search).get('lang')||'az';",`const lang=new URLSearchParams(location.search).get('lang')||'az';
/* POS_I18N_IFRAME */
document.documentElement.lang=lang;
document.documentElement.dir=['ar','fa'].includes(lang)?'rtl':'ltr';
const psUi=value=>parent.psI18nText?.(value,lang)??value;
const psLabels=value=>Array.isArray(value)?value.map(psUi):Object.fromEntries(Object.entries(value).map(([key,text])=>[key,psUi(text)]));`);
  s=s.replace('labels[lang]||labels.az','labels[lang]||psLabels(labels.en)');
  s=s.replace('words[lang]||words.az','words[lang]||psLabels(words.en)');
  fs.writeFileSync(file,s);
 }
}
// Keep the public bridge in the renderer source; it only translates labels.
file=new URL('index-DAmHwBc4.js',root);s=fs.readFileSync(file,'utf8');
const bridge='window.psI18nText=(text,locale)=>psTranslateMessage(text,psLangIds().includes(locale)?locale:useI18n.getState().lang);';
if(!s.includes(bridge))s=s.replace('function PsLanguageSettings() {',bridge+'\nfunction PsLanguageSettings() {');
fs.writeFileSync(file,s);
