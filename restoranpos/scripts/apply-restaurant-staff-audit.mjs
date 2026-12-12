#!/usr/bin/env node
import fs from 'node:fs';

const file = new URL('../index-DAmHwBc4.js', import.meta.url);
const marker = '/* POS_STAFF_AUDIT_1067 */';
let bundle = fs.readFileSync(file, 'utf8');
if (bundle.includes(marker)) process.exit(0);

const start = bundle.indexOf('function AuditPage() {');
const next = bundle.indexOf('\nfunction ', start + 25);
if (start < 0 || next < 0) throw new Error('Audit page is missing');
let page = bundle.slice(start, next);
const replace = (anchor, value) => {
  if (page.split(anchor).length !== 2) throw new Error('Audit page anchor missing: ' + anchor.slice(0, 75));
  page = page.replace(anchor, () => value);
};

const helpers = String.raw`
${marker}
function psStaffAuditAction(action, data) {
  const names = {
    'order.create': ['Sifariş açıldı', 'Sipariş açıldı', 'Order opened'],
    'order.addItem': ['Məhsul sifariş edildi', 'Ürün sipariş edildi', 'Item ordered'],
    'order.updateItemQuantity': ['Miqdar dəyişdi', 'Miktar değişti', 'Quantity changed'],
    'order.removeItem': ['Sifarişdən məhsul silindi', 'Siparişten ürün silindi', 'Item removed'],
    'order.void_item': ['Məhsul ləğv edildi', 'Ürün iptal edildi', 'Item voided'],
    'order.set_item_price': ['Qiymət dəyişdi', 'Fiyat değişti', 'Price changed'],
    'order.discount': ['Endirim dəyişdi', 'İndirim değişti', 'Discount changed'],
    'order.submit': ['Mətbəxə göndərildi', 'Mutfağa gönderildi', 'Sent to kitchen'],
    'order.close': ['Hesab bağlandı', 'Hesap kapandı', 'Order closed'],
    'order.void': ['Sifariş ləğv edildi', 'Sipariş iptal edildi', 'Order voided'],
    'order.deposit': ['Masa avansı dəyişdi', 'Masa avansı değişti', 'Table deposit changed'],
    'order.toAccount': ['Hesaba yazıldı', 'Hesaba yazıldı', 'Charged to account'],
    'table.transfer': ['Masa dəyişdi', 'Masa değişti', 'Table transferred'],
    'table.split': ['Hesab bölündü', 'Hesap bölündü', 'Account split'],
    'table.swap': ['Masalar dəyişdirildi', 'Masalar değiştirildi', 'Tables swapped'],
    'payment.deposit': ['Avans alındı', 'Avans alındı', 'Deposit received'],
    'payment.cash': ['Nağd ödəniş alındı', 'Nakit ödeme alındı', 'Cash received'],
    'payment.card_approved': ['Kart ödənişi təsdiqləndi', 'Kart ödemesi onaylandı', 'Card payment approved'],
    'payment.card_declined': ['Kart ödənişi rədd edildi', 'Kart ödemesi reddedildi', 'Card payment declined'],
    'payment.card_unknown': ['Kart nəticəsi gözlənilir', 'Kart sonucu bekleniyor', 'Card result unknown'],
    'payment.mixed_approved': ['Qarışıq ödəniş alındı', 'Karma ödeme alındı', 'Mixed payment received'],
    'payment.mixed_unsettled': ['Qarışıq ödəniş təsdiqlənmədi', 'Karma ödeme onaylanmadı', 'Mixed payment unsettled'],
    'payment.refund': ['Pul qaytarıldı', 'Para iade edildi', 'Payment refunded'],
    'payment.cancel': ['Ödəniş ləğv edildi', 'Ödeme iptal edildi', 'Payment cancelled'],
    'payment.reconcile': ['Ödəniş yoxlandı', 'Ödeme doğrulandı', 'Payment reconciled'],
    'shift.open': ['Növbə açıldı', 'Vardiya açıldı', 'Shift opened'],
    'shift.close': ['Növbə bağlandı', 'Vardiya kapandı', 'Shift closed'],
    'cash.movement': ['Kassa hərəkəti', 'Kasa hareketi', 'Cash movement'],
    'cash.account.transfer': ['Pul köçürüldü', 'Para transfer edildi', 'Cash transfer'],
    'print.enqueue': ['Çapa göndərildi', 'Yazdırmaya gönderildi', 'Sent to printer'],
    'print.reprint': ['Təkrar çap istəndi', 'Yeniden yazdırma istendi', 'Reprint requested'],
    'print.cancel': ['Çap ləğv edildi', 'Yazdırma iptal edildi', 'Print cancelled'],
    'document.correct': ['Sənədə düzəliş edildi', 'Belge düzeltildi', 'Document corrected'],
    'data.resetOperations': ['Əməliyyat məlumatları sıfırlandı', 'İşlem verileri sıfırlandı', 'Operational data reset'],
    'database.localDelete': ['Yerli məlumat silindi', 'Yerel veri silindi', 'Local data deleted']
  };
  if (action === 'print.enqueue' && data.kind === 'customer_bill') return psAdminText('İlkin hesab çapa göndərildi', 'Ön hesap yazdırmaya gönderildi', 'Preliminary bill sent to printer');
  if (action === 'cash.movement' && ['out', 'cash_out', 'withdraw'].includes(data.kind)) return psAdminText('Kassadan nağd çıxarıldı', 'Kasadan nakit çıkarıldı', 'Cash withdrawn');
  if (action === 'cash.movement' && ['in', 'cash_in', 'deposit'].includes(data.kind)) return psAdminText('Kassaya nağd daxil edildi', 'Kasaya nakit eklendi', 'Cash deposited');
  return names[action] ? psAdminText(...names[action]) : action;
}

function psStaffAuditOperator(entry, data) {
  const legacyApproval = ['order.void', 'order.void_item', 'order.discount', 'order.set_item_price'].includes(entry.action) && data.reason !== 'table_cleared';
  if (Object.hasOwn(data, '_operatorName')) return data._operatorName || psAdminText('Sistem', 'Sistem', 'System');
  if (legacyApproval && entry.actorName) return psAdminText('Əvvəlki qeyd', 'Önceki kayıt', 'Legacy record');
  return entry.actorName || '—';
}

function psStaffAuditRole(role) {
  const roles = {
    waiter: ['Ofisiant', 'Garson', 'Waiter'], cashier: ['Kassir', 'Kasiyer', 'Cashier'],
    administrator: ['Admin', 'Yönetici', 'Administrator'], manager: ['Menecer', 'Müdür', 'Manager'],
    owner: ['Sahibkar', 'İşletme sahibi', 'Owner']
  };
  return roles[role] ? psAdminText(...roles[role]) : role;
}

function psStaffAuditDetails(entry, data) {
  const parts = [];
  const amount = (label, value) => { if (Number.isFinite(value)) parts.push(label + ' ' + formatMoney(value)); };
  if (data.name) parts.push(data.name + (Number.isFinite(data.quantity) ? ' × ' + data.quantity : ''));
  else if (Number.isFinite(data.itemCount)) parts.push(data.itemCount + ' ' + psText('məhsul'));
  if (Number.isFinite(data.from) && Number.isFinite(data.to)) parts.push(data.from + ' → ' + data.to);
  if (Number.isFinite(data.fromMinor) && Number.isFinite(data.toMinor)) parts.push(formatMoney(data.fromMinor) + ' → ' + formatMoney(data.toMinor));
  if (Number.isFinite(data.beforeMinor) && Number.isFinite(data.afterMinor)) parts.push(formatMoney(data.beforeMinor) + ' → ' + formatMoney(data.afterMinor));
  amount(psText('Məbləğ'), data.amountMinor ?? data.lineTotalMinor ?? data.totalMinor ?? data.openingFloatMinor);
  amount(psText('Endirim'), data.discountMinor);
  if (entry.action === 'payment.cash') {
    amount(psAdminText('Verildi', 'Verilen', 'Tendered'), data.tenderedMinor ?? entry.tenderedMinor);
    amount(psAdminText('Qalıq', 'Para üstü', 'Change'), data.changeMinor ?? entry.changeMinor);
  }
  if (entry.action === 'shift.close') {
    amount(psAdminText('Gözlənilən', 'Beklenen', 'Expected'), data.expectedCashMinor);
    amount(psAdminText('Sayılan', 'Sayılan', 'Counted'), data.closingCashMinor);
    amount(psAdminText('Kassa fərqi', 'Kasa farkı', 'Cash variance'), data.varianceMinor);
  }
  if (data.reason) parts.push(data.reason === 'table_cleared' ? psAdminText('Masa təmizləndi', 'Masa temizlendi', 'Table cleared') : data.reason);
  const legacyApproval = ['order.void', 'order.void_item', 'order.discount', 'order.set_item_price'].includes(entry.action) && data.reason !== 'table_cleared';
  const approver = data._approverName || (!Object.hasOwn(data, '_operatorName') && legacyApproval ? entry.actorName : '');
  if (approver) parts.push(psAdminText('Təsdiqləyən', 'Onaylayan', 'Approved by') + ' ' + approver);
  if (data._afterBill) parts.push(psAdminText('İlkin hesab çapından sonra', 'Ön hesap yazdırıldıktan sonra', 'After preliminary bill printing'));
  return parts.join(' · ');
}

`;
replace('  const [entries, setEntries]', `  const [auditScope, setAuditScope] = reactExports.useState("staff");
  const [riskOnly, setRiskOnly] = reactExports.useState(false);
  const [orderSearch, setOrderSearch] = reactExports.useState("");
  const auditRequest = reactExports.useRef(0);
  const [entries, setEntries]`);
replace('    setLoading(true);\n    const res = await window.pos.audit.list({', `    const request = ++auditRequest.current;
    setLoading(true);
    const res = await window.pos.audit.list({
      scope: auditScope,
      riskOnly: auditScope === "staff" && riskOnly,
      orderSearch: auditScope === "staff" ? orderSearch.trim() : void 0,`);
replace('      to: dayToMs(to, true)\n    });\n    if (!res.success)', `      to: dayToMs(to, true)
    }).catch((error) => ({ success: false, error }));
    if (request !== auditRequest.current) return;
    if (!res.success)`);
replace('}, [page, action, terminalId, actor, from, to]);', '}, [page, action, terminalId, actor, from, to, auditScope, riskOnly, orderSearch]);');
replace('    void refresh();\n  }, [refresh]);', '    void refresh();\n    return () => { ++auditRequest.current; };\n  }, [refresh]);');
replace('toast(res.error.message, "danger");\n      setLoading(false);', `toast(res.error?.message || psAdminText("Jurnal yüklənmədi", "Günlük yüklenemedi", "Audit could not load"), "danger");
      setEntries([]);
      setTotal(0);
      setLoading(false);`);
replace('children: t.audit.title', 'children: auditScope === "staff" ? psAdminText("İşçi əməliyyatları", "Personel işlemleri", "Staff activity") : t.audit.title');
replace('    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "border-b border-hairline px-6 py-4", children: [', `    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "border-b border-hairline px-6 py-4", children: [
      psH("div", { className: "mb-3 flex flex-wrap items-center gap-2" },
        psH("button", { className: "ps-period-chip", type: "button", "aria-pressed": auditScope === "staff", onClick: () => { setAction(""); onFilter(setAuditScope)("staff"); } }, psAdminText("İşçi əməliyyatları", "Personel işlemleri", "Staff activity")),
        psH("button", { className: "ps-period-chip", type: "button", "aria-pressed": auditScope === "system", onClick: () => { setAction(""); onFilter(setAuditScope)("system"); } }, psAdminText("Sistem jurnalı", "Sistem günlüğü", "System audit")),
        auditScope === "staff" ? psH("label", { className: "flex items-center gap-2" },
          psH("input", { type: "checkbox", checked: riskOnly, onChange: (e) => { setAction(""); onFilter(setRiskOnly)(e.target.checked); } }), psAdminText("Nəzarət tələb edənlər", "Kontrol gerektirenler", "Needs review")) : null,
        auditScope === "staff" ? psSearchBox(orderSearch, onFilter(setOrderSearch), psAdminText("Sifariş nömrəsi və ya masa", "Sipariş numarası veya masa", "Order number or table")) : null,
        psH("button", { className: "ps-period-chip", type: "button", disabled: loading, onClick: () => void refresh() }, psText("Yenilə"))),`);
replace('() => entries.map((entry) => ({ entry, data: parseData(entry.data) }))', `() => entries.map((entry) => {
      const data = parseData(entry.data);
      return { entry, data: data && typeof data === "object" && !Array.isArray(data) ? data : {} };
    })`);
replace('children: entry.action', 'children: auditScope === "staff" ? psStaffAuditAction(entry.action, data) : entry.action');
replace('children: entry.terminalId || "—"', 'children: auditScope === "staff" ? (data._terminalName || entry.terminalId || "—") : (entry.terminalId || "—")');
replace('children: entry.actorName ?? "—"', `children: auditScope === "staff" ? psH("div", null,
            psStaffAuditOperator(entry, data), data._operatorRole ? psH("small", { className: "block text-faint" }, psStaffAuditRole(data._operatorRole)) : null) : (entry.actorName ?? "—")`);
replace('              summarise(data) || "—",', `              auditScope === "staff" ? psStaffAuditDetails(entry, data) || "—" : summarise(data) || "—",
              auditScope === "staff" && (entry.orderNumber || entry.tableLabel) ? psH("div", { className: "mt-1 text-xs text-cream" },
                [entry.orderNumber ? "#" + entry.orderNumber : "", entry.tableLabel ? psText("Masa") + " " + entry.tableLabel : ""].filter(Boolean).join(" · ")) : null,`);
bundle = bundle.slice(0, start) + helpers + page + bundle.slice(next);
fs.writeFileSync(file, bundle);
