#!/usr/bin/env node
/**
 * Owner requests of 2026-11-23.
 *
 * 1. Parametrlər → Printerlər: every saved printer gets a "Səs açıq / Səs bağlı" switch. It is stored as `beep` on its
 *    kitchen.stations row; the core then sends ESC B (buzzer) after every slip to that printer, so a busy kitchen hears
 *    a new ticket. Needs a printer with a built-in buzzer (most Xprinter kitchen models have one).
 * 2. Voiding 5 kebabs that went to the kitchen as five taps printed five LƏĞV tickets. The cart now voids the lines in
 *    ONE orders.voidItem call (`lines`), and the core prints one ticket "LƏĞV: 5 x Tikə kabab".
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* POS_BEEP_VOID_1123 */';
const edit=(file,pairs)=>{
 let s=fs.readFileSync(file,'utf8');let n=0;
 for(const [a,b,done] of pairs){if(s.includes(done))continue;if(s.split(a).length!==2)throw Error('beep-void: anchor changed in '+path.basename(file)+': '+a.slice(0,90));s=s.replace(a,()=>b);n++;}
 if(n)fs.writeFileSync(file,s);return n;
};
let n=edit(path.join(root,'out/preload/index.js'),[[
 'voidItem: (orderId, itemId, reason, managerPin, quantity) => call("orders.voidItem", { orderId, itemId, reason, managerPin, ...(quantity ? { quantity } : {}) }),',
 'voidItem: (orderId, itemId, reason, managerPin, quantity, lines) => call("orders.voidItem", { orderId, itemId, reason, managerPin, ...(quantity ? { quantity } : {}), ...(Array.isArray(lines) && lines.length ? { lines } : {}) }),',
 '...(Array.isArray(lines) && lines.length ? { lines } : {})']]);
n+=edit(path.join(root,'index-DAmHwBc4.js'),[
 [`    for (const line of [...sentLines].reverse()) {
      if (n <= 0) break;
      const q = Number(line.quantity) || 1, take = Math.min(q, n);
      const res = await window.pos.orders.voidItem(order.id, line.id, reason, void 0, take === q ? 0 : take);
      if (!res.success) { toast(res.error.message, "danger"); break; }
      n -= take;
    }`,
 `    ${MARK} const psLines = [];
    for (const line of [...sentLines].reverse()) {
      if (n <= 0) break;
      const q = Number(line.quantity) || 1, take = Math.min(q, n);
      psLines.push({ itemId: line.id, quantity: take === q ? 0 : take });
      n -= take;
    }
    if (psLines.length) {
      const res = await window.pos.orders.voidItem(order.id, psLines[0].itemId, reason, void 0, psLines[0].quantity, psLines);
      if (!res.success) toast(res.error.message, "danger");
    }`, `${MARK} const psLines = [];`],
 ['  const remove = async row => {\n    if(!(await confirmAsk(',
  `  ${MARK} const toggleBeep = async row => {
    setBusy(true);setNote("");
    try{const all=await window.pos.settings.getAll();if(!all.success)throw Error(all.error?.message||"Printerlər alınmadı");const latest=JSON.parse(all.data.settings["kitchen.stations"]||"[]");if(!Array.isArray(latest))throw Error("Printer siyahısı düzgün deyil");const current=await window.pos.print.printers();if(!current.success)throw Error(current.error?.message||"Printer təyinatları alınmadı");
      const base=psReconcilePrinterRoles(Object.prototype.hasOwnProperty.call(all.data.settings,"kitchen.stations")?latest:stations,current.data),on=!row.beep;
      if(await persist(base.map(s=>s.id===row.id?{...s,beep:on}:s)))toast(row.name+": "+psText(on?"Səs açıq":"Səs bağlı"),"success");
    }catch(error){setNote(error.message||String(error));}finally{setBusy(false);}
  };
  const remove = async row => {
    if(!(await confirmAsk(`, `${MARK} const toggleBeep`],
 ['        h("p", { className: "mt-1 text-xs text-muted" }, kindLabel(row))),\n      h("button", { type: "button", disabled: busy, className: "ps-printer-find-button", onClick: () => edit(row) }, L("Dəyişdir", "Değiştir", "Change")),',
  `        h("p", { className: "mt-1 text-xs text-muted" }, kindLabel(row)),
        row.beep ? h("p", { className: "ps-printer-beep-hint" }, psText("Çek çıxanda printer səs siqnalı verir. Printerin öz dinamiki olmalıdır.")) : null),
      h("button", { type: "button", disabled: busy, className: "ps-printer-beep" + (row.beep ? " is-on" : ""), "aria-pressed": !!row.beep, onClick: () => void toggleBeep(row) }, psText(row.beep ? "Səs açıq" : "Səs bağlı")),
      h("button", { type: "button", disabled: busy, className: "ps-printer-find-button", onClick: () => edit(row) }, L("Dəyişdir", "Değiştir", "Change")),`, 'className: "ps-printer-beep" + (row.beep'],
 ['categoryIds:draft.kitchenEnabled?(existing?.categoryIds||draft.categoryIds||[]):[]};',
  'categoryIds:draft.kitchenEnabled?(existing?.categoryIds||draft.categoryIds||[]):[],beep:!!(existing?existing.beep:draft.beep)};', 'beep:!!(existing?existing.beep:draft.beep)'],
]);
const css=path.join(root,'possistem-system.css');
if(!fs.readFileSync(css,'utf8').includes(MARK)){fs.appendFileSync(css,'\n'+MARK+`
.ps-printer-beep{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 14px;border-radius:12px;border:1px solid var(--color-hairline,rgba(255,255,255,.14));color:var(--color-muted,#a8a29e);font-size:14px;background:transparent}
.ps-printer-beep::before{content:"";width:10px;height:10px;border-radius:50%;background:currentColor;opacity:.45}
.ps-printer-beep.is-on{border-color:rgba(22,163,74,.55);background:rgba(22,163,74,.12);color:#16a34a}
.ps-printer-beep.is-on::before{opacity:1;box-shadow:0 0 0 3px rgba(22,163,74,.22)}
.ps-printer-beep:disabled{opacity:.45}
.ps-printer-beep-hint{margin-top:4px;font-size:12px;color:#16a34a}
`);n++;}
console.log(n?'beep-void: applied ('+n+')':'beep-void: already applied');
