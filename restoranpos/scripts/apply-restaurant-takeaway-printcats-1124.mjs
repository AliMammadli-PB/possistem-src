// 1.10.36: takeaway without a table + printer dishes chosen by whole category.
// - "Paket" on the floor header: core takeaway.start opens a bill on its own P-n table (area-takeaway),
//   so the order screen, kitchen tickets and payment work as for any table; the table leaves when paid.
// - Settings → Printer → "Bu printerdən çıxan yeməklər": dishes grouped by category; ticking a category
//   stores it in the station's categoryIds (core stationFor already routes by category and parent category),
//   so dishes added to that category later print there too.
// Steps stand alone: apply-restaurant-1924 puts PsKitchenStations back from printers/stations.js on every run.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), MARK = '/* POS_TAKEAWAY_PRINTCATS_1124 */', END = '/* END_POS_TAKEAWAY_PRINTCATS_1124 */';
const once = (s, a, b, label) => { if (s.split(a).length !== 2) throw Error('takeaway-printcats anchor missing or repeated: ' + label); return s.replace(a, b); };

// main: method registry
const mainFile = path.join(root, 'index.js'); let main = fs.readFileSync(mainFile, 'utf8');
if (!main.includes('"takeaway.start":{auth')) main = once(main, 'Cn={', 'Cn={"takeaway.start":{auth:!0,perm:"order.create",timeout:15e3,idempotent:!0},', 'method registry');
fs.writeFileSync(mainFile, main);

// preload: window.pos.delivery.takeaway()
const preloadFile = path.join(root, 'out/preload/index.js'); let preload = fs.readFileSync(preloadFile, 'utf8');
if (!preload.includes('"takeaway.start"')) preload = once(preload, '    start: (input) => call("delivery.start", input, { timeoutMs: 15000 }),',
  '    start: (input) => call("delivery.start", input, { timeoutMs: 15000 }),\n    takeaway: (input) => call("takeaway.start", input || {}, { timeoutMs: 15000 }),', 'preload');
fs.writeFileSync(preloadFile, preload);

const bundleFile = path.join(root, 'index-DAmHwBc4.js'); let r = fs.readFileSync(bundleFile, 'utf8');
for (let at; (at = r.indexOf(MARK)) >= 0;) { const end = r.indexOf(END, at); if (end < 0) throw Error('takeaway-printcats end marker missing'); r = r.slice(0, at) + r.slice(end + END.length); }
const COMPONENTS = `${MARK}
const PsBagIcon = createLucideIcon("shopping-bag", [["path", { d: "M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z", key: "hh9hay" }], ["path", { d: "M3 6h18", key: "d0wm0j" }], ["path", { d: "M16 10a4 4 0 0 1-8 0", key: "1ltviw" }]]);
/** Masalar → "Paket": a takeaway bill on its own P-n table, straight into the order screen. */
function PsTakeawayStartButton() {
  const navigate = useNavigate();
  const can = useAuthStore((st) => st.hasPermission("order.create"));
  const [busy, setBusy] = reactExports.useState(false);
  const lock = reactExports.useRef(false);
  if (!can) return null;
  const go = async () => {
    if (lock.current) return; lock.current = true; setBusy(true);
    try { const res = await window.pos.delivery.takeaway({}); if (!res.success) { toast(res.error.message, "danger"); return; } navigate("/orders/" + res.data.tableId); }
    catch (error) { toast(error?.message || psText("Sifariş açılmadı"), "danger"); } finally { lock.current = false; setBusy(false); }
  };
  return psH("button", { type: "button", className: "ps-ops-button ps-ops-button--gold ps-takeaway-new", disabled: busy, onClick: () => void go(),
    title: psAdminText("Masasız paket sifarişi", "Masasız paket sipariş", "Takeaway order, no table") },
    psH(PsBagIcon, { size: 18, "aria-hidden": true }), psAdminText("Paket", "Paket", "Takeaway"));
}
/** Printer → dishes printed here, grouped by category; a ticked category also takes dishes added to it later. */
function PsPrinterDishPicker({ draft, setDraft, busy, dishOptions, dishCats, dishQuery }) {
  const L = psAdminText, q = String(dishQuery || "").trim().toLocaleLowerCase("az");
  const cats = new Set(draft.categoryIds || []), items = new Set(draft.itemIds || []);
  const byId = new Map(dishCats.map((c) => [c.id, c])), name = (x) => x.nameAz || x.name || x.id;
  const groups = [...dishCats.map((cat) => ({ cat, items: [] })), { cat: null, items: [] }], at = new Map(dishCats.map((c, i) => [c.id, i]));
  for (const p of dishOptions) groups[at.get(p.categoryId) ?? groups.length - 1].items.push(p);
  const toggleCat = (c, on) => setDraft((d) => ({ ...d, categoriesTouched: true, categoryIds: on ? [...new Set([...(d.categoryIds || []), c.id])] : (d.categoryIds || []).filter((id) => id !== c.id) }));
  const toggleItem = (p, on) => setDraft((d) => ({ ...d, dishesTouched: true, itemIds: on ? [...(d.itemIds || []), p.id] : (d.itemIds || []).filter((id) => id !== p.id) }));
  const shownGroups = groups.map((g) => {
    if (!g.items.length && !(g.cat && dishCats.some((x) => x.parentId === g.cat.id))) return null;
    const catHit = !q || (g.cat && name(g.cat).toLocaleLowerCase("az").includes(q));
    const shown = catHit ? g.items : g.items.filter((p) => name(p).toLocaleLowerCase("az").includes(q));
    if (!catHit && !shown.length) return null;
    const own = g.cat && cats.has(g.cat.id), viaParent = !!(g.cat && !own && g.cat.parentId && cats.has(g.cat.parentId)), whole = own || viaParent;
    const parent = g.cat && g.cat.parentId && byId.get(g.cat.parentId);
    return psH("div", { key: g.cat?.id || "none", className: "ps-printer-cat" + (whole ? " is-whole" : "") },
      g.cat ? psH("label", { className: "ps-printer-cat-head" },
        psH("input", { type: "checkbox", disabled: busy || viaParent, checked: whole, onChange: (e) => toggleCat(g.cat, e.target.checked) }),
        psH("span", null, (parent ? name(parent) + " › " : "") + name(g.cat)),
        psH("small", null, whole ? L("Bütün kateqoriya", "Tüm kategori", "Whole category") : g.items.filter((p) => items.has(p.id)).length + " / " + g.items.length))
        : psH("p", { className: "ps-printer-cat-head" }, psH("span", null, L("Kateqoriyasız", "Kategorisiz", "No category"))),
      shown.length ? psH("div", { className: "ps-printer-dishes" }, ...shown.map((p) => psH("label", { key: p.id, className: whole ? "is-covered" : "" },
        psH("input", { type: "checkbox", disabled: busy || whole, checked: whole || items.has(p.id), onChange: (e) => toggleItem(p, e.target.checked) }), name(p)))) : null);
  }).filter(Boolean);
  return psH("div", { className: "ps-printer-cats" },
    psH("p", { className: "ps-printer-cats-hint" }, L("Kateqoriyanı işarələyin: içindəki bütün yeməklər, sonradan əlavə olunanlar da, bu printerdən çıxır. Ayrı yemək seçmək üçün kateqoriyanı açıq saxlayın.",
      "Kategoriyi işaretleyin: içindeki tüm ürünler, sonradan eklenenler de, bu yazıcıdan çıkar.", "Tick a category: all its dishes, including ones added later, print here.")),
    ...(shownGroups.length ? shownGroups : [psH("p", { key: "empty", className: "text-sm text-muted" }, L("Yemək tapılmadı", "Ürün bulunamadı", "No dishes found"))]));
}
${END}
`;
r = once(r, 'function PaymentPage(){', COMPONENTS + 'function PaymentPage(){', 'components');
const step = (has, find, repl, label) => { if (!r.includes(has)) r = once(r, find, repl, label); };
step('jsxRuntimeExports.jsx(PsTakeawayStartButton', 'areaFilter===PS_DELIVERY_AREA ? jsxRuntimeExports.jsx(PsDeliveryStartButton,{compact:true}) : null] })',
  'areaFilter===PS_DELIVERY_AREA ? jsxRuntimeExports.jsx(PsDeliveryStartButton,{compact:true}) : null, jsxRuntimeExports.jsx(PsTakeawayStartButton,{},"ps-takeaway")] })', 'floor header');
step('setDishCats', 'const [dishOptions,setDishOptions]=reactExports.useState([]),', 'const [dishCats,setDishCats]=reactExports.useState([]);const [dishOptions,setDishOptions]=reactExports.useState([]),', 'category state');
step('window.pos.products.categories().then(r=>{if(live&&r.success)setDishCats(',
  'if(live){setDishOptions(r.data.products||[]);setDishError("")}}).catch(e=>{if(live)setDishError(e.message)});return()=>{live=false}',
  'if(live){setDishOptions(r.data.products||[]);setDishError("")}}).catch(e=>{if(live)setDishError(e.message)});void window.pos.products.categories().then(r=>{if(live&&r.success)setDishCats(r.data.categories||[])}).catch(()=>{});return()=>{live=false}', 'category load');
const LIST = 'h("div",{className:"ps-printer-dishes"},...dishOptions.filter(p=>String(p.nameAz||p.name||"").toLocaleLowerCase().includes(dishQuery.toLocaleLowerCase())).map(p=>h("label",{key:p.id},h("input",{type:"checkbox",disabled:busy,checked:(draft.itemIds||[]).includes(p.id),onChange:e=>setDraft(d=>({...d,dishesTouched:true,itemIds:e.target.checked?[...(d.itemIds||[]),p.id]:(d.itemIds||[]).filter(id=>id!==p.id)}))}),p.nameAz||p.name||p.id)))';
step('h(PsPrinterDishPicker,', LIST, 'h(PsPrinterDishPicker,{draft,setDraft,busy,dishOptions,dishCats,dishQuery})', 'dish picker');
step('draft.categoriesTouched?(draft.categoryIds||[])', 'categoryIds:draft.kitchenEnabled?(existing?.categoryIds||draft.categoryIds||[]):[]',
  'categoryIds:draft.kitchenEnabled?(draft.categoriesTouched?(draft.categoryIds||[]):(existing?.categoryIds||draft.categoryIds||[])):[]', 'save categories');
// A category prints on one printer: choosing it here takes it from the others.
step('filter(id=>!(draft.categoryIds||[]).includes(id))', 'return {...s,roles:nextRoles,main:nextRoles.includes("kitchen")};});',
  'return {...s,roles:nextRoles,main:nextRoles.includes("kitchen"),categoryIds:draft.categoriesTouched?(s.categoryIds||[]).filter(id=>!(draft.categoryIds||[]).includes(id)):s.categoryIds};});', 'category owner');
fs.writeFileSync(bundleFile, r);

const cssFile = path.join(root, 'possistem-system.css'); let css = fs.readFileSync(cssFile, 'utf8');
for (let at; (at = css.indexOf(MARK)) >= 0;) { const end = css.indexOf(END, at); if (end < 0) throw Error('takeaway-printcats css end marker missing'); css = css.slice(0, at) + css.slice(end + END.length); }
css += `\n${MARK}
.ps-takeaway-new{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 18px;margin-left:auto;font-weight:700}
.ps-printer-cats{display:grid;gap:10px;max-height:420px;overflow-y:auto;padding:2px}
.ps-printer-cats-hint{font-size:13px;color:var(--color-muted,#64748b);margin:0}
.ps-printer-cat{border:1px solid #cbd8e7;border-radius:8px;background:var(--color-surface,#fff)}
.ps-printer-cat.is-whole{border-color:#253c77;box-shadow:inset 3px 0 0 #253c77}
.ps-printer-cat-head{display:flex;align-items:center;gap:10px;min-height:48px;padding:8px 12px;margin:0;font-weight:700;color:var(--color-cream,#0f172a);cursor:pointer}
.ps-printer-cat-head input{width:20px!important;height:20px!important;min-height:20px!important}
.ps-printer-cat-head span{flex:1}
.ps-printer-cat-head small{font-weight:600;font-size:12px;color:var(--color-muted,#64748b)}
.ps-printer-cat.is-whole .ps-printer-cat-head small{color:#253c77}
.ps-printer-cat .ps-printer-dishes{max-height:none;overflow:visible;padding:0 8px 8px}
.ps-printer-dishes label.is-covered{opacity:.6}
${END}
`;
fs.writeFileSync(cssFile, css);
console.log('takeaway-printcats: Paket on the floor, printer dishes by category');
