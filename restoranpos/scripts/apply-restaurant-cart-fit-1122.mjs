#!/usr/bin/env node
/**
 * Owner report of 2026-11-22 (Pizza Home): on 1366×768 / 1280×720 tills the cart showed only two dishes and the third
 * was cut in half, so a line further down was hard to reach and delete. The cart is made compact so 4–5 lines fit:
 * a one-line header, tighter rows, and the totals block hides rows that are zero (cost, VAT, service, paid) and the
 * subtotal when it equals the total. A per-line "Maya 0.00" is no longer shown. On narrow tills "₼ Qiymət" shows "₼".
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* POS_CART_FIT_1122 */';
const file=path.join(root,'index-DAmHwBc4.js'),css=path.join(root,'possistem-system.css');
let s=fs.readFileSync(file,'utf8');
const once=(a,b)=>{if(s.split(a).length!==2)throw Error('cart-fit: anchor changed: '+a.slice(0,90));s=s.replace(a,()=>b);};
if(!s.includes(MARK)){
 once('"border-b border-gold/15 bg-oxblood/38 px-4 py-3"','"ps-cart-head border-b border-gold/15 bg-oxblood/38 px-4 py-3"');
 once('"space-y-1 border-t border-hairline px-4 py-3 text-sm"','"ps-cart-foot space-y-1 border-t border-hairline px-4 py-3 text-sm"');
 once('function Row$1({ label, minor }) {\n  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex justify-between text-muted", children: [',
  'function Row$1({ label, minor }) {\n  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex justify-between text-muted", "data-zero": minor ? void 0 : "", children: [');
 once('jsxRuntimeExports.jsx(Row$1, { label: t.order.subtotal, minor: order.subtotalMinor })',
  MARK+' order.subtotalMinor === order.totalMinor ? null : jsxRuntimeExports.jsx(Row$1, { label: t.order.subtotal, minor: order.subtotalMinor })');
 once('/* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex justify-between text-muted", children: [\n            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.order.paid }),',
  'order.paidMinor > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex justify-between text-muted", children: [\n            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.order.paid }),');
 once('window.__psDishCost[g.productId] != null','window.__psDishCost[g.productId] > 0');
 once('"₼ " + psLang4("Qiymət", "Fiyat", "Price", "Цена")','"₼", psH("span", { className: "ps-cart-lbl" }, " " + psLang4("Qiymət", "Fiyat", "Price", "Цена"))');
 fs.writeFileSync(file,s);console.log('cart-fit: applied');
}else console.log('cart-fit: already applied');
if(!fs.readFileSync(css,'utf8').includes(MARK))fs.appendFileSync(css,'\n'+MARK+`
.ps-cart-head{display:flex;align-items:baseline;gap:10px;padding:8px 14px!important}.ps-cart-head h2{margin:0!important;font-size:20px!important;line-height:1.2}.ps-cart-head .gold-rule{display:none}
.ps-cart-scroll{padding:4px 10px!important;scrollbar-width:thin;scrollbar-gutter:stable}
.ps-cart-scroll li{padding-top:7px!important;padding-bottom:7px!important}.ps-cart-scroll li p.mt-1{margin-top:1px!important}
.ps-cart-scroll li>div+div{margin-top:5px!important;gap:6px!important}
.ps-cart-scroll li button.touch-target{min-height:38px!important;height:38px;min-width:38px;padding-top:0;padding-bottom:0;white-space:nowrap}
.ps-cart-foot{padding:8px 14px!important}.ps-cart-foot [data-zero]{display:none}.ps-cart-foot>div.pt-2{padding-top:2px!important}
@media(max-width:1250px){.ps-cart-lbl{display:none}}
`);
