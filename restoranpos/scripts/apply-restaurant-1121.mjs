#!/usr/bin/env node
/**
 * Owner requests of 2026-11-21:
 * 1. Language: Русский is added next to Azərbaycan / Türkçe / English (Settings → Dil və ekran). The whole app
 *    remounts on a change, so every screen switches at once without a restart. Untranslated admin texts fall back
 *    to a Russian map (scripts/i18n/admin-ru-1121.json), then to English.
 * 2. Cart: lines of the same dish (same options and price) show as one line with the whole quantity, sent or not.
 *    + adds one more (a new kitchen round when the rest was sent), − takes one back (a not-yet-sent unit is removed,
 *    a sent one is voided with a reason). The cart scrolls instead of paging, so adding a dish never hides the others.
 * 3. Payment: "✎ Dəyiş" next to the total sets the final amount (34 → 40 or 34 → 30). Up uses the table minimum
 *    (orders.setDeposit), down uses the target discount (orders.applyDiscount, manager PIN when needed).
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* POS_1121 */';
const file=path.join(root,'index-DAmHwBc4.js');
let s=fs.readFileSync(file,'utf8');
if(s.includes(MARK)){console.log('1121: already applied');process.exit(0);}
const once=(src,a,b,where)=>{if(src.split(a).length!==2)throw Error('1121: anchor changed ('+where+'): '+a.slice(0,90));return src.replace(a,()=>b);};

// ---------------------------------------------------------------- 1. languages
const ruDict=fs.readFileSync(path.join(root,'scripts/i18n/ru-1121.js'),'utf8').replace('const ru = {','const psRuDict = {');
const ruAdmin=fs.readFileSync(path.join(root,'scripts/i18n/admin-ru-1121.json'),'utf8');
s=once(s,'const DICTS = { az, tr, en };',MARK+'\n'+ruDict+'\nvar PS_RU_ADMIN = '+ruAdmin+';\nfunction psMergeDict(base, over) {\n  const out = { ...base };\n  for (const k of Object.keys(over || {})) {\n    const b = base ? base[k] : void 0, o = over[k];\n    out[k] = b && typeof b === "object" && o && typeof o === "object" ? psMergeDict(b, o) : o;\n  }\n  return out;\n}\nconst DICTS = { az, tr, en, ru: psMergeDict(en, psRuDict) };','dicts');
s=once(s,'if (stored === "az" || stored === "tr" || stored === "en") return stored;','if (stored === "az" || stored === "tr" || stored === "en" || stored === "ru") return stored;','initial lang');
s=once(s,'if (lang === "az" || lang === "tr" || lang === "en") {','if (lang === "az" || lang === "tr" || lang === "en" || lang === "ru") {','html lang');
s=once(s,'  { id: "en", label: "English" }\n];','  { id: "en", label: "English" },\n  { id: "ru", label: "Русский" }\n];','LANGS');
s=once(s,'function psAdminText(az, tr, en) {\n  const lang = useI18n.getState().lang;\n  return lang === "en" ? en : lang === "tr" ? tr : az;\n}',
 'function psAdminText(az, tr, en, ru) {\n  const lang = useI18n.getState().lang;\n  return lang === "ru" ? ru ?? PS_RU_ADMIN[az] ?? en : lang === "en" ? en : lang === "tr" ? tr : az;\n}\nfunction psLang4(az, tr, en, ru) {\n  const lang = useI18n.getState().lang;\n  return lang === "ru" ? ru ?? en : lang === "en" ? en : lang === "tr" ? tr : az;\n}','psAdminText');
// Remount the whole app when the language changes: components that read the language once (psAdminText at render)
// would otherwise keep the old one until something else re-rendered them.
s=once(s,'jsxRuntimeExports.jsx(HashRouter, { children: /* @__PURE__ */ jsxRuntimeExports.jsx(App, {}) })','jsxRuntimeExports.jsx(HashRouter, { children: /* @__PURE__ */ jsxRuntimeExports.jsx(PsLangRoot, {}) })','root');
s=once(s,'{ id: "screen", label: "Ekran və dil", hint: "Görünüş və touch", icon: SlidersHorizontal, tone: "purple" },',
 '{ id: "screen", label: psAdminText("Dil və ekran", "Dil ve ekran", "Language & display", "Язык и экран"), hint: psAdminText("Proqramın dili, görünüş və touch", "Uygulama dili, görünüm ve dokunmatik", "App language, display and touch", "Язык программы, вид и сенсор"), icon: SlidersHorizontal, tone: "purple" },','settings screen');
s=once(s,'{ id: "restaurant", label: "Restoran", hint: "Hesab və məlumat", icon: Store, tone: "blue" },',
 '{ id: "restaurant", label: psAdminText("Restoran", "Restoran", "Restaurant", "Ресторан"), hint: psAdminText("Hesab və məlumat", "Hesap ve bilgiler", "Account and details", "Аккаунт и данные"), icon: Store, tone: "blue" },','settings restaurant');
s=once(s,'{ id: "printer", label: "Printer", hint: "Cihazları qoşun", icon: ReceiptText, tone: "green" },',
 '{ id: "printer", label: psAdminText("Printer", "Yazıcı", "Printer", "Принтер"), hint: psAdminText("Cihazları qoşun", "Cihazları bağlayın", "Connect devices", "Подключите устройства"), icon: ReceiptText, tone: "green" },','settings printer');

// ---------------------------------------------------------------- 2. order cart
const o0=s.indexOf('function PsOriginalOrderPage');const o1=s.indexOf('\nfunction ',o0+10);
if(o0<0||o1<0)throw Error('1121: order page not found');
let f=s.slice(o0,o1);
f=once(f,'  const cartItems = reactExports.useMemo(\n    () => (order?.items ?? []).filter((item) => item.status !== "voided"),\n    [order?.items]\n  );',
`  const cartItems = reactExports.useMemo(
    () => (order?.items ?? []).filter((item) => item.status !== "voided"),
    [order?.items]
  );
  ${MARK} const psCartGroups = reactExports.useMemo(() => psGroupCartLines(cartItems), [cartItems]);
  const psGroupBusy = (g) => g._lines.some((l) => l.id === busyItemId) || busyItemId === g.id;
  const psGroupPlus = async (g) => {
    if (!order) return;
    if (g._draft) return updateQty(g._draft, g._draft.quantity + 1);
    setBusyItemId(g.id);
    const res = await window.pos.orders.addItem(
      { orderId: order.id, productId: g.productId, quantity: 1, note: g._last?.note || "", modifiers: (g.modifiers || []).filter((m) => m.modifierId).map((m) => ({ modifierId: m.modifierId })) },
      { idempotencyKey: crypto.randomUUID() }
    );
    setBusyItemId(null);
    if (!res.success) { toast(res.error.message, "danger"); return; }
    psAddedProduct.current = g.productId;
    await loadOrder(order.id);
  };
  const psVoidUnits = async (g, preset) => {
    if (!order) return;
    const sentLines = g._lines.filter((l) => l.status !== "draft" && l.status !== "held");
    const total = sentLines.reduce((sum, l) => sum + (Number(l.quantity) || 1), 0);
    if (!total) return;
    let n = preset || 0;
    if (!n) {
      if (total > 1) {
        const a = await prompt(psLang4("Neçə ədəd ləğv olunsun? 1–", "Kaç adet iptal edilsin? 1–", "How many to void? 1–", "Сколько отменить? 1–") + total);
        if (!a) return;
        n = Number.parseInt(a, 10);
        if (!(n >= 1 && n <= total)) { toast(psLang4("1 ilə ", "1 ile ", "Between 1 and ", "От 1 до ") + total + psLang4(" arasında say yazın", " arasında bir sayı yazın", "", ""), "warning"); return; }
      } else n = 1;
    }
    const reason = await prompt(t.order.void + " · " + g.name + " ×" + n + " — " + psLang4("səbəb", "neden", "reason", "причина"));
    if (!reason) return;
    setBusyItemId(g.id);
    for (const line of [...sentLines].reverse()) {
      if (n <= 0) break;
      const q = Number(line.quantity) || 1, take = Math.min(q, n);
      const res = await window.pos.orders.voidItem(order.id, line.id, reason, void 0, take === q ? 0 : take);
      if (!res.success) { toast(res.error.message, "danger"); break; }
      n -= take;
    }
    setBusyItemId(null);
    await loadOrder(order.id);
  };
  const psGroupMinus = async (g) => {
    if (!order) return;
    if (g._draft) return g._draft.quantity > 1 ? updateQty(g._draft, g._draft.quantity - 1) : removeItem(g._draft);
    return psVoidUnits(g, 1);
  };
  const psGroupPrice = async (g) => {
    if (!order) return;
    if (g._lines.length === 1) return psSetPrice(g._lines[0]);
    const raw = await prompt(psLang4("Yeni qiymət (₼) · ", "Yeni fiyat (₼) · ", "New price (₼) · ", "Новая цена (₼) · ") + g.name + " · " + formatMoney(g.unitPriceMinor || 0));
    if (!raw) return;
    const minor = Math.round(Number(String(raw).replace(",", ".")) * 100);
    if (!Number.isFinite(minor) || minor < 0) { toast(psLang4("Qiyməti düzgün yazın", "Fiyatı doğru yazın", "Enter a valid price", "Введите правильную цену"), "warning"); return; }
    const reason = await prompt(psLang4("Qiymət dəyişikliyinin səbəbi", "Fiyat değişikliğinin nedeni", "Reason for the price change", "Причина изменения цены"));
    if (!reason) return;
    setBusyItemId(g.id);
    for (const line of g._lines) {
      const res = await window.pos.orders.setItemPrice(order.id, line.id, minor, reason);
      if (!res.success) { toast(res.error.message, "danger"); break; }
    }
    setBusyItemId(null);
    await loadOrder(order.id);
  };`,'cart groups');
f=once(f,'const cartPageSize = 4;','const cartPageSize = 1e4;','cart page size');
f=once(f,`    let at = -1;
    cartItems.forEach((item, i) => { if (item.productId === psAddedProduct.current) at = i; });
    psAddedProduct.current = null;
    if (at < 0) return;
    setCartPage(Math.floor(at / cartPageSize));
    setPsAddedLine(cartItems[at].id);`,
`    const psPid = psAddedProduct.current;
    psAddedProduct.current = null;
    const psHit = psGroupCartLines(cartItems).filter((g) => g.productId === psPid).pop();
    if (!psHit) return;
    setPsAddedLine(psHit._lines[psHit._lines.length - 1].id);
    requestAnimationFrame(() => document.querySelector('[data-ps-line="' + psHit.id + '"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" }));`,'added effect');
const c0=f.indexOf('/* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "min-h-0 flex-1 overflow-hidden p-3", children: cartItems.length === 0');
const pc='/* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "px-3", children: /* @__PURE__ */ jsxRuntimeExports.jsx(PageControls, { page: cartPage, pages: cartPages, onChange: setCartPage }) }),';
const c1=f.indexOf(pc);
if(c0<0||c1<0||c1<c0||f.indexOf(pc,c1+1)>=0)throw Error('1121: cart list anchors changed');
const row=`jsxRuntimeExports.jsx("div", { className: "min-h-0 flex-1 overflow-y-auto p-3 ps-cart-scroll", children: cartItems.length === 0 ? jsxRuntimeExports.jsx("p", { className: "py-8 text-center text-sm text-muted", children: t.order.empty }) : jsxRuntimeExports.jsx("ul", { className: "space-y-2", children: psCartGroups.map((g) => {
          const busy = psGroupBusy(g);
          const status = g._sentQty && g._draftQty ? g._sentQty + " " + psLang4("göndərilib", "gönderildi", "sent", "отправлено") + " · " + g._draftQty + " " + psLang4("yeni", "yeni", "new", "новых") : g._draftQty ? psLang4("yeni — mətbəxə göndərilməyib", "yeni — mutfağa gönderilmedi", "new — not sent yet", "новое — ещё не отправлено") : psStatusText(g._last.status);
          return psH("li", { key: g.id, "data-ps-line": g.id, className: "border-b border-gold/12 px-1 py-3" + (g._lines.some((l) => l.id === psAddedLine) ? " ps-sale-line-added" : "") },
            psH("div", { className: "flex items-start justify-between gap-2" },
              psH("div", { className: "min-w-0" },
                psH("p", { className: "truncate text-sm text-cream" }, g.name),
                g.modifiers && g.modifiers.length > 0 ? psH("p", { className: "mt-0.5 text-[11px] text-faint" }, g.modifiers.map((m) => m.name).join(", ")) : null,
                psH("p", { className: "mt-1 text-xs text-muted" }, status),
                g._notes.length ? psH("p", { className: "mt-1 whitespace-normal break-words text-xs font-semibold text-gold" }, t.order.note + ": " + g._notes.join(" · ")) : null),
              psH("div", { className: "text-right" },
                jsxRuntimeExports.jsx(MoneyText, { minor: g.lineTotalMinor, className: "text-sm text-gold" }),
                window.__psDishCost && g.productId && window.__psDishCost[g.productId] != null ? psH("p", { className: "mt-0.5 text-[10px] text-muted" }, "Maya " + formatMoney((window.__psDishCost[g.productId] || 0) * Math.max(1, g.quantity || 1))) : null)),
            psH("div", { className: "mt-2 flex flex-wrap items-center gap-2" },
              psH("button", { type: "button", disabled: busy, onClick: () => void psGroupMinus(g), "aria-label": psLang4("Bir ədəd azalt", "Bir adet azalt", "One less", "На одну меньше"), className: "touch-target rounded-lg border border-hairline px-3 text-sm disabled:opacity-40" }, "−"),
              psH("span", { className: "ps-cart-qty text-center tabular-nums text-sm text-cream" }, String(g.quantity)),
              psH("button", { type: "button", disabled: busy || adding, onClick: () => void psGroupPlus(g), "aria-label": psLang4("Bir ədəd artır", "Bir adet artır", "One more", "Ещё одну"), className: "touch-target rounded-lg border border-hairline px-3 text-sm disabled:opacity-40" }, "+"),
              g._draft ? psH("button", { type: "button", disabled: busy, onClick: () => setPsNote({ id: g._draft.id, text: g._draft.note || "" }), className: "touch-target rounded-lg border border-gold/35 px-2 text-xs text-gold" }, (g._draft.note ? "✎ " : "+ ") + t.order.note) : null,
              useAuthStore.getState().hasPermission("order.discount") ? psH("button", { type: "button", disabled: busy, onClick: () => void psGroupPrice(g), title: psLang4("Bu hesabda qiyməti dəyiş", "Bu hesapta fiyatı değiştir", "Change the price on this bill", "Изменить цену в этом счёте"), className: "touch-target rounded-lg px-2 text-xs text-gold" }, "₼ " + psLang4("Qiymət", "Fiyat", "Price", "Цена")) : null,
              g._draft ? psH("button", { type: "button", disabled: busy, onClick: () => void removeItem(g._draft), className: "touch-target " + (g._sentQty ? "" : "ml-auto ") + "rounded-lg px-2 text-xs text-muted hover:text-danger" }, g._sentQty ? psLang4("Yenini sil", "Yeniyi sil", "Remove new", "Убрать новые") : t.order.remove) : null,
              g._sentQty ? psH("button", { type: "button", disabled: busy, onClick: () => void psVoidUnits(g, 0), className: "touch-target ml-auto rounded-lg px-2 text-xs text-danger" }, t.order.void) : null),
            psNote && g._draft && psNote.id === g._draft.id ? jsxRuntimeExports.jsx("input", { autoFocus: true, maxLength: 200, value: psNote.text, "aria-label": t.order.note, placeholder: psAdminText("məs. göyərtisiz, mayonezi bol", "örn. yeşilliksiz, bol mayonez", "e.g. no herbs, extra mayo"), onChange: (e) => setPsNote({ id: g._draft.id, text: e.target.value }), onBlur: savePsNote, onKeyDown: (e) => { if (e.key === "Enter") e.currentTarget.blur(); }, className: "mt-2 w-full rounded-lg border border-gold/35 bg-transparent px-3 py-2 text-sm text-cream" }) : null);
        }) }) }),
        `;
f=f.slice(0,c0)+row+f.slice(c1+pc.length);
f=once(f,'children: "Aktiv sifariş"','children: psLang4("Aktiv sifariş", "Aktif sipariş", "Active order", "Активный заказ")','kicker');
f=once(f,'/* POS_I18N_STATUS_v1 */({ draft: "qaralama", held: "gözləmədə", open: "açıq", sent: "mətbəxə göndərilib", preparing: "hazırlanır", ready: "hazırdır", served: "verilib", paid: "ödənilib", closed: "bağlanıb", voided: "ləğv edilib" })[order.status] ?? order.status','/* POS_I18N_STATUS_v1 */ psStatusText(order.status)','header status');
s=s.slice(0,o0)+f+s.slice(o1);

// ---------------------------------------------------------------- 3. payment: change the final total
const p0=s.indexOf('function PaymentPage()');const p1=s.indexOf('\nfunction ',p0+10);
let p=s.slice(p0,p1);
p=once(p,'  const syncedRemainingRef = reactExports.useRef(null);',`  const syncedRemainingRef = reactExports.useRef(null);
  ${MARK} const [psPrompt, psPromptDialog] = usePrompt();
  const psDiscountTo = async (target) => {
    let pin;
    for (let i = 0; i < 2; i++) {
      const res = await window.pos.orders.applyDiscount(order.id, { type: "target", targetTotalMinor: target, reason: psLang4("Kassir yekunu dəyişdi", "Kasiyer toplamı değiştirdi", "Cashier changed the total", "Кассир изменил итог") }, pin);
      if (res.success) return true;
      if (res.error?.code === "E_MANAGER_APPROVAL_REQUIRED" && !pin) {
        pin = await psPrompt(t.payment.managerPin);
        if (!pin) return false;
        continue;
      }
      toast(res.error?.message || t.common.error, "danger");
      return false;
    }
    return false;
  };
  const psEditTotal = async () => {
    if (!order || busy) return;
    const cur = order.totalMinor || 0;
    const raw = await psPrompt(psLang4("Yeni yekun (₼) · indi ", "Yeni toplam (₼) · şimdi ", "New total (₼) · now ", "Новый итог (₼) · сейчас ") + formatMoney(cur));
    if (!raw) return;
    const target = Math.round(Number(String(raw).replace(",", ".")) * 100);
    if (!Number.isFinite(target) || target < 0) { toast(psLang4("Məbləği düzgün yazın", "Tutarı doğru yazın", "Enter a valid amount", "Введите правильную сумму"), "warning"); return; }
    if (target === cur) return;
    if (target < (order.paidMinor || 0)) { toast(t.payment.targetBelowPaid, "warning"); return; }
    setBusy(true);
    try {
      // Up: the bill is raised to a minimum (34 eaten, 40 asked → 40). Down: a minimum top-up shrinks first,
      // then a target discount brings the dishes themselves to the new total.
      const base = cur - (order.minimumTableMinor || 0);
      let ok = true;
      if (target > cur || ((order.depositMinor || 0) > 0 && target >= base)) {
        const res = await window.pos.orders.setDeposit(order.id, target);
        if (!res.success) { toast(res.error.message, "danger"); ok = false; }
      } else {
        if ((order.depositMinor || 0) > 0) {
          const res = await window.pos.orders.setDeposit(order.id, 0);
          if (!res.success) { toast(res.error.message, "danger"); ok = false; }
        }
        if (ok) ok = await psDiscountTo(target);
      }
      if (ok) toast(psLang4("Yekun dəyişdi: ", "Toplam değişti: ", "Total changed: ", "Итог изменён: ") + formatMoney(target), "success");
      await refresh();
    } finally {
      setBusy(false);
    }
  };`,'payment state');
p=once(p,'jsxRuntimeExports.jsx("dt", { className: "text-muted", children: t.order.total }),\n            /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: /* @__PURE__ */ jsxRuntimeExports.jsx(MoneyText, { minor: order.totalMinor, className: "text-cream" }) }',
 'jsxRuntimeExports.jsx("dt", { className: "text-muted", children: t.order.total }),\n            /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: psH("span", { className: "inline-flex items-center gap-2" }, jsxRuntimeExports.jsx(MoneyText, { minor: order.totalMinor, className: "text-cream" }), order.status !== "closed" ? psH("button", { type: "button", disabled: busy, onClick: () => void psEditTotal(), title: psLang4("Yekun məbləği dəyiş", "Toplam tutarı değiştir", "Change the final total", "Изменить итоговую сумму"), className: "touch-target rounded-lg border border-gold/35 px-2 py-0.5 text-xs text-gold" }, "✎ " + psLang4("Dəyiş", "Değiştir", "Change", "Изменить")) : null, psPromptDialog) }','payment total');
s=s.slice(0,p0)+p+s.slice(p1);

// ---------------------------------------------------------------- shared helpers
s+=`
${MARK}
function PsLangRoot() {
  const lang = useI18n((state) => state.lang);
  return jsxRuntimeExports.jsx(App, {}, lang);
}
function psStatusText(status) {
  return {
    draft: psLang4("qaralama", "taslak", "draft", "черновик"),
    held: psLang4("gözləmədə", "beklemede", "on hold", "отложено"),
    open: psLang4("açıq", "açık", "open", "открыт"),
    sent: psLang4("mətbəxə göndərilib", "mutfağa gönderildi", "sent to kitchen", "отправлено на кухню"),
    preparing: psLang4("hazırlanır", "hazırlanıyor", "preparing", "готовится"),
    ready: psLang4("hazırdır", "hazır", "ready", "готово"),
    served: psLang4("verilib", "servis edildi", "served", "подано"),
    paid: psLang4("ödənilib", "ödendi", "paid", "оплачено"),
    closed: psLang4("bağlanıb", "kapandı", "closed", "закрыт"),
    voided: psLang4("ləğv edilib", "iptal edildi", "voided", "отменено")
  }[status] ?? status;
}
// One cart line per dish: same product, options and unit price. Kitchen rounds stay separate underneath, so a
// unit added after "send" still goes to the kitchen as its own ticket.
function psGroupCartLines(items) {
  const byKey = new Map(), out = [];
  for (const line of items) {
    const mods = (line.modifiers || []).map((m) => m.modifierId || m.name).sort().join("|");
    const key = [line.productId || line.name, mods, line.unitPriceMinor ?? "", line.complimentary ? 1 : 0].join("~");
    let g = byKey.get(key);
    if (!g) {
      g = { ...line, quantity: 0, lineTotalMinor: 0, _lines: [], _draft: null, _draftQty: 0, _sentQty: 0, _notes: [], _last: line };
      byKey.set(key, g);
      out.push(g);
    }
    const q = Number(line.quantity) || 1;
    g._lines.push(line);
    g._last = line;
    g.quantity += q;
    g.lineTotalMinor += Number(line.lineTotalMinor) || 0;
    if (line.status === "draft" || line.status === "held") {
      g._draftQty += q;
      if (!g._draft && line.status === "draft") g._draft = line;
    } else g._sentQty += q;
    if (line.note && !g._notes.includes(line.note)) g._notes.push(line.note);
  }
  return out;
}
`;
fs.writeFileSync(file,s);
const css=path.join(root,'possistem-system.css');
if(!fs.readFileSync(css,'utf8').includes(MARK))fs.appendFileSync(css,'\n'+MARK+'\n.ps-cart-scroll{overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}.ps-cart-qty{display:inline-block;min-width:1.5rem}\n');
console.log('1121: languages (+ru), merged cart lines, editable total');
