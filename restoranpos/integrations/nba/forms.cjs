'use strict';
// Printed forms from "Çek dizayn new.docx" and section 9 of FiscalService API v1.2.
// Every function returns printer lines: { text, align, bold, wide, qr }.
const { bakuDay } = require('./fiscal.cjs');

const n2 = (v) => Number(v || 0).toFixed(2);
const pad = (s, w) => { s = String(s); return s.length >= w ? s : s + ' '.repeat(w - s.length); };
const DOC_TITLES = { sale: 'Satış çeki', money_back: 'Geri qaytarma çeki', rollback: 'Ləğv etmə çeki', deposit: 'Mədaxil çeki', withdraw: 'Məxaric çeki', correction: 'Korreksiya çeki', prepay: 'Avans (beh) ödənişi', creditpay: 'Kredit (nisyə) ödənişi' };
const TAPE_NAMES = { sale: 'Satış', money_back: 'Geri qaytarma', rollback: 'Ləğv etmə', deposit: 'Mədaxil', withdraw: 'Məxaric', correction: 'Korreksiya', prepay: 'Avans', creditpay: 'Kredit' };

/** UTC ISO (or ms) -> "dd.mm.yyyy" and "hh:mm:ss" in Baku time (UTC+4, no DST). */
function baku(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value || '');
  if (!Number.isFinite(ms)) return { date: '', time: '', both: '' };
  const d = new Date(ms + 4 * 3600000), z = (x) => String(x).padStart(2, '0');
  const date = `${z(d.getUTCDate())}.${z(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`, time = `${z(d.getUTCHours())}:${z(d.getUTCMinutes())}:${z(d.getUTCSeconds())}`;
  return { date, time, both: `${date} ${time}` };
}
/** Tax inside a sum: 18% is included (×18/118); simplified 8% / 2% are on top of turnover (×p/100), section 9. */
const taxOf = (sum, percent) => (Number(percent) === 18 ? (sum * 18) / 118 : (sum * Number(percent || 0)) / 100);
const vatLabel = (p) => (Number(p) === 18 ? 'ƏDV 18%' : Number(p) ? `Sad.vergi ${Number(p)}%` : 'ƏDV-dən azad');

function lines(width = 48) {
  const out = [];
  const add = (text, o = {}) => out.push({ text: String(text ?? ''), align: o.align || 'left', bold: !!o.bold, wide: !!o.wide });
  const kv = (l, r, o) => { l = String(l); r = String(r); if (l.length + r.length + 1 > width) { add(l, o); add(r, { ...o, align: 'right' }); } else add(l + ' '.repeat(width - l.length - r.length) + r, o); };
  const sep = (ch = '*') => add(ch.repeat(width));
  return { out, add, kv, sep, center: (t, o = {}) => add(t, { ...o, align: 'center' }), blank: () => add(''), qr: () => out.push({ text: '', qr: true }) };
}

function header(L, info) {
  L.center(`TS adı: ${info.object_name || ''}`); L.center(`TS ünvanı: ${info.object_address || ''}`); L.blank();
  L.center(`VÖ ADI: ${info.company_name || ''}`); L.center(`VÖEN: ${info.company_tax_number || ''}`); L.center(`Obyektin kodu: ${info.object_tax_number || ''}`); L.blank();
}
function footer(L, info, { shiftNumber, fiscalId, qr = true } = {}) {
  L.sep();
  if (shiftNumber !== undefined) L.add(`Növbə ərzində vurulmuş çek: ${shiftNumber}`);
  L.add(`NKA-nın modeli: ${info.cashregister_model || ''}`); L.add(`NKA-nın zavod nömrəsi: ${info.cashregister_factory_number || ''}`);
  if (fiscalId) L.add(`Fiscal ID: ${fiscalId}`);
  L.add(`NMQ-nun qeydiyyat nömrəsi: ${info.cashbox_tax_number || ''}`);
  if (qr) { L.blank(); L.center('Çeki yoxlamaq üçün sayt'); L.center('www.e-kassa.gov.az'); L.qr(); }
}

/**
 * A fiscalized document. job = { docType, request, lines?, result:{documentNumber, shiftDocumentNumber, shortDocumentId, createdAt} }.
 * parentLines: the original sale's lines for a rollback (the rollback request carries no items).
 */
function documentForm(job, info, { width = 48, copy = false, parentLines } = {}) {
  const L = lines(width), r = job.request || {}, res = job.result || {}, when = baku(res.createdAt || Date.now());
  header(L, info);
  L.center(DOC_TITLES[job.docType] || job.docType, { bold: true, wide: true });
  if (copy) L.center('SURƏT', { bold: true });
  L.center(`Çek nömrəsi № ${res.documentNumber ?? ''}`); L.blank();
  L.kv(`Kassir: ${r.cashier || ''}`, `Tarix: ${when.date}`); L.kv('', `Saat: ${when.time}`); L.sep();
  if (r.parentDocument) { L.add('Satış çekinin Fiskal İD-si:'); L.add(r.parentDocument); L.sep(); }
  if (job.docType === 'deposit' || job.docType === 'withdraw') {
    const name = job.docType === 'deposit' ? 'Mədaxil' : 'Məxaric';
    L.kv(`${name} məbləği`, n2(r.sum), { bold: true }); L.sep('-'); L.kv('YEKUN MƏBLƏĞ', n2(r.sum), { bold: true }); L.sep();
    L.add(`${name.toUpperCase()} ÜSULU`, { bold: true }); L.kv('Nağd:', n2(r.sum));
    footer(L, info, { shiftNumber: res.shiftDocumentNumber, fiscalId: res.shortDocumentId });
    return L.out;
  }
  if (job.docType === 'correction') {
    L.kv('Birinci əməliyyat tarixi', baku(r.firstOperationAtUtc).both); L.kv('Sonuncu əməliyyat tarixi', baku(r.lastOperationAtUtc).both); L.sep();
    L.kv('Korreksiya məbləği', n2(r.sum), { bold: true });
  }
  const items = job.docType === 'rollback' ? parentLines || [] : r.items || [];
  if (items.length) {
    L.add(pad('Malın adı', width - 30) + pad('Miqdar', 9) + pad('Qiymət', 10) + 'Toplam', { bold: true });
    for (const it of items) {
      L.add(it.itemName, { bold: true });
      L.kv(`  ${Number(it.itemQuantity).toFixed(it.itemQuantityType ? 3 : 0)} x ${n2(it.itemPrice)}`, n2(it.itemSum));
      L.add(`  *${vatLabel(it.itemVatPercent)}`);
    }
  }
  L.sep('-');
  const groups = r.vatAmounts || [];
  const simplified = groups.length && groups.every((g) => [8, 2].includes(Number(g.vatPercent)));
  L.kv('YEKUN MƏBLƏĞ', n2(r.sum), { bold: true });
  L.kv(simplified ? `YEKUN SADƏLƏŞDİRİLMİŞ VERGİ ${groups[0].vatPercent}%` : 'YEKUN ƏDV', n2(groups.reduce((s, g) => s + taxOf(g.vatSum, g.vatPercent), 0)), { bold: true });
  for (const g of groups) L.kv(`* ${vatLabel(g.vatPercent)}${Number(g.vatPercent) ? ` = ${n2(taxOf(g.vatSum, g.vatPercent))} AZN` : ''}`, n2(g.vatSum));
  L.sep(); L.add('ÖDƏNİŞ ÜSULU', { bold: true });
  L.kv('Nağd:', n2(r.cashSum)); L.kv('Nağdsız:', n2(r.cashlessSum)); L.kv('Bonus:', n2(r.bonusSum));
  L.kv(' - Avans (beh) məbləği:', n2(r.prepaymentSum)); L.kv(' - Nisyə (kredit) alınmış məbləğ:', n2(r.creditSum));
  for (const t of r.transactions || []) L.kv(`  RRN ${t.rrn}${t.approval_code ? ' / ' + t.approval_code : ''}`, n2(t.amount));
  if (r.rrn) L.add(`  RRN ${r.rrn}`);
  if (job.docType === 'sale') { L.kv('Ödənilib nəğd AZN', n2(r.incomingSum)); L.kv('Qalıq qaytarılıb nəğd AZN', n2(r.changeSum)); }
  if (r.creditContract) L.add(`Müqavilənin nömrəsi: ${r.creditContract}`);
  footer(L, info, { shiftNumber: res.shiftDocumentNumber, fiscalId: res.shortDocumentId });
  return L.out;
}

const SECTIONS = [['sale', 'SATIŞ', 'Satış çeklərinin'], ['moneyBack', 'GERİ QAYTARMA', 'Geri qaytarma çeklərinin'], ['rollback', 'LƏĞV ETMƏ', 'Ləğv etmə çeklərinin'],
  ['deposit', 'MƏDAXİL', 'Mədaxil çeklərinin'], ['withdraw', 'MƏXARİC', 'Məxaric çeklərinin'], ['correction', 'KORREKSİYA', 'Korreksiya çeklərinin'],
  ['prepay', 'AVANS (BEH) ÖDƏNİŞİ', 'Avans (beh) ödənişi çeklərinin'], ['creditpay', 'KREDİT (NİSYƏ) ÖDƏNİŞİ', 'Nisyə (kredit) ödənişi çeklərinin']];
const taxSum = (list) => (list || []).reduce((s, g) => s + taxOf(Number(g.vatSum || 0), g.vatPercent), 0);

/** Turnover per section 9: sale − moneyBack − rollback + correction + prepay + creditpay (deposit/withdraw excluded). */
function turnover(c) {
  const sum = (k) => Number(c[k + 'Sum'] || 0), tax = (k) => taxSum(c[k + 'VatAmounts']);
  const sign = { sale: 1, moneyBack: -1, rollback: -1, correction: 1, prepay: 1, creditpay: 1 };
  let total = 0, vat = 0; for (const [k, s] of Object.entries(sign)) { total += s * sum(k); vat += s * tax(k); }
  return { total, vat };
}

/** kind: 'x' | 'z' | 'periodic'. report: the token's data object. */
function reportForm(kind, report, info, { width = 48, from, to, copy = false } = {}) {
  const L = lines(width), created = baku(report.createdAtUtc);
  header(L, info);
  L.center(kind === 'x' ? 'X-hesabat' : kind === 'z' ? 'Z-hesabat (növbənin bağlanması)' : 'Z-hesabat (dövürlü)', { bold: true, wide: true });
  if (copy) L.center('SURƏT', { bold: true });
  L.center(`Çek nömrəsi № ${report.reportNumber ?? ''}`); L.blank();
  L.kv('', `Tarix: ${created.date}`); L.kv('', `Saat: ${created.time}`); L.sep();
  if (kind === 'periodic') {
    L.kv('Hesabat dövrü:', `${baku(from).both} -`); L.kv('', baku(to).both);
    L.kv('Hesabatın alınma vaxtı:', created.both); L.sep();
    L.kv('Birinci növbənin açılma vaxtı:', baku(report.shiftOpenAtUtc).both || '—'); L.kv('Sonuncu Z-hesabatın alınma vaxtı:', baku(report.shiftCloseAtUtc).both || '—');
    if (report.reportsQuantity !== undefined) L.kv('Z-hesabatların sayı:', report.reportsQuantity);
  } else {
    L.kv('Növbənin açılma vaxtı:', baku(report.shiftOpenAtUtc).both); L.kv('Hesabatın alınma vaxtı:', created.both);
  }
  L.sep(); L.center('KASSA ÇEKLƏRİ', { bold: true });
  L.kv('Birinci kassa çekinin №:', report.firstDocNumber ?? ''); L.kv('Sonuncu kassa çekinin №:', report.lastDocNumber ?? '');
  for (const c of report.currencies?.length ? report.currencies : [{}]) {
    const t = turnover(c); L.blank(); L.kv('Dövriyyə:', n2(t.total), { bold: true }); L.kv('Dövriyyə üzrə vergi:', n2(t.vat), { bold: true });
    for (const [k, title, label] of SECTIONS) {
      L.blank(); L.center(title, { bold: true });
      L.kv(`${label} sayı:`, Number(c[k + 'Count'] || 0)); L.kv(`${label.replace('çeklərinin', 'məbləğinin')} cəmi:`, n2(c[k + 'Sum']));
      if (['deposit', 'withdraw'].includes(k)) continue;
      L.kv('  • Nağd:', n2(c[k + 'CashSum'])); L.kv('  • Nağdsız:', n2(c[k + 'CashlessSum'])); L.kv('  • Bonus:', n2(c[k + 'BonusSum']));
      L.kv(' - Avans (beh) məbləği:', n2(c[k + 'PrepaymentSum'])); L.kv(' - Nisyə (kredit) alınmış məbləğ:', n2(c[k + 'CreditSum']));
      L.kv('Vergi məbləğinin cəmi:', n2(taxSum(c[k + 'VatAmounts'])));
    }
  }
  L.sep();
  if (kind === 'z') L.add(`Növbə ərzində vurulmuş çek: ${Number(report.lastDocNumber || 0) - Number(report.firstDocNumber || 0) + 1}`);
  L.add(`DVX-yə göndərilməyən çeklər sayı: ${report.docCountToSend ?? 0}`);
  L.add(`NKA-nın modeli: ${info.cashregister_model || ''}`); L.add(`NKA-nın zavod nömrəsi: ${info.cashregister_factory_number || ''}`);
  if (kind === 'z' && report.document_id) L.add(`Fiscal ID: ${String(report.document_id).slice(0, 12)}`);
  L.add(`NMQ-nun qeydiyyat nömrəsi: ${info.cashbox_tax_number || ''}`);
  if (kind === 'z' && report.document_id) { L.blank(); L.center('Çeki yoxlamaq üçün sayt'); L.center('www.e-kassa.gov.az'); L.qr(); }
  return L.out;
}

function controlTapeForm(tape, info, { width = 48 } = {}) {
  const L = lines(width), created = baku(tape.createdAtUtc);
  header(L, info); L.center('Nəzarət lenti', { bold: true, wide: true }); L.blank();
  L.kv('', `Tarix: ${created.date}`); L.kv('', `Saat: ${created.time}`); L.sep();
  L.add(`Növbə №: ${tape.shift_number ?? ''}`); L.add(`Növbənin açılma vaxtı: ${baku(tape.shiftOpenAtUtc).both}`);
  L.add(`Növbənin bağlanma vaxtı: ${tape.shiftCloseAtUtc ? baku(tape.shiftCloseAtUtc).both : 'null'}`); L.add(`Çek sayı: ${tape.documents_quantity ?? (tape.tape || []).length}`); L.sep();
  L.add(pad('Əməliyyat', width - 30) + pad('Əmtəə', 8) + pad('Vergi', 10) + 'Məbləğ', { bold: true });
  let items = 0, vat = 0, sum = 0;
  for (const e of tape.tape || []) {
    items += Number(e.item_count || 0); vat += Number(e.total_vat || 0); sum += Number(e.total_sum || 0);
    L.add(pad(`${TAPE_NAMES[e.type] || e.type} №${e.number}`, width - 30) + pad(e.item_count || '-', 8) + pad(e.total_vat ? n2(e.total_vat) : '-', 10) + n2(e.total_sum), { bold: true });
    L.add(`Tarix: ${baku(e.createdAtUtc).both}`); L.add(`Status: ${e.delivered ? 'göndərilib' : 'göndərilməyib'}`);
    if (e.parent_document_id) L.add(`Fiscal ID: ${e.parent_document_id}`);
    L.sep('-');
  }
  L.kv('YEKUN', `${items}  ${n2(vat)}  ${n2(sum)}`, { bold: true });
  footer(L, info, { qr: false });
  return L.out;
}

/** Bank terminal receipts are printed as the terminal sends them (approved, declined and error alike). */
function bankForm(title, receiptLines, { signatureSaved = false } = {}) {
  const out = [{ text: title, align: 'center', bold: true }, ...receiptLines.map((l) => ({ align: 'left', ...l }))];
  if (signatureSaved) out.push({ text: 'Müştəri imzası elektron saxlanılıb.', align: 'center' });
  out.push({ text: '' });
  return out;
}

module.exports = { documentForm, reportForm, controlTapeForm, bankForm, turnover, taxOf, baku, bakuDay };
