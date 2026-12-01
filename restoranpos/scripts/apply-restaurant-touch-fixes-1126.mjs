#!/usr/bin/env node
/**
 * Owner reports of 2026-11-26.
 *
 * 1. "There are no new items to send to the kitchen": the order page's send button stayed enabled once every line had
 *    already gone to the kitchen, so a second tap hit the core's empty-submit error. The button now needs a draft line,
 *    and a tap without one says so in Azerbaijani instead of calling the core.
 * 2. Əlavələr (modifier options such as Dönər → Acılı / Acısız) could only be deleted. Each option now has "Adı dəyiş",
 *    and the selected group can be renamed too. Both reuse the core's upsert-by-id, keeping price, order and settings.
 *
 * (The tap landing on another table when the left rail closed was CSS only: see possistem-system.css.)
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* POS_TOUCH_FIXES_1126 */';
const file=path.join(root,'index-DAmHwBc4.js');
let s=fs.readFileSync(file,'utf8');let n=0;
const swap=(a,b,done)=>{if(s.includes(done))return;if(s.split(a).length!==2)throw Error('touch-fixes-1126: anchor changed: '+a.slice(0,90));s=s.replace(a,()=>b);n++;};

// 1. Send to kitchen only when something new is in the cart.
swap(`  const submitKitchen = async () => {
    if (!order || submitting) return;
    setSubmitting(true);`,
`  const submitKitchen = async () => {
    if (!order || submitting) return;
    ${MARK} if (!(order.items ?? []).some((i) => i.status === "draft")) { toast(psText("Mətbəxə göndəriləcək yeni məhsul yoxdur"), "info"); return; }
    setSubmitting(true);`,
`${MARK} if (!(order.items ?? []).some((i) => i.status === "draft"))`);
swap(`disabled: !order || submitting || cartItems.length === 0,
            onClick: () => void submitKitchen(),`,
`disabled: !order || submitting || !cartItems.some((i) => i.status === "draft"),
            onClick: () => void submitKitchen(),`,
`!cartItems.some((i) => i.status === "draft"),
            onClick: () => void submitKitchen(),`);

// 2a. usePrompt can start with a value (rename shows the current name).
swap(`      resolveRef.current?.(null);
      setValue("");
      setPending({ message, ...options });`,
`      resolveRef.current?.(null);
      setValue(options?.value ?? "");
      setPending({ message, ...options });`,
`setValue(options?.value ?? "");`);

// 2b. Rename helpers inside PsMenuCatalog.
swap(`function PsMenuCatalog() {
  const { t, lang } = useI18n();
  const [confirm, confirmDialog] = useConfirm();`,
`function PsMenuCatalog() {
  const { t, lang } = useI18n();
  const [confirm, confirmDialog] = useConfirm();
  ${MARK} const [psAskName, psAskDialog] = usePrompt();
  const psKeepOther = (old, oldAz, name) => (!old || old === oldAz ? name : old);
  const psRenameModifier = async (mod, group) => {
    const name = (await psAskName(psText("Əlavənin adı"), { value: mod.nameAz }))?.trim();
    if (!name || name === mod.nameAz) return;
    setSaving(true);
    const res = await window.pos.catalogAdmin.upsertModifier({ id: mod.id, groupId: group.id, nameAz: name, nameTr: psKeepOther(mod.nameTr, mod.nameAz, name), nameEn: psKeepOther(mod.nameEn, mod.nameAz, name), priceDeltaMinor: Number(mod.priceDeltaMinor) || 0, isDefault: mod.isDefault ? 1 : 0, sortOrder: Number(mod.sortOrder) || 0 }, { idempotencyKey: newIdempotencyKey() });
    setSaving(false);
    if (!res.success) { toast(res.error.message, "danger"); return; }
    toast(t.common.save, "success");
    await loadModifiers();
  };
  const psRenameGroup = async (group) => {
    if (!group) return;
    const name = (await psAskName(psText("Qrupun adı"), { value: group.nameAz }))?.trim();
    if (!name || name === group.nameAz) return;
    setSaving(true);
    const res = await window.pos.catalogAdmin.upsertModifierGroup({ id: group.id, nameAz: name, nameTr: psKeepOther(group.nameTr, group.nameAz, name), nameEn: psKeepOther(group.nameEn, group.nameAz, name), minSelect: Number(group.minSelect) || 0, maxSelect: Number(group.maxSelect ?? 1), required: group.required ? 1 : 0, multiSelect: group.multiSelect ? 1 : 0, sortOrder: Number(group.sortOrder) || 0 }, { idempotencyKey: newIdempotencyKey() });
    setSaving(false);
    if (!res.success) { toast(res.error.message, "danger"); return; }
    toast(t.common.save, "success");
    await loadModifiers();
  };`,
`${MARK} const [psAskName, psAskDialog] = usePrompt();`);

// 2c. Group rename next to the group picker; option rename next to delete.
swap(`/* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-2 sm:grid-cols-[10rem_1fr_6rem_auto]", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("select", { value: modGroupId, onChange: (e) => setModGroupId(e.target.value), className: "ps-catalog-search", children: modifierGroups.map((g) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: g.id, children: localizedName(g, lang) }, g.id)) }),`,
`/* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-2 sm:grid-cols-[10rem_auto_1fr_6rem_auto]", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("select", { value: modGroupId, onChange: (e) => setModGroupId(e.target.value), className: "ps-catalog-search", children: modifierGroups.map((g) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: g.id, children: localizedName(g, lang) }, g.id)) }),
              ${MARK} jsxRuntimeExports.jsx("button", { type: "button", disabled: saving || !modGroupId, onClick: () => void psRenameGroup(modifierGroups.find((g) => g.id === modGroupId)), className: "ps-kebab ps-mod-rename", children: psText("Adı dəyiş") }),`,
`${MARK} jsxRuntimeExports.jsx("button", { type: "button", disabled: saving || !modGroupId,`);
swap(`              /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", className: "ps-kebab is-danger", onClick: () => void removeModifier(mod.id), children: t.staff.delete })`,
`              ${MARK} jsxRuntimeExports.jsx("button", { type: "button", disabled: saving, className: "ps-kebab ps-mod-rename", onClick: () => void psRenameModifier(mod, group), children: psText("Adı dəyiş") }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", className: "ps-kebab is-danger", onClick: () => void removeModifier(mod.id), children: t.staff.delete })`,
`onClick: () => void psRenameModifier(mod, group)`);

// 2d. Render the rename dialog with the catalog's other dialogs.
const k=s.indexOf('function PsMenuCatalog() {'),e=s.indexOf('\nfunction ',k+10);
const tail=s.slice(k,e);
if(!tail.includes('psAskDialog\n  ] });')){
  const a='    confirmDialog\n  ] });\n}';
  if(!tail.endsWith(a)&&tail.split(a).length!==2)throw Error('touch-fixes-1126: PsMenuCatalog tail changed');
  s=s.slice(0,k)+tail.replace(a,'    confirmDialog,\n    psAskDialog\n  ] });\n}')+s.slice(e);n++;
}

// 4. The waiter who opened the bill (orders.user_id; the phone's own waiter when a phone opened it) on the floor tile and
//    in the order header, as on the printed bill and the kitchen ticket.
swap(`          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "table-tile__status", children: statusText }),`,
`          ${MARK} jsxRuntimeExports.jsxs("span", { className: "table-tile__meta", children: [
            jsxRuntimeExports.jsx("span", { className: "table-tile__status", children: statusText }),
            table.orderId && table.waiterName ? jsxRuntimeExports.jsx("span", { className: "table-tile__waiter", title: table.waiterName, children: table.waiterName }) : null
          ] }),`,
`className: "table-tile__waiter"`);
swap(`            order ? psTemplate([" · ",""], [psStatusText(order.status)]) : ""
          ] })`,
`            order ? psTemplate([" · ",""], [psStatusText(order.status)]) : "",
            ${MARK} order?.waiterName ? " · " + psText("Ofisiant") + ": " + order.waiterName : ""
          ] })`,
`order?.waiterName ? " · " + psText("Ofisiant") + ": " + order.waiterName : ""`);

// 5. Payment: the cashier keeps their own received-cash buttons (50, 60, 80 ₼…) next to the suggestions. "+" adds one,
//    a long press (right click) removes it. Kept on this till only, like the other cashier conveniences.
swap(`  const suggestions=[...new Set([amount,Math.ceil(amount/2000)*2000,Math.ceil(amount/5000)*5000])].filter(v=>v>=amount&&v>0).slice(0,3);`,
`  const suggestions=[...new Set([amount,Math.ceil(amount/2000)*2000,Math.ceil(amount/5000)*5000])].filter(v=>v>=amount&&v>0).slice(0,3);
  ${MARK} const [psCashPresets,setPsCashPresets]=reactExports.useState(()=>{try{return JSON.parse(localStorage.getItem("ps-cash-presets")||"[]").filter(v=>Number.isInteger(v)&&v>0).slice(0,12);}catch{return [];}});
  const [psAskPreset,psPresetDialog]=usePrompt();
  const psSavePresets=list=>{setPsCashPresets(list);try{localStorage.setItem("ps-cash-presets",JSON.stringify(list));}catch{}};
  const psAddPreset=async()=>{const raw=await psAskPreset(psText("Alınan məbləğ şablonu (₼)"),{placeholder:"50"});if(raw==null)return;const v=parseMoneyInput(raw);if(v==null||v<=0){toast(psText("Məbləği düzgün yazın"),"warning");return;}psSavePresets([...new Set([...psCashPresets,v])].sort((a,b)=>a-b).slice(0,12));};`,
`const [psCashPresets,setPsCashPresets]=`);
swap(`          h('div',{className:'pm-pay-quick'},suggestions.map(value=>h('button',{key:value,type:'button',disabled:busy,onClick:()=>setTenderedInput((value/100).toFixed(2))},formatMoney(value)))),`,
`          h('div',{className:'pm-pay-quick'},suggestions.map(value=>h('button',{key:value,type:'button',disabled:busy,onClick:()=>setTenderedInput((value/100).toFixed(2))},formatMoney(value)))),
          h('div',{className:'pm-pay-presets','aria-label':psText('Alınan məbləğ şablonları')},psCashPresets.map(value=>h('button',{key:value,type:'button',disabled:busy,className:value<amount?'is-short':'',title:psText('Silmək üçün basıb saxlayın'),
            onClick:()=>setTenderedInput((value/100).toFixed(2)),onContextMenu:e=>{e.preventDefault();psSavePresets(psCashPresets.filter(x=>x!==value));toast(formatMoney(value)+' '+psText('şablonu silindi'),'info');}},formatMoney(value))),
            h('button',{type:'button',className:'pm-pay-preset-add',disabled:busy,onClick:()=>void psAddPreset(),'aria-label':psText('Şablon əlavə et'),title:psText('Şablon əlavə et')},'+')),`,
`className:'pm-pay-presets'`);
swap(`    promptDialog,dialogs);
}`,`    promptDialog,psPresetDialog,dialogs);
}`,`promptDialog,psPresetDialog,dialogs`);

// 6. The floor tile names the waiter: the one who opened the bill, or else the one the owner gave the table to on the
//    phones page (Masa 1–10 → Elvin). Read through main every 30 s while the floor is open.
swap(`  const reduce = useReducedMotion();
  const number = tableNumber(table);`,
`  const reduce = useReducedMotion();
  ${MARK} const psAssigned = usePsTableWaiters()[table.id] || "";
  const psWaiter = table.orderId && table.waiterName ? table.waiterName : psAssigned;
  const number = tableNumber(table);`,
`const psAssigned = usePsTableWaiters()[table.id]`);
swap(`table.orderId && table.waiterName ? jsxRuntimeExports.jsx("span", { className: "table-tile__waiter", title: table.waiterName, children: table.waiterName }) : null`,
`psWaiter ? jsxRuntimeExports.jsx("span", { className: "table-tile__waiter", title: psWaiter, children: psWaiter }) : null`,
`title: psWaiter, children: psWaiter`);
if(!s.includes('function usePsTableWaiters(')){
  s+=`
${MARK}
let psTableWaitersMap = {}, psTableWaitersTimer = 0;
const psTableWaitersSubs = new Set();
function psLoadTableWaiters() {
  window.possistemPhones?.call({ action: "tables" }).then((r) => {
    if (!r?.success || !r.data || typeof r.data !== "object") return;
    psTableWaitersMap = r.data; psTableWaitersSubs.forEach((f) => f(r.data));
  }).catch(() => {});
}
function usePsTableWaiters() {
  const [map, setMap] = reactExports.useState(psTableWaitersMap);
  reactExports.useEffect(() => {
    psTableWaitersSubs.add(setMap);
    if (psTableWaitersSubs.size === 1) { psLoadTableWaiters(); psTableWaitersTimer = setInterval(psLoadTableWaiters, 30000); }
    return () => { psTableWaitersSubs.delete(setMap); if (!psTableWaitersSubs.size) clearInterval(psTableWaitersTimer); };
  }, []);
  return map;
}
`;n++;
}

// 7. "Ballı tort grew and the others vanished": switching tables from the order page (the phone banner's "Masaya keç")
//    shows the loading screen, which unmounts the product section. The ResizeObserver kept watching the detached
//    section, measured it at 0 px, set the grid to 1 column × 1 row (one huge card, the rest on later pages) and never
//    measured again. The hook now follows the live section through a callback ref and ignores a detached/empty grid.
swap(`  const ref = reactExports.useRef(null);
  const previous = reactExports.useRef({ columns: 1, rows: 1, cardHeight: 100, capacity: 1 });`,
`  ${MARK} const [psSection, ref] = reactExports.useState(null), psRemeasure = reactExports.useRef(null);
  const previous = reactExports.useRef({ columns: 1, rows: 1, cardHeight: 100, capacity: 1 });`,
`const [psSection, ref] = reactExports.useState(null), psRemeasure`);
swap(`    const section = ref.current;
    if (!section) return;
    let active = true, frame = null;`,
`    const section = psSection;
    if (!section) return;
    let active = true, frame = null;`,
`    const section = psSection;`);
swap(`      const grid2 = section.querySelector(".pm-sale-fit");
      if (!grid2) return;`,
`      const grid2 = (section.isConnected ? section : document).querySelector(".pm-sale-fit");
      if (!grid2 || !grid2.isConnected || grid2.clientWidth < 1 || grid2.clientHeight < 1) return;`,
`if (!grid2 || !grid2.isConnected || grid2.clientWidth < 1`);
swap(`    measure();
    const observer = typeof window.ResizeObserver === "function" ? new window.ResizeObserver(schedule) : null;`,
`    psRemeasure.current = measure;
    measure();
    const observer = typeof window.ResizeObserver === "function" ? new window.ResizeObserver(schedule) : null;`,
`psRemeasure.current = measure;`);
swap(`  }, [itemCount, loading, setPage]);
  return { ...layout, ref };`,
`  }, [psSection, itemCount, loading, setPage]);
  reactExports.useLayoutEffect(() => { psRemeasure.current?.(); }); // every render: cheap, and sets state only when the numbers change
  return { ...layout, ref };`,
`[psSection, itemCount, loading, setPage]`);

// 3. A phone order now waits at the till as unsent lines ("Kassaya göndər"): the cashier sees a banner with a sound,
//    opens the table, checks it and sends it to the kitchen. Main gets the hook from waiter-phones.cjs (onOrder) and
//    pokes the window; no OS toast, since Windows hides those while the till runs full screen.
if(!s.includes('"ps-phone-order"')){
  s+=`
${MARK}
window.addEventListener("ps-phone-order", (event) => {
  const o = event.detail || {};
  let box = document.getElementById("ps-phone-orders");
  if (!box) { box = document.createElement("div"); box.id = "ps-phone-orders"; box.setAttribute("role", "status"); box.setAttribute("aria-live", "assertive"); document.body.appendChild(box); }
  const card = document.createElement("div"); card.className = "ps-phone-order";
  const text = document.createElement("div"); text.className = "ps-phone-order__text";
  const title = document.createElement("strong"); title.textContent = (o.label || "Masa") + " — " + psText("Ofisiantdan yeni sifariş");
  const sub = document.createElement("span"); sub.textContent = [o.waiter, (Number(o.count) || 0) + " " + psText("məhsul"), psText("Kassada qəbul edib mətbəxə göndərin")].filter(Boolean).join(" · ");
  text.append(title, sub);
  const close = () => { card.remove(); if (!box.children.length) box.remove(); };
  const go = document.createElement("button"); go.type = "button"; go.className = "ps-phone-order__go"; go.textContent = psText("Masaya keç");
  go.onclick = () => { close(); if (o.tableId) location.hash = "#/orders/" + encodeURIComponent(o.tableId); };
  const x = document.createElement("button"); x.type = "button"; x.className = "ps-phone-order__x"; x.textContent = psText("Bağla"); x.onclick = close;
  card.append(text, go, x); box.prepend(card);
  while (box.children.length > 4) box.lastChild.remove();
  try { const ac = new (window.AudioContext || window.webkitAudioContext)(); [0, 0.22].forEach((at, i) => { const osc = ac.createOscillator(), gain = ac.createGain(); osc.frequency.value = i ? 1175 : 880; gain.gain.setValueAtTime(0.0001, ac.currentTime + at); gain.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + at + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + at + 0.18); osc.connect(gain).connect(ac.destination); osc.start(ac.currentTime + at); osc.stop(ac.currentTime + at + 0.2); }); setTimeout(() => ac.close(), 800); } catch {}
});
`;n++;
}
const mainFile=path.join(root,'index.js');
let mainSrc=fs.readFileSync(mainFile,'utf8');
if(!mainSrc.includes('action==="tables"')){
  const a='async function _psPhonesConfig(t){try{';
  if(mainSrc.split(a).length!==2)throw Error('touch-fixes-1126: phones config changed');
  // ponytail: a LAN terminal till shows no assignments (the phone list lives on the main till); route it if owners ask.
  mainSrc=mainSrc.replace(a,()=>a+'if(t?.action==="tables")return y(globalThis.__psLanRoute?{}:await _psPhonesGet().tableWaiters());');
  fs.writeFileSync(mainFile,mainSrc);n++;
}
if(!mainSrc.includes('_psPhonesTillAlert')){
  const a='_psPhones=require("./waiter-phones.cjs")({file:';
  if(mainSrc.split(a).length!==2)throw Error('touch-fixes-1126: main phone wiring changed');
  mainSrc=mainSrc.replace(a,()=>'_psPhones=require("./waiter-phones.cjs")({onOrder:o=>_psPhonesTillAlert(o),file:');
  mainSrc=mainSrc.replace('function _psPhonesGet(){',()=>'function _psPhonesTillAlert(o){try{const detail=JSON.stringify({tableId:String(o.tableId||""),label:String(o.label||""),waiter:String(o.waiter||""),count:Number(o.count)||0});for(const w of c.BrowserWindow.getAllWindows()){if(w.isDestroyed())continue;w.webContents.executeJavaScript("window.dispatchEvent(new CustomEvent(\\"ps-phone-order\\",{detail:"+detail+"}))").catch(()=>{});w.isFocused()||w.flashFrame(!0)}}catch{}}\nfunction _psPhonesGet(){');
  fs.writeFileSync(mainFile,mainSrc);n++;
}

const css=`\n${MARK}\n.ps-catalog-mods .ps-mod-rename{white-space:nowrap;min-height:44px;padding:0 14px}\n`;
const phoneCss=`\n/* POS_PHONE_ORDER_1126 */
#ps-phone-orders{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483000;display:grid;gap:10px;width:min(560px,calc(100vw - 32px))}
.ps-phone-order{display:flex;align-items:center;gap:12px;padding:14px 14px 14px 18px;border-radius:14px;background:#fff7e0;border:2px solid #e2a312;color:#3d2a00;box-shadow:0 12px 32px #2a1d0033;animation:ps-phone-in .2s ease-out}
.ps-phone-order__text{flex:1;min-width:0;display:grid;gap:3px}
.ps-phone-order__text strong{font-size:18px;line-height:1.25}
.ps-phone-order__text span{font-size:14px;line-height:1.35;color:#6b4d00}
.ps-phone-order button{min-height:48px;padding:0 16px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}
.ps-phone-order__go{background:#155dce;color:#fff;border:0}
.ps-phone-order__x{background:transparent;color:#6b4d00;border:1px solid #d9b45a}
@keyframes ps-phone-in{from{opacity:0;transform:translateY(-8px)}}
@media(prefers-reduced-motion:reduce){.ps-phone-order{animation:none}}
@media(max-width:560px){.ps-phone-order{flex-wrap:wrap}.ps-phone-order__text{flex-basis:100%}}
`;
const cssFile=path.join(root,'possistem-system.css');
if(!fs.readFileSync(cssFile,'utf8').includes(MARK)){fs.appendFileSync(cssFile,css);n++;}
if(!fs.readFileSync(cssFile,'utf8').includes('POS_PHONE_ORDER_1126')){fs.appendFileSync(cssFile,phoneCss);n++;}
if(!fs.readFileSync(cssFile,'utf8').includes('POS_CASH_PRESETS_1126')){fs.appendFileSync(cssFile,`\n/* POS_CASH_PRESETS_1126 */\n.pm-pay-presets{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}\n.pm-pay-presets>button{flex:1 0 72px;min-height:48px;padding:8px 10px;border:1px solid #9fbfe4;border-radius:7px;background:#eef5ff;color:#1d4f8f;font:inherit;font-size:15px;font-weight:700;cursor:pointer;touch-action:manipulation;-webkit-user-select:none;user-select:none}\n.pm-pay-presets>button.is-short{opacity:.55}\n.pm-pay-presets>.pm-pay-preset-add{flex:0 0 56px;border-style:dashed;background:#fff;font-size:24px;line-height:1}\n`);n++;}
if(!fs.readFileSync(cssFile,'utf8').includes('POS_TILE_WAITER_1126')){fs.appendFileSync(cssFile,`\n/* POS_TILE_WAITER_1126 */\n.table-tile__meta{display:flex;flex-direction:column;gap:2px;min-width:0}\n.table-tile__waiter{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600;opacity:.85}\n`);n++;}
if(n)fs.writeFileSync(file,s);
console.log('touch-fixes-1126: '+n+' change(s)');
