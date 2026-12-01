#!/usr/bin/env node
/**
 * Owner request 2026-11-22: voiding a dish that is already in the kitchen asked "how many" and "why" in two plain text
 * prompts. Now one dialog: the dish, how many went to the kitchen, a − n + stepper with "n ədəd ləğv olunacaq", what stays
 * on the table, one-tap reasons (or a typed one), and a note that the kitchen/station printer gets a LƏĞV ticket (the
 * core prints it: orders.voidItem -> queueVoidTickets). Applies to the cart group "Ləğv" / "−" and the line void.
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* POS_VOID_DIALOG_1122 */';
const file=path.join(root,'index-DAmHwBc4.js'),css=path.join(root,'possistem-system.css');
let s=fs.readFileSync(file,'utf8');
const once=(a,b)=>{if(s.split(a).length!==2)throw Error('void-dialog: anchor changed: '+a.slice(0,90));s=s.replace(a,()=>b);};
let changed=false;
// The helper lives at the end of the bundle: placed before PsQrInbox it sat inside the QR-orders block, which that
// patch rewrites on every assemble, so the helper vanished while the calls to it stayed.
if(!s.includes('function psAskVoid(')){s+='\n'+MARK+`
function psAskVoid({name,total,preset,table,kitchen}){
 return new Promise(resolve=>{
  const host=document.createElement('div');document.body.appendChild(host);const root=clientExports.createRoot(host);
  const done=v=>{root.unmount();host.remove();resolve(v);};
  const REASONS=[psText('Müştəri imtina etdi'),psText('Səhv sifariş'),psText('Gecikdi'),psText('Məhsul bitib')];
  function D(){
   const h=psH,[qty,setQty]=reactExports.useState(Math.min(Math.max(preset||1,1),total)),[reason,setReason]=reactExports.useState(''),[other,setOther]=reactExports.useState('');
   const why=(reason===psText('Digər')?other:reason).trim(),ok=qty>=1&&qty<=total&&why.length>0;
   reactExports.useEffect(()=>{const k=e=>{if(e.key==='Escape')done(null);if(e.key==='Enter'&&ok)done({qty,reason:why});};document.addEventListener('keydown',k);return()=>document.removeEventListener('keydown',k);},[qty,why,ok]);
   const step=d=>setQty(q=>Math.min(total,Math.max(1,q+d)));
   return h('div',{className:'ps-void-overlay',onClick:e=>{if(e.target===e.currentTarget)done(null);}},
    h('div',{className:'ps-void-dialog',role:'dialog','aria-modal':'true','aria-labelledby':'ps-void-title'},
     h('p',{className:'ps-void-kicker'},psText('Ləğv et')+(table?' · '+table:'')),
     h('h2',{id:'ps-void-title',className:'ps-void-name'},name),
     h('p',{className:'ps-void-sent'},psText('Mətbəxə göndərilib')+': '+total),
     total>1&&h('p',{className:'ps-void-q'},psText('Neçə ədəd ləğv olunsun?')),
     total>1&&h('div',{className:'ps-void-stepper'},
      h('button',{type:'button',onClick:()=>step(-1),disabled:qty<=1,'aria-label':'−'},'−'),
      h('output',{'aria-live':'polite'},qty),
      h('button',{type:'button',onClick:()=>step(1),disabled:qty>=total,'aria-label':'+'},'+'),
      h('button',{type:'button',className:'ps-void-all',onClick:()=>setQty(total),disabled:qty===total},psText('Hamısı')+' ('+total+')')),
     h('div',{className:'ps-void-summary'},
      h('strong',null,qty+' '+psText('ədəd ləğv olunacaq')),
      total-qty>0&&h('span',null,psText('Masada qalacaq')+': '+(total-qty))),
     h('p',{className:'ps-void-q'},psText('Ləğv səbəbi')),
     h('div',{className:'ps-void-reasons'},[...REASONS,psText('Digər')].map(r=>h('button',{key:r,type:'button','aria-pressed':reason===r,className:reason===r?'on':'',onClick:()=>setReason(r)},r))),
     reason===psText('Digər')&&h('input',{className:'ps-void-other',autoFocus:true,value:other,maxLength:200,placeholder:psText('Səbəbi yazın'),onChange:e=>setOther(e.target.value)}),
     kitchen&&h('p',{className:'ps-void-kitchen'},psText('Mətbəxə ləğv çeki çap olunacaq: mətbəx bu məhsulu hazırlamayacaq.')),
     h('div',{className:'ps-void-actions'},
      h('button',{type:'button',className:'ps-void-cancel',onClick:()=>done(null)},psText('Geri')),
      h('button',{type:'button',className:'ps-void-go',disabled:!ok,onClick:()=>done({qty,reason:why})},psText('Ləğv et')+' · '+qty))));
  }
  root.render(psH(D));
 });
}
`;changed=true;}
if(!s.includes('const psAsk = await psAskVoid({ name: g.name')){
 // grouped cart line ("Ləğv" and "−" on a sent dish)
 once(`    let n = preset || 0;
    if (!n) {
      if (total > 1) {`,`    const psAsk = await psAskVoid({ name: g.name, total, preset: preset || 1, table: order.tableLabel || "", kitchen: sentLines.some((l) => l.status !== "served") });
    if (!psAsk) return;
    let n = psAsk.qty;
    if (false) {
      if (total > 1) {`);
 once(`    const reason = await prompt(t.order.void + " · " + g.name + " ×" + n + " — " + psLang4("səbəb", "neden", "reason", "причина"));
    if (!reason) return;`,`    const reason = psAsk.reason;`);
 // single line void
 once(`    let psVoidQty = 0;
    if ((item.quantity || 1) > 1) {`,`    const psAsk = await psAskVoid({ name: item.name, total: item.quantity || 1, preset: 1, table: order.tableLabel || "", kitchen: item.status !== "served" && item.status !== "draft" });
    if (!psAsk) return;
    let psVoidQty = psAsk.qty === (item.quantity || 1) ? 0 : psAsk.qty;
    if (false) {`);
 once(`    const reason = await prompt(t.order.void);
    if (!reason) return;
    setBusyItemId(item.id);
    const res = await window.pos.orders.voidItem(order.id, item.id, reason, void 0, psVoidQty);`,`    const reason = psAsk.reason;
    setBusyItemId(item.id);
    const res = await window.pos.orders.voidItem(order.id, item.id, reason, void 0, psVoidQty);`);
 changed=true;
}
if(changed){fs.writeFileSync(file,s);console.log('void-dialog: applied');}else console.log('void-dialog: already applied');
if(!fs.readFileSync(css,'utf8').includes(MARK))fs.appendFileSync(css,'\n'+MARK+`
.ps-void-overlay{position:fixed;inset:0;z-index:9000;display:grid;place-items:center;padding:16px;background:rgba(15,23,42,.48)}
.ps-void-dialog{width:min(560px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--ps-surface,#fff);color:var(--ps-ink,#0f172a);border-radius:18px;padding:22px 24px;box-shadow:0 24px 60px rgba(15,23,42,.28)}
.ps-void-kicker{margin:0;font-size:13px;font-weight:700;letter-spacing:.02em;color:var(--ps-danger,#c2410c)}
.ps-void-name{margin:2px 0 0;font-size:24px;line-height:1.2;font-weight:800}
.ps-void-sent{margin:4px 0 14px;font-size:14px;color:var(--ps-muted,#64748b)}
.ps-void-q{margin:14px 0 8px;font-size:14px;font-weight:700}
.ps-void-stepper{display:flex;align-items:center;gap:10px}
.ps-void-stepper button{min-width:56px;height:56px;border-radius:14px;border:1px solid var(--ps-line,#cbd5e1);background:var(--ps-bg,#f8fafc);font-size:26px;font-weight:700;color:inherit}
.ps-void-stepper button:disabled{opacity:.35}
.ps-void-stepper output{min-width:64px;text-align:center;font-size:32px;font-weight:800;font-variant-numeric:tabular-nums}
.ps-void-stepper .ps-void-all{margin-left:auto;font-size:15px;padding:0 16px}
.ps-void-summary{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px;margin-top:12px;padding:12px 14px;border-radius:12px;background:rgba(220,38,38,.08);border:1px solid rgba(220,38,38,.22)}
.ps-void-summary strong{font-size:18px;color:var(--ps-danger,#b91c1c)}
.ps-void-summary span{font-size:14px;color:var(--ps-muted,#475569)}
.ps-void-reasons{display:flex;flex-wrap:wrap;gap:8px}
.ps-void-reasons button{min-height:48px;padding:0 16px;border-radius:12px;border:1px solid var(--ps-line,#cbd5e1);background:var(--ps-bg,#f8fafc);font-size:15px;font-weight:600;color:inherit}
.ps-void-reasons button.on{background:var(--ps-brand,#1d4ed8);border-color:var(--ps-brand,#1d4ed8);color:#fff}
.ps-void-other{width:100%;margin-top:10px;min-height:48px;padding:0 14px;border-radius:12px;border:1px solid var(--ps-line,#cbd5e1);font-size:16px;background:var(--ps-surface,#fff);color:inherit}
.ps-void-kitchen{margin:14px 0 0;padding:10px 12px;border-radius:10px;background:rgba(234,179,8,.14);font-size:14px;line-height:1.4}
.ps-void-actions{display:flex;gap:10px;margin-top:18px}
.ps-void-actions button{flex:1;min-height:56px;border-radius:14px;font-size:17px;font-weight:700}
.ps-void-cancel{border:1px solid var(--ps-line,#cbd5e1);background:var(--ps-bg,#f8fafc);color:inherit}
.ps-void-go{border:0;background:var(--ps-danger,#dc2626);color:#fff}
.ps-void-go:disabled{opacity:.4}
`);
