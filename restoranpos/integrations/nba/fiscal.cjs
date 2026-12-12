'use strict';
// NBA Technology "FiscalService API v1.2" (e-kassa token, SKMN). JSON over HTTP POST, port 9898.
// Pure functions + a thin client; the durable journal and retries live in service.cjs.
const http = require('node:http');
const net = require('node:net');
const { allocate, barcodeType, quantityType } = require('../sunmi/receipt.cjs');

class NbaError extends Error {
  constructor(code, message, { uncertain = false, retryable = false, data } = {}) {
    super(message); this.code = code; this.uncertain = uncertain; this.retryable = retryable; if (data) this.data = data;
  }
}
const fail = (message) => { throw new NbaError('NBA_VALIDATION', message); };

// Section 8 of the PDF, the codes a cashier can act on. Others are shown with their number.
const ERROR_AZ = {
  231: 'Tokendə hələ heç bir sənəd yaradılmayıb.',
  401: 'Token sessiyası bitib. Yenidən daxil olunur.',
  403: 'Token rolu yanlışdır ("user" olmalıdır).',
  404: 'Token PIN kodu yanlışdır. 3 səhv cəhddən sonra token bloklanır — PIN-i yoxlayın, avtomatik təkrar dayandırıldı.',
  405: 'Token PIN kodu çox səhv cəhd səbəbindən bloklanıb. NBA dəstəyinə müraciət edin.',
  408: 'Kassanın zavod nömrəsi (cashregister_factory_number) tələb olunur.',
  503: 'Növbə bağlıdır. Əvvəl növbəni açın.',
  504: 'Növbə 24 saatı keçib. Z hesabatı ilə növbəni bağlayın.',
  505: 'Əvvəlki sənəd nömrəsi uyğun gəlmir. Son sənəd yoxlanılır.',
  601: 'Kassa nömrəsi sertifikatdakı ilə uyğun deyil.',
  602: 'Kassanın zavod nömrəsi sertifikatdakı ilə uyğun deyil. Ayarlarda yoxlayın.',
  603: 'Sənədin vaxtı əvvəlkindən gec olmalıdır. Kompüterin saatını yoxlayın.',
  604: 'Sənədin vaxtı icazə verilən aralıqda deyil. Kompüterin saatını yoxlayın.',
  607: 'Çekin yekun məbləği düzgün deyil.',
  610: 'Çekdə məhsul yoxdur.',
  611: 'Məhsulların cəmi çekin yekununa uyğun deyil.',
  613: 'Vergi (vatAmounts) cəmi uyğun gəlmir.',
  614: 'Məhsul sətrinin məbləği uyğun gəlmir.',
  616: 'Vergi faizi yanlışdır.',
  627: 'Ləğv ediləcək satış çeki tapılmadı (yalnız cari növbədə ləğv mümkündür).',
  628: 'İlkin (ana) sənəd yanlışdır.',
  629: 'Qalıq (changeSum) yanlış hesablanıb.',
  638: 'Məbləğ ilkin sənədin məbləği ilə uyğun deyil.',
  639: 'Bu sənəd artıq ləğv edilib.',
  1101: 'Token tapılmadı. USB tokenin qoşulduğunu yoxlayın.',
  1102: 'Token tapılmadı. USB tokenin qoşulduğunu yoxlayın.',
  1103: 'Token işə salınmayıb. Fiscal Service-i yenidən başladın.',
  1105: 'Tokenə yazmaq alınmadı (USB).',
  1106: 'Tokendən oxumaq alınmadı (USB).',
  1205: 'Sənəd yaradıldı, lakin məhsul adları vergi sisteminə ötürülmədi. Çek etibarlıdır.',
  1206: 'Məhsul adında icazəsiz simvol var.',
};
const BLOCKING = new Set([404, 405, 408, 601, 602]);

/** The service listens on the installation machine (default 9898); only a local address is accepted. */
function endpoint(value, defaultPort = '9898') {
  const raw = String(value || '').trim() || '127.0.0.1';
  let url; try { url = new URL(raw.includes('://') ? raw : `http://${raw}`); } catch { fail('Ünvanı düzgün yazın.'); }
  const host = url.hostname;
  if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash || net.isIP(host) !== 4) fail('Yalnız yerli şəbəkədəki IPv4 ünvanı yazın (məs. 127.0.0.1).');
  const [a, b] = host.split('.').map(Number);
  if (!(a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254))) fail('Ünvan yerli şəbəkədə olmalıdır.');
  if (!url.port) url.port = defaultPort;
  return `http://${host}:${url.port}`;
}

/** POST JSON; `sent` tells the caller whether the request may have reached the token. */
function post(url, body, timeoutMs, headers = {}) {
  return new Promise((resolve, reject) => {
    const bytes = Buffer.from(body, 'utf8'); let sent = false, settled = false;
    const done = (err, out) => { if (settled) return; settled = true; clearTimeout(timer); err ? reject(err) : resolve(out); };
    const req = http.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json', 'Content-Length': bytes.length, ...headers } }, (res) => {
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 8 * 1024 * 1024) req.destroy(new Error('too big')); else chunks.push(c); });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        try { done(null, { status: res.statusCode, json: JSON.parse(text), text }); } catch { done(Object.assign(new Error('invalid json'), { sent: true, text, status: res.statusCode })); }
      });
      res.on('error', (e) => done(Object.assign(e, { sent: true })));
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { timeout: true })), timeoutMs);
    req.on('error', (e) => done(Object.assign(e, { sent })));
    req.on('finish', () => { sent = true; });
    req.end(bytes);
  });
}

const DOCUMENT_TYPES = new Set(['sale', 'money_back', 'rollback', 'deposit', 'withdraw', 'correction', 'prepay', 'creditpay']);

class FiscalClient {
  constructor(config, { transport = post } = {}) { this.config = config; this.url = endpoint(config.endpoint); this.transport = transport; }

  async raw(operationId, parameters) {
    const request = { ...(parameters ? { parameters } : {}), operationId, version: 1 };
    const isDoc = operationId === 'createDocument' || operationId === 'closeShift';
    let out;
    try { out = await this.transport(this.url, JSON.stringify(request), this.config.timeoutMs || 30000); }
    catch (e) {
      const uncertain = isDoc && e.sent !== false;
      throw new NbaError('NBA_NETWORK', uncertain
        ? 'Tokenlə əlaqə kəsildi, cavab gəlmədi. Son sənəd yoxlanılacaq — çeki təkrar vurmayın.'
        : 'Fiscal Service-ə qoşulmaq olmadı. Proqramın işlədiyini və ünvanı yoxlayın.', { uncertain, retryable: true });
    }
    const json = out.json;
    if (!json || typeof json !== 'object' || json.code === undefined) throw new NbaError('NBA_RESPONSE', 'Token cavabında əməliyyat kodu yoxdur.', { uncertain: isDoc });
    const code = Number(json.code);
    const data = json.data && typeof json.data === 'object' ? json.data : {};
    if (code === 1205) return { data, warning: ERROR_AZ[1205], code };
    if (code !== 0) {
      throw new NbaError('NBA_' + code, ERROR_AZ[code] || `Token əməliyyatı qəbul etmədi (kod ${code}: ${String(json.message || '').slice(0, 160)}).`,
        { uncertain: isDoc && code === 505, data: json.data });
    }
    return { data, code };
  }

  /** A fresh access_token before each authorised operation, as section 6.1.2 recommends. */
  async login() {
    if (!this.config.pin) fail('Token PIN kodunu daxil edin.');
    if (!this.config.factoryNumber) fail('Kassanın zavod nömrəsini daxil edin.');
    const out = await this.raw('toLogin', { pin: String(this.config.pin), role: 'user', cashregister_factory_number: String(this.config.factoryNumber) });
    if (!out.data.access_token) throw new NbaError('NBA_LOGIN', 'Token access_token qaytarmadı.');
    return out.data.access_token;
  }

  async call(operationId, parameters = {}) {
    if (['getInfo', 'getLastDocument'].includes(operationId)) return this.raw(operationId);
    const access_token = await this.login();
    return this.raw(operationId, { access_token, ...parameters });
  }

  createDocument(docType, data, prevDocNumber) {
    if (!DOCUMENT_TYPES.has(docType)) fail('Sənəd növü dəstəklənmir.');
    const parameters = { doc_type: docType, data };
    if (Number.isInteger(prevDocNumber)) parameters.prev_doc_number = prevDocNumber;
    return this.call('createDocument', parameters);
  }
}

// ---------------------------------------------------------------- document building

const VAT_PERCENTS = [18, 8, 2, 0];
const money = (minor) => Math.round(minor) / 100;
const minor = (value, name) => { if (!Number.isSafeInteger(value) || value < 0) fail(`${name}: qəpik məbləği düzgün deyil.`); return value; };

// Section 6.1.6: characters the token accepts in item names; anything else fails with 1206.
const NAME_OK = /[A-Za-z0-9Ѐ-ӿÇƏĞIİÖŞÜçəğıöşü\t\n\r"'#$%&@()[\]{}|+\-*/<=>.,:;?!^_`~«»§©®°±×÷№†‡┘┐┌└┼─├┤┴┬│ ]/u;
function itemName(value) {
  const clean = [...String(value || '').replace(/[\t\r\n]+/g, ' ').replace(/\\+/g, '/')].filter((ch) => NAME_OK.test(ch)).join('').replace(/\s+/g, ' ').trim();
  if (!clean) fail('Məhsulun adı boşdur və ya yalnız icazəsiz simvollardan ibarətdir.');
  // ASCII names may be 255 characters, others 128.
  return /^[\x20-\x7e]*$/.test(clean) ? clean.slice(0, 255) : [...clean].slice(0, 128).join('');
}

function vatFor(row, config) {
  const overrides = config.vatOverrides || {};
  const key = [row.productId, row.barcode].find((k) => k && Object.hasOwn(overrides, k));
  const vat = key ? overrides[key] : config.vatPercent;
  if (!VAT_PERCENTS.includes(vat)) fail('Vergi faizini seçin (18, 8, 2 və ya 0).');
  return vat;
}

/** Splits `total` qəpik across VAT groups in proportion to their item sums. */
function vatAmounts(items, totalMinor) {
  const groups = new Map();
  for (const it of items) groups.set(it.itemVatPercent, (groups.get(it.itemVatPercent) || 0) + Math.round(it.itemSum * 100));
  const keys = [...groups.keys()];
  const parts = totalMinor > 0 ? allocate(totalMinor, keys.map((k) => groups.get(k))) : keys.map(() => 0);
  return keys.map((vatPercent, i) => ({ vatSum: money(parts[i]), vatPercent }));
}

function paymentsOf(snapshot, total) {
  const p = snapshot.payment || {};
  const cash = minor(p.cashMinor || 0, 'Nağd'), card = minor(p.cardMinor || 0, 'Kart'), credit = minor(p.creditMinor || 0, 'Nisyə'),
    bonus = minor(p.bonusMinor || 0, 'Bonus'), deposit = minor(p.depositMinor || 0, 'Avans');
  // Deposits taken on this order are already cash or card payments; a prepay voucher (parents) is not supported.
  if (cash + card + credit + bonus + deposit !== total) fail('Nağd, kart, nisyə və bonusun cəmi çekin yekununa uyğun deyil.');
  return { cash: cash + deposit, card, credit, bonus, rrn: String(p.rrn || ''), approvalCode: String(p.approvalCode || '') };
}

function transactionsOf(pay, type) {
  if (!pay.card || !/^\d{9,16}$/.test(pay.rrn)) return {};
  // New method (firmware 2.43.1+) when the bank terminal gave an approval code; the old rrn field otherwise.
  if (pay.approvalCode) return { transactions: [{ rrn: pay.rrn, approval_code: pay.approvalCode, amount: money(pay.card), type }] };
  return { rrn: pay.rrn };
}

/**
 * snapshot: the outbox row both POS cores write (sale:<id> / refund:<id>).
 * parent: the journal job of the original sale (refund only).
 * Returns { docType, data, totalMinor }.
 */
function buildDocument(snapshot, config, parent) {
  if (!snapshot || !['sale', 'refund'].includes(snapshot.kind)) fail('Fiskal sənəd növü tanınmır.');
  if (snapshot.kind === 'refund' && !parent?.result?.documentId) throw new NbaError('NBA_PARENT_PENDING', 'İlkin satışın fiskal nəticəsi gözlənilir.', { retryable: true });
  const total = minor(snapshot.totalMinor, 'Çek'); if (!total) fail('Sıfır məbləğli fiskal çek göndərilmir.');
  const rows = (snapshot.items || []).filter((x) => x.quantityMilli > 0 && x.lineTotalMinor > 0).map((x) => ({ ...x }));
  if (snapshot.serviceMinor > 0) rows.push({ lineId: 'service', name: 'Xidmət haqqı', barcode: '1', isService: true, unit: 'ədəd', quantityMilli: 1000, lineTotalMinor: snapshot.serviceMinor });
  if (!rows.length) fail('Fiskal çekdə məhsul yoxdur. Məhsul üzrə qaytarma seçin.');
  // Discounts are spread over the lines so that items sum exactly to the paid total.
  const amounts = allocate(total, rows.map((r) => minor(r.lineTotalMinor, 'Sətir')));
  const pay = paymentsOf(snapshot, total);
  const items = rows.map((row, i) => {
    if (!Number.isSafeInteger(row.quantityMilli)) fail('Məhsulun miqdarı düzgün deyil.');
    const qty = row.quantityMilli / 1000;
    const code = String(row.barcode || row.productId || row.lineId || '1').slice(0, 32);
    const item = {
      itemName: itemName(row.name), itemCodeType: barcodeType(code, row.isService), itemCode: code,
      itemQuantityType: quantityType(row.unit), itemQuantity: qty,
      itemPrice: Number((amounts[i] / 100 / qty).toFixed(2)), itemSum: money(amounts[i]), itemVatPercent: vatFor(row, config),
    };
    if (snapshot.kind === 'refund') {
      const original = (parent.lines || []).find((x) => x.lineId === (row.parentLineId || row.lineId));
      if (!original) fail('Qaytarılan sətir ilkin fiskal çekdə tapılmadı.');
      Object.assign(item, { itemName: original.itemName, itemCode: original.itemCode, itemCodeType: original.itemCodeType, itemQuantityType: original.itemQuantityType, itemVatPercent: original.itemVatPercent });
      if (qty > original.itemQuantity + 1e-9 || item.itemSum > original.itemSum + 0.001) fail('Qaytarma ilkin sətirdən çoxdur.');
    }
    // Section 7.2: |itemSum - itemPrice*itemQuantity| <= 0.01*qty + 0.01 holds by construction of itemPrice.
    return { ...item, lineId: row.lineId };
  });
  const paid = pay.cash + pay.card + pay.bonus; // "sum" is what was paid now; credit is listed separately.
  const data = {
    cashier: String(snapshot.cashierName || 'Kassir').slice(0, 64), currency: 'AZN',
    items: items.map(({ lineId, ...it }) => it),
    sum: money(paid), cashSum: money(pay.cash), cashlessSum: money(pay.card), prepaymentSum: 0, creditSum: money(pay.credit), bonusSum: money(pay.bonus),
    vatAmounts: vatAmounts(items, paid),
    ...transactionsOf(pay, snapshot.kind === 'refund' ? 'REFUND' : 'PURCHASE'),
  };
  if (snapshot.kind === 'sale') {
    const change = pay.cash ? minor(snapshot.payment?.cashChangeMinor ?? 0, 'Nağd qalıq') : 0;
    data.incomingSum = money(pay.cash + change);
    data.changeSum = money(change);
  }
  if (pay.credit) { data.creditContract = String(snapshot.saleId || snapshot.id).slice(0, 64); data.creditPayer = String(snapshot.customerName || 'Müştəri').slice(0, 64); }
  if (snapshot.kind === 'refund') { data.parentDocument = parent.result.documentId; data.moneyBackType = 0; }
  return { docType: snapshot.kind === 'refund' ? 'money_back' : 'sale', data, items, totalMinor: total };
}

/** Rollback (Ləğv): repeats every amount and payment method of the parent, current shift only (6.1.6.4). */
function buildRollback(parentJob, cashier) {
  const r = parentJob?.request; if (!r || !parentJob.result?.documentId) fail('Ləğv üçün fiskal satış tapılmadı.');
  const data = { cashier: String(cashier || r.cashier || 'Kassir').slice(0, 64), currency: 'AZN', parentDocument: parentJob.result.documentId,
    sum: r.sum, cashSum: r.cashSum, cashlessSum: r.cashlessSum, prepaymentSum: r.prepaymentSum || 0, creditSum: r.creditSum || 0, bonusSum: r.bonusSum || 0, vatAmounts: r.vatAmounts };
  if (r.transactions) data.transactions = r.transactions.map((t) => ({ ...t, type: 'REVERSE' }));
  return { docType: 'rollback', data };
}

/**
 * getLastDocument against the receipt on screen (6.1.12). True only when the token's last
 * document IS this receipt: same type, number, payments and lines.
 */
function sameDocument(last, docType, data, expectedNumber) {
  const doc = last?.doc; if (!last?.document_id || !doc) return false;
  if (last.doc_type !== docType) return false;
  if (Number.isInteger(expectedNumber) && Number(doc.docNumber) !== expectedNumber) return false;
  const eq = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.005;
  for (const k of ['sum', 'cashSum', 'cashlessSum', 'creditSum', 'bonusSum']) if (!eq(doc[k], data[k])) return false;
  const a = doc.items || [], b = data.items || [];
  if (a.length !== b.length) return false;
  return b.every((it, i) => eq(a[i].itemSum, it.itemSum) && Math.abs(Number(a[i].itemQuantity) - it.itemQuantity) < 0.0005 && String(a[i].itemName || '') === it.itemName);
}

// ---------------------------------------------------------------- integrator controls (getInfo / reports)

const DAY = 86400000, BAKU = 4 * 3600000; // Azerbaijan has no DST: UTC+4.
const bakuDay = (ms) => Math.floor((ms + BAKU) / DAY);

/**
 * Condition 1: last_online_time older than today => working offline; blocked after 7 days.
 * Condition 2: docCountToSend (X/Z) or undelivered control-tape rows must be 0 when online.
 */
function healthOf(info, { now = Date.now(), unsent = null } = {}) {
  const warnings = [];
  const last = Date.parse(info?.last_online_time || '');
  let offlineDays = null;
  if (Number.isFinite(last)) {
    offlineDays = Math.max(0, bakuDay(now) - bakuDay(last));
    if (offlineDays >= 1) {
      const left = 7 - offlineDays;
      warnings.push({ level: offlineDays >= 5 ? 'danger' : 'warning', code: 'OFFLINE',
        message: left > 0
          ? `Kassa ${offlineDays} gündür internetə qoşulmayıb. ${left} gün sonra bloklanacaq — interneti bərpa edin.`
          : `Kassa ${offlineDays} gündür internetə qoşulmayıb və bloklana bilər. İnterneti dərhal bərpa edin.` });
    }
  } else if (info) {
    warnings.push({ level: 'warning', code: 'NO_ONLINE_TIME', message: 'Kassanın son onlayn vaxtı bilinmir.' });
  }
  if (info?.oldest_document_time) warnings.push({ level: 'warning', code: 'QUEUE', message: `Göndərilməmiş ən köhnə sənəd: ${info.oldest_document_time}.` });
  if (unsent > 0) {
    warnings.push(offlineDays === 0
      ? { level: 'danger', code: 'UNSENT_ONLINE', message: `Kassa onlayndır, amma ${unsent} çek DVX-ə göndərilməyib. Səbəbi öyrənmək üçün NBA servis xidmətinə müraciət edin.` }
      : { level: 'warning', code: 'UNSENT_OFFLINE', message: `${unsent} çek DVX-ə göndərilməyib. İnternet bərpa olunanda avtomatik göndəriləcək.` });
  }
  if (info?.state && info.state !== 'ACTIVE') warnings.push({ level: 'danger', code: 'STATE', message: `Token vəziyyəti: ${info.state}.` });
  const notAfter = Date.parse(info?.not_after || '');
  if (Number.isFinite(notAfter) && notAfter - now < 30 * DAY) warnings.push({ level: 'warning', code: 'CERT', message: `Token sertifikatının müddəti ${info.not_after.slice(0, 10)} tarixində bitir.` });
  return { offlineDays, unsent, warnings };
}

/** Section 9: QR = qr_code_url + document_id (full). Only an e-kassa https address is printed. */
function qrOf(info, documentId) {
  const prefix = String(info?.qr_code_url || '');
  return /^https:\/\/([a-z0-9-]+\.)*e-kassa\.(gov\.)?az\//i.test(prefix) && documentId ? prefix + documentId : '';
}

/** HTML datetime-local values are wall-clock times at the Azerbaijan fiscal register. */
function fiscalDateInput(value) {
  if (typeof value === 'number') return new Date(value).getTime();
  const text = String(value ?? '');
  const local = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(text);
  if (!local) return /(Z|[+-]\d{2}:\d{2})$/i.test(text) ? Date.parse(text) : NaN;
  const timestamp = Date.parse(`${text}+04:00`);
  if (!Number.isFinite(timestamp)) return NaN;
  const wall = new Date(timestamp + 4 * 3600000).toISOString().slice(0, 19);
  return wall === `${local[1]}:${local[2] || '00'}` ? timestamp : NaN;
}

module.exports = { fiscalDateInput, FiscalClient, NbaError, ERROR_AZ, BLOCKING, VAT_PERCENTS, endpoint, post, buildDocument, buildRollback, sameDocument, healthOf, qrOf, itemName, vatAmounts, bakuDay, money };
