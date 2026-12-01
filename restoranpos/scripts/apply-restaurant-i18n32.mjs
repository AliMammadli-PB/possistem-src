#!/usr/bin/env node
/**
 * 32 languages (owner request 2026-11-21). The texts live in possistem-i18n.js (window.__psI18n, built by
 * scripts/build-i18n.mjs from i18n/<lang>.tsv) and are loaded by index.html before the bundle.
 *  - The settings language list, the saved choice and <html lang/dir> accept every language in that file.
 *  - The `t` dictionary of a new language is the English one with each text looked up in the language's table.
 *  - psAdminText / psLang4 fall back to the table (by the English, then the Azerbaijani text).
 *  - Everything else on screen — texts written straight into the code — is translated as it appears: a
 *    MutationObserver swaps text nodes and placeholder/title/aria-label/alt values found in the table.
 *    Inputs' values and text areas are never touched. Arabic and Persian switch the page to right-to-left.
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* POS_I18N32 */';
const file=path.join(root,'index-DAmHwBc4.js');
let s=fs.readFileSync(file,'utf8');
const once=(src,a,b,where)=>{if(src.split(a).length!==2)throw Error('i18n32: anchor changed ('+where+'): '+a.slice(0,90));return src.replace(a,()=>b);};
if(!s.includes(MARK)){
  s=once(s,'const DICTS = { az, tr, en, ru: psMergeDict(en, psRuDict) };',`const DICTS = { az, tr, en, ru: psMergeDict(en, psRuDict) };
${MARK}
function psI18nTable(lang) {
  return window.__psI18n?.tables?.[lang] || {};
}
function psLangList() {
  return window.__psI18n?.langs?.length ? window.__psI18n.langs : [{ id: "az", label: "Azərbaycan" }, { id: "tr", label: "Türkçe" }, { id: "en", label: "English" }, { id: "ru", label: "Русский" }];
}
function psLangIds() {
  return psLangList().map((l) => l.id);
}
function psLangDir(lang) {
  return psLangList().find((l) => l.id === lang)?.dir === "rtl" ? "rtl" : "ltr";
}
function psMapDict(base, table) {
  const out = {};
  for (const k of Object.keys(base)) {
    const v = base[k];
    out[k] = v && typeof v === "object" ? psMapDict(v, table) : typeof v === "string" ? table[v] ?? v : v;
  }
  return out;
}
function psDictFor(lang) {
  if (DICTS[lang]) return DICTS[lang];
  if (!psLangIds().includes(lang)) return DICTS.az;
  return DICTS[lang] = psMapDict(en, psI18nTable(lang));
}`,'dicts');
  s=once(s,'if (stored === "az" || stored === "tr" || stored === "en" || stored === "ru") return stored;','if (stored && psLangIds().includes(stored)) return stored;','initial lang');
  s=once(s,'    t: DICTS[lang],','    t: psDictFor(lang),','store t');
  s=once(s,'      document.documentElement.lang = next;\n      set({ lang: next, t: DICTS[next] });','      document.documentElement.lang = next;\n      document.documentElement.dir = psLangDir(next);\n      set({ lang: next, t: psDictFor(next) });','setLang');
  s=once(s,'if (lang === "az" || lang === "tr" || lang === "en" || lang === "ru") {\n    document.documentElement.lang = lang;','if (lang && psLangIds().includes(lang)) {\n    document.documentElement.lang = lang;\n    document.documentElement.dir = psLangDir(lang);','html lang');
  s=once(s,'const LANGS = [\n  { id: "az", label: "Azərbaycan" },\n  { id: "tr", label: "Türkçe" },\n  { id: "en", label: "English" },\n  { id: "ru", label: "Русский" }\n];','const LANGS = psLangList();','LANGS');
  s=once(s,'function psAdminText(az, tr, en, ru) {\n  const lang = useI18n.getState().lang;\n  return lang === "ru" ? ru ?? PS_RU_ADMIN[az] ?? en : lang === "en" ? en : lang === "tr" ? tr : az;\n}\nfunction psLang4(az, tr, en, ru) {\n  const lang = useI18n.getState().lang;\n  return lang === "ru" ? ru ?? en : lang === "en" ? en : lang === "tr" ? tr : az;\n}',
`function psAdminText(az, tr, en, ru) {
  const lang = useI18n.getState().lang;
  if (lang === "az") return az;
  if (lang === "tr") return tr;
  if (lang === "en") return en;
  if (lang === "ru" && ru) return ru;
  const table = psI18nTable(lang);
  return table[en] ?? table[az] ?? (lang === "ru" ? PS_RU_ADMIN[az] : void 0) ?? en;
}
function psLang4(az, tr, en, ru) {
  const lang = useI18n.getState().lang;
  if (lang === "az") return az;
  if (lang === "tr") return tr;
  if (lang === "en") return en;
  if (lang === "ru" && ru) return ru;
  const table = psI18nTable(lang);
  return table[en] ?? table[az] ?? en;
}`,'psAdminText');
  s+=`
${MARK}
// Texts written straight into the code are translated as they reach the screen.
function psStartDomTranslator() {
  if (window.__psDomTranslator) return;
  window.__psDomTranslator = true;
  const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE", "NOSCRIPT"]);
  const ATTRS = ["placeholder", "title", "aria-label", "alt"];
  let table = null, prefixes = [];
  const translate = (raw) => {
    if (!table || !raw) return null;
    const text = raw.trim();
    if (!text || text.length > 600) return null;
    let out = table[text];
    if (out == null) for (const p of prefixes) if (text.startsWith(p)) { out = table[p] + text.slice(p.length); break; }
    if (out == null || out === text) return null;
    return raw.slice(0, raw.length - raw.trimStart().length) + out + raw.slice(raw.trimEnd().length);
  };
  const doText = (node) => {
    const parent = node.parentNode;
    if (!parent || SKIP.has(parent.nodeName) || parent.closest?.("[data-ps-no-translate],[contenteditable=true]")) return;
    const next = translate(node.nodeValue);
    if (next != null) node.nodeValue = next;
  };
  const doElement = (el) => {
    for (const a of ATTRS) {
      const v = el.getAttribute && el.getAttribute(a);
      if (!v) continue;
      const next = translate(v);
      if (next != null) el.setAttribute(a, next);
    }
  };
  const walk = (start) => {
    if (!start) return;
    if (start.nodeType === 3) return doText(start);
    if (start.nodeType !== 1 || SKIP.has(start.nodeName)) return;
    doElement(start);
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node;
    while (node = walker.nextNode()) node.nodeType === 3 ? doText(node) : doElement(node);
  };
  const apply = (lang) => {
    document.documentElement.dir = psLangDir(lang);
    table = lang === "az" ? null : psI18nTable(lang);
    if (table && !Object.keys(table).length) table = null;
    // "Label: value" texts built in code: translate the label part.
    prefixes = table ? Object.keys(table).filter((k) => k.length > 2 && /[:：]\\s?$/.test(k)).sort((a, b) => b.length - a.length) : [];
    if (table) {
      walk(document.body);
      if (table[document.title]) document.title = table[document.title];
    }
  };
  new MutationObserver((list) => {
    if (!table) return;
    for (const m of list) {
      if (m.type === "characterData") doText(m.target);
      else if (m.type === "attributes") doElement(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  apply(useI18n.getState().lang);
  useI18n.subscribe((state, prev) => {
    if (state.lang !== prev?.lang) apply(state.lang);
  });
}
try {
  psStartDomTranslator();
} catch (e) {
  console.warn("i18n translator", e);
}
`;
  fs.writeFileSync(file,s);
}
// index.html loads the texts before the bundle.
const html=path.join(root,'index.html');let h=fs.readFileSync(html,'utf8');
if(!h.includes('possistem-i18n.js')){h=once(h,'    <script type="module" crossorigin src="./assets/index-BsrHjfOR.js"></script>','    <script src="./possistem-i18n.js"></script>\n    <script type="module" crossorigin src="./assets/index-BsrHjfOR.js"></script>','index.html');fs.writeFileSync(html,h);}
console.log('i18n32: languages from possistem-i18n.js, DOM translator');
