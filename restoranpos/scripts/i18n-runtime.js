// Static UI strings only. Never scan/mutate the DOM or translate customer data.
function psI18nTable(lang) { return window.__psI18n?.tables?.[lang] || {}; }
function psLangList() { return window.__psI18n?.langs || [{id:'az',label:'Azərbaycan',dir:'ltr'}]; }
function psLangIds() { return psLangList().map(l=>l.id); }
function psLangDir(lang) { return psLangList().find(l=>l.id===lang)?.dir || 'ltr'; }
function psLocale(lang=document.documentElement.lang) {
  return ({az:'az-AZ',tr:'tr-TR',en:'en-GB',ru:'ru-RU',zh:'zh-CN',pt:'pt-PT'})[lang] || lang || 'az-AZ';
}
function psText(raw, locale) {
  const lang=typeof locale==='string'?locale:document.documentElement.lang || 'az';
  const table=psI18nTable(lang);
  if(typeof raw!=='string')return raw;
  const out=table[raw]??table[raw.trim()];
  if(out==null)return raw;
  return raw.match(/^\s*/)[0]+out.trim()+raw.match(/\s*$/)[0];
}
function psTemplate(parts, values, locale) {
  const pattern=parts.map((p,i)=>p+(i<values.length?`{ps${i}}`:'')).join('');
  const text=psText(pattern,locale);
  return text.replace(/\{ps(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
}
const psTranslationPatterns=new Map();
function psTranslateMessage(raw, lang) {
  const exact=psText(raw,lang);
  if(exact!==raw)return exact;
  let patterns=psTranslationPatterns.get(lang);
  if(!patterns){
    patterns=[];
    for(const [key,value]of Object.entries(psI18nTable(lang))){
      if(!/\{ps\d+\}/.test(key))continue;
      const names=[];
      const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const pieces=key.split(/(\{ps\d+\})/g).map(part=>/^\{ps\d+\}$/.test(part)?(names.push(part),'([\\s\\S]*?)'):escape(part));
      patterns.push({regex:new RegExp('^'+pieces.join('')+'$'),names,value});
    }
    psTranslationPatterns.set(lang,patterns);
  }
  for(const {regex,names,value} of patterns){const match=regex.exec(raw);if(match)return value.replace(/\{ps\d+\}/g,k=>match[names.indexOf(k)+1]??k);}
  return raw;
}
function psMapDict(base, table, fallback) {
  const out={};
  for(const [key,value]of Object.entries(base)){
    out[key]=value&&typeof value==='object'?psMapDict(value,table,fallback?.[key]):
      typeof value==='string'?table[value]??fallback?.[key]??value:value;
    // This is an input validation phrase, not a display label.
    if(key==='resetDbPhraseValue')out[key]=fallback?.[key]??value;
  }
  return out;
}
const psDictionaryCache={};
function psDictFor(lang) {
  if(!psLangIds().includes(lang))lang='az';
  return psDictionaryCache[lang]??(psDictionaryCache[lang]=lang==='az'?DICTS.az:psMapDict(en,psI18nTable(lang),DICTS[lang]));
}
function psAdminText(az, tr, en, ru) {
  const lang=useI18n.getState().lang;
  if(lang==='az')return az;
  if(lang==='tr')return tr??psTranslateMessage(en,lang);
  if(lang==='en')return en;
  if(lang==='ru'&&ru)return ru;
  return psTranslateMessage(en,lang)??az;
}
function psLang4(az,tr,en,ru) { return psAdminText(az,tr,en,ru); }
window.psI18nText=(text,locale)=>psTranslateMessage(text,psLangIds().includes(locale)?locale:useI18n.getState().lang);

function psLanguageFlag(id) {
  const country={az:'az',tr:'tr',en:'gb',ru:'ru',de:'de',fr:'fr',es:'es',it:'it',pt:'pt',nl:'nl',pl:'pl',uk:'ua',ro:'ro',bg:'bg',cs:'cz',hu:'hu',el:'gr',sv:'se',ka:'ge',kk:'kz',uz:'uz',ky:'kg',tk:'tm',tg:'tj',fa:'ir',ar:'sa',zh:'cn',ja:'jp',ko:'kr',hi:'in',id:'id',vi:'vn'}[id];
  return country?psH('span',{className:'fi fi-'+country+' pm-language-flag','aria-hidden':true}):null;
}

function PsLanguageSettings() {
  const {lang,setLang}=useI18n();
  const [query,setQuery]=reactExports.useState('');
  const [error,setError]=reactExports.useState('');
  const current=psLangList().find(l=>l.id===lang);
  const normalize=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en').replace(/ı/g,'i').trim();
  const needle=normalize(query);
  const list=psLangList().filter(l=>normalize(l.label+' '+(l.search||'')+' '+l.id).includes(needle));
  const pick=async id=>{setError('');try{await setLang(id);}catch{setError(psText('Could not save the language. Please try again.'));}};
  return psH('section',{className:'pm-language', 'aria-label':psText('Language')},
    psH('div',{className:'pm-language-current'},
      psH('div',null,psH('span',{className:'pm-language-kicker'},psText('Current language')),psH('div',{className:'pm-language-current-name'},psLanguageFlag(lang),psH('strong',{lang,dir:current?.dir},current?.label))),
      psH('span',{className:'pm-language-code',dir:'ltr'},lang.toUpperCase())),
    psH('p',{className:'pm-language-note'},psText('Language changes apply immediately.'),' ',psText('Product names and entered data stay unchanged.')),
    psH('div',{className:'pm-language-search'},psH('label',{htmlFor:'ps-language-search'},psText('Search languages')),
      psH('div',null,psH('input',{id:'ps-language-search',type:'search',value:query,autoComplete:'off',onChange:e=>setQuery(e.target.value),placeholder:psText('Search languages')}),
        query&&psH('button',{type:'button',onClick:()=>{setQuery('');document.getElementById('ps-language-search')?.focus();},'aria-label':psText('Clear search')},'×'))),
    error&&psH('p',{role:'alert'},error),
    psH('div',{className:'pm-language-list',role:'group','aria-label':psText('Choose your application language')},list.map(item=>psH('button',{
      key:item.id,type:'button','aria-pressed':lang===item.id,onClick:()=>void pick(item.id),className:lang===item.id?'is-selected':''
    },psH('span',{className:'pm-language-choice'},psLanguageFlag(item.id),psH('span',{className:'pm-language-option'},psH('strong',{lang:item.id,dir:item.dir},item.label),psH('small',{dir:'ltr'},item.id.toUpperCase()))),
      psH('span',{className:'pm-language-check','aria-hidden':true},lang===item.id?'✓':'')))),
    !list.length&&psH('p',{role:'status',className:'pm-language-empty'},psText('No matching languages.')));
}
