#!/usr/bin/env node
/**
 * Owner request 2026-11-30: the floor shows 16 tables a page (4×4) on a 1024×768 till; let a venue with
 * more tables shrink the tiles from Settings so 20, 25 or 30 fit on one page. 16 stays the default and
 * looks exactly as before. The choice is per computer (localStorage): each till picks for its own screen.
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* POS_FLOOR_SIZE_1201 */',END='/* END_POS_FLOOR_SIZE_1201 */';
const file=path.join(root,'index-DAmHwBc4.js');
let s=fs.readFileSync(file,'utf8');
const swap=(a,b,done)=>{if(s.includes(done))return;if(s.split(a).length!==2)throw Error('floor-size-1201: anchor changed: '+a.slice(0,90));s=s.replace(a,()=>b);};

for(let at;(at=s.indexOf(MARK+'\nconst PS_FLOOR_SIZES'))>=0;){const end=s.indexOf(END,at);if(end<0)throw Error('floor-size-1201: end marker missing');s=s.slice(0,at)+s.slice(end+END.length);}
const COMPONENTS=`${MARK}
const PS_FLOOR_SIZES = { 16: [4, 4], 20: [5, 4], 25: [5, 5], 30: [6, 5] };
function psFloorSizeRead() { try { const n = Number(localStorage.getItem("ps.floorSize")); return PS_FLOOR_SIZES[n] ? n : 16; } catch { return 16; } }
function usePsFloorSize() {
  const [n, setN] = reactExports.useState(psFloorSizeRead);
  reactExports.useEffect(() => { const on = () => setN(psFloorSizeRead()); window.addEventListener("ps-floor-size", on); window.addEventListener("storage", on);
    return () => { window.removeEventListener("ps-floor-size", on); window.removeEventListener("storage", on); }; }, []);
  const [cols, rows] = PS_FLOOR_SIZES[n];
  return { n, cols, rows };
}
/** Settings → Masalar ekranı: how many tables one floor page holds on this computer. */
function PsFloorSizeSettings() {
  const L = psAdminText, { n } = usePsFloorSize();
  const pick = (v) => { try { localStorage.setItem("ps.floorSize", String(v)); } catch {} window.dispatchEvent(new Event("ps-floor-size")); };
  return jsxRuntimeExports.jsxs("div", { className: "ps-floor-size", children: [
    jsxRuntimeExports.jsx("p", { className: "ps-floor-size-hint", children: L("Bir səhifədə neçə masa görünsün. Çox masa seçəndə kartlar kiçilir. Bu seçim yalnız bu kompüterə aiddir: hər kassa öz ekranına görə seçir.",
      "Bir sayfada kaç masa görünsün. Çok masa seçince kartlar küçülür. Bu seçim yalnızca bu bilgisayar içindir.", "How many tables one page shows. More tables means smaller tiles. This computer only.") }),
    jsxRuntimeExports.jsx("div", { className: "ps-floor-size-options", role: "radiogroup", "aria-label": L("Səhifədə masa sayı", "Sayfadaki masa sayısı", "Tables per page"), children:
      Object.entries(PS_FLOOR_SIZES).map(([k, [c, r]]) => jsxRuntimeExports.jsxs("button", { type: "button", role: "radio", "aria-checked": n === Number(k),
        className: "ps-floor-size-option" + (n === Number(k) ? " is-on" : ""), onClick: () => pick(k), children: [
          jsxRuntimeExports.jsx("span", { className: "ps-floor-size-preview", "aria-hidden": true, style: { gridTemplateColumns: \`repeat(\${c},1fr)\` },
            children: Array.from({ length: c * r }, (_, i) => jsxRuntimeExports.jsx("i", {}, i)) }),
          jsxRuntimeExports.jsx("b", { children: k + L(" masa", " masa", " tables") }),
          jsxRuntimeExports.jsx("small", { children: c + " × " + r + (k === "16" ? L(" · standart", " · standart", " · default") : "") })] }, k)) })] });
}
${END}
`;
swap('function FloorTableTile(',COMPONENTS+'function FloorTableTile(',MARK+'\nconst PS_FLOOR_SIZES');

// The page size and the grid follow the choice; 16 keeps the original 4×4 classes untouched.
swap('const tablePageSize = 16;',`${MARK} const psFloor = usePsFloorSize(); const tablePageSize = psFloor.n;`,'const tablePageSize = psFloor.n;');
swap('className: "pm-floor-grid grid min-h-0 min-w-0 flex-1 grid-cols-4 grid-rows-4 gap-x-3 gap-y-3 max-[1280px]:gap-x-2.5 max-[1280px]:gap-y-2.5", children: [',
 'className: psFloor.n === 16 ? "pm-floor-grid grid min-h-0 min-w-0 flex-1 grid-cols-4 grid-rows-4 gap-x-3 gap-y-3 max-[1280px]:gap-x-2.5 max-[1280px]:gap-y-2.5" : "pm-floor-grid pm-floor-grid--dense grid min-h-0 min-w-0 flex-1", "data-floor-size": psFloor.n, style: psFloor.n === 16 ? void 0 : { "--ps-floor-cols": psFloor.cols, "--ps-floor-rows": psFloor.rows }, children: [',
 '"data-floor-size": psFloor.n');

// Settings → Ekran: first block, before the motion switch.
const SCREEN='jsxRuntimeExports.jsxs(SettingsAccordion, { id: "screen", title: psText("Display"), hint: psText("Appearance, window size and touch"), children: [';
swap(SCREEN,SCREEN+`
      ${MARK} jsxRuntimeExports.jsxs("section",{className:"glass space-y-3 rounded-2xl p-5",children:[jsxRuntimeExports.jsx("h2",{className:"font-display text-lg text-cream",children:psAdminText("Masalar ekranı","Masalar ekranı","Tables screen")}),jsxRuntimeExports.jsx(PsFloorSizeSettings,{})]}),`,'jsxRuntimeExports.jsx(PsFloorSizeSettings,{})]})');
fs.writeFileSync(file,s);

// Main process: POSSİSTEM admin edits a restaurant's printer routing from the admin panel (settings.set kitchen.stations
// through the signed core.batch command); costing.resetAt stays the only other key the site may write.
{const mainFile=path.join(root,'index.js');let m=fs.readFileSync(mainFile,'utf8');
 const a='if(method==="settings.set"&&payload.key!=="costing.resetAt"){',b='if(method==="settings.set"&&!["costing.resetAt","kitchen.stations"].includes(payload.key)){';
 if(!m.includes(b)){if(m.split(a).length!==2)throw Error('floor-size-1201: portal settings guard changed');m=m.replace(a,()=>b);fs.writeFileSync(mainFile,m);}}
const cssFile=path.join(root,'possistem-system.css');let css=fs.readFileSync(cssFile,'utf8');
for(let at;(at=css.indexOf(MARK))>=0;){const end=css.indexOf(END,at);if(end<0)throw Error('floor-size-1201: css end marker missing');css=css.slice(0,at)+css.slice(end+END.length);}
css+=`\n${MARK}
@media(min-width:551px){.pm-floor .pm-floor-grid--dense{grid-template-columns:repeat(var(--ps-floor-cols),minmax(0,1fr));grid-template-rows:repeat(var(--ps-floor-rows),minmax(0,1fr));grid-auto-rows:auto;gap:8px}}
.pm-floor .pm-floor-grid--dense .table-tile{min-height:0;padding:8px 10px;gap:2px}
.pm-floor .pm-floor-grid--dense .table-tile__num{font-size:30px}
.pm-floor .pm-floor-grid--dense[data-floor-size="25"] .table-tile__num,.pm-floor .pm-floor-grid--dense[data-floor-size="30"] .table-tile__num{font-size:24px}
.pm-floor .pm-floor-grid--dense .table-tile__num.table-tile__name{font-size:15px}
.pm-floor .pm-floor-grid--dense .table-tile__status,.pm-floor .pm-floor-grid--dense .table-tile__waiter{font-size:11px}
.pm-floor .pm-floor-grid--dense .table-tile__amount{font-size:13px}
.ps-floor-size{display:grid;gap:12px}
.ps-floor-size-hint{margin:0;font-size:14px;color:var(--color-muted,#64748b)}
.ps-floor-size-options{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.ps-floor-size-option{display:grid;justify-items:center;gap:6px;min-height:44px;padding:14px 10px;border:1px solid #cbd8e7;border-radius:12px;background:var(--color-surface,#fff);color:var(--color-cream,#0f172a);cursor:pointer}
.ps-floor-size-option.is-on{border-color:#253c77;box-shadow:inset 0 0 0 2px #253c77}
.ps-floor-size-option b{font-size:16px}
.ps-floor-size-option small{font-size:12px;color:var(--color-muted,#64748b)}
.ps-floor-size-preview{display:grid;gap:3px;width:84px;height:62px}
.ps-floor-size-preview i{border-radius:3px;background:#cbd8e7}
.ps-floor-size-option.is-on .ps-floor-size-preview i{background:#253c77}
${END}
`;
fs.writeFileSync(cssFile,css);
console.log('floor-size-1201: 16/20/25/30 tables per page from Settings');
