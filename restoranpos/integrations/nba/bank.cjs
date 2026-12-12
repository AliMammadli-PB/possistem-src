'use strict';
// "NBA Banking Integration API" (ECR ↔ POS terminal, HTTP JSON, apikey header).
// One request at a time; status every second; timeouts as agreed with the integrator.
const fs = require('node:fs');
const path = require('node:path');
const { post, endpoint, NbaError } = require('./fiscal.cjs');

const TIMEOUTS = Object.freeze({
  startMs: 2000,          // transaction/start must answer within 2 s
  pollMs: 1000,           // one status request per second while processing
  requestMs: 3000,        // one status/info HTTP request
  processingMs: 180000,   // sale/void/refund: not less than 3 min (restaurants may choose 10-15 min)
  lostMs: 180000,         // no answer at all for this long => give up, result unknown
  settlementMs: 600000,   // settlement: not less than 10 min
});
const FINAL_OK = 'approved';
const WAITING = new Set(['initiated', 'processing']);

/** "89504e47..." (PNG in hex, font "signature") -> Buffer; null when absent or malformed. */
function signaturePng(lines) {
  const hex = (lines || []).find((l) => l?.font === 'signature')?.line?.replace(/\s+/g, '') || '';
  if (!hex || hex.length % 2 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const png = Buffer.from(hex, 'hex');
  return png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? png : null;
}
/** Receipt lines without logo/signature rows, ready for the printer. */
function receiptText(lines) {
  return (lines || []).filter((l) => l && !['logo', 'signature'].includes(l.font) && typeof l.line === 'string')
    .map((l) => ({ text: l.line.replace(/[\u0000-\u001f]/g, '').trimEnd(), bold: ['bold', 'large'].includes(l.font), wide: l.font === 'large' }));
}

class BankTerminal {
  constructor(config, { transport = post, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, logDir = '', timeouts = {} } = {}) {
    this.url = endpoint(config.bankEndpoint, '8885');
    if (!config.bankApiKey) throw new NbaError('NBA_BANK_CONFIG', 'Bank terminalının API açarını (apikey) daxil edin.');
    this.config = config; this.transport = transport; this.sleep = sleep; this.now = now; this.logDir = logDir;
    this.t = { ...TIMEOUTS, ...timeouts, processingMs: timeouts.processingMs ?? Math.max(TIMEOUTS.processingMs, (config.bankTimeoutSec || 0) * 1000) };
    this.busy = null;
  }

  log(entry) {
    if (!this.logDir) return;
    try {
      const d = new Date(this.now());
      fs.mkdirSync(this.logDir, { recursive: true, mode: 0o700 });
      fs.appendFileSync(path.join(this.logDir, `bank-${d.toISOString().slice(0, 10)}.log`), JSON.stringify({ at: d.toISOString(), ...entry }) + '\n', { mode: 0o600 });
    } catch { /* a full disk must not stop a card payment that is already running */ }
  }

  async request(route, body, timeoutMs) {
    this.log({ dir: 'request', route, body });
    try {
      const out = await this.transport(this.url + route, JSON.stringify(body), timeoutMs, { apikey: this.config.bankApiKey });
      this.log({ dir: 'response', route, status: out.status, body: out.json ?? out.text });
      if (out.status < 200 || out.status >= 300) throw Object.assign(new Error('HTTP ' + out.status), { sent: true, http: out.status });
      return out.json;
    } catch (error) {
      this.log({ dir: 'error', route, message: error.message, timeout: !!error.timeout });
      throw error;
    }
  }

  /** "During the execution of the current request another request cannot be sent." */
  async exclusive(fn) {
    if (this.busy) throw new NbaError('NBA_BANK_BUSY', 'Bank terminalı əvvəlki əməliyyatı icra edir. Gözləyin.');
    this.busy = fn().finally(() => { this.busy = null; });
    return this.busy;
  }

  amount(amountMinor) {
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new NbaError('NBA_BANK_AMOUNT', 'Məbləğ düzgün deyil.');
    // ponytail: the PDF shows both "1" and "100" for 1.00 AZN; the integrator confirms which one, the setting follows.
    return this.config.bankAmountUnit === 'major' ? (amountMinor / 100).toFixed(2) : String(amountMinor);
  }

  /**
   * sale | refund | void. Resolves { status, trnid, rrn, approvalCode, response, receipts }.
   * status: approved | declined | timeout | unknown (connection lost: result not known).
   */
  transaction(type, { amountMinor, rrn = '', onUpdate = () => {} }) {
    return this.exclusive(async () => {
      const body = { type, amount: this.amount(amountMinor), currency: 'AZN', dontredirecttosale: false };
      if (type !== 'sale') { if (!/^\d{6,16}$/.test(rrn)) throw new NbaError('NBA_BANK_RRN', 'İlkin əməliyyatın RRN nömrəsi tələb olunur.'); body.rrn = rrn; }
      let started;
      try { started = await this.request('/transaction/start', body, this.t.startMs); }
      catch (e) {
        throw new NbaError('NBA_BANK_START', e.timeout
          ? 'Bank terminalı 2 saniyədə cavab vermədi. Terminal kart istəyirsə, onu terminalda ləğv edin və yenidən cəhd edin.'
          : 'Bank terminalına qoşulmaq olmadı. Terminalın açıq və şəbəkədə olduğunu yoxlayın.', { retryable: true });
      }
      const trnid = String(started?.trnid || '');
      if (!trnid) return { status: 'declined', trnid, response: started, message: 'Terminal əməliyyatı başlatmadı.' };
      onUpdate({ state: 'started', trnid });
      return this.follow(trnid, { onUpdate, started: this.now() });
    });
  }

  /** Polls /transaction/status every second until a final status or a timeout. */
  async follow(trnid, { onUpdate = () => {}, started = this.now() } = {}) {
    let lastAnswer = this.now(), installmentindex = -1, last = null;
    for (;;) {
      await this.sleep(this.t.pollMs);
      const now = this.now();
      if (now - lastAnswer > this.t.lostMs) return { status: 'unknown', trnid, response: last, message: 'Bank terminalı ilə əlaqə itdi. Əməliyyatın nəticəsi bilinmir — terminalın ekranını və çekini yoxlayın.' };
      if (now - started > this.t.processingMs) {
        // Ask the terminal to stop, then look once more: an approval that raced the cancel is voided by the caller.
        try { await this.request('/transaction/cancel', { trnid }, this.t.requestMs); } catch { /* answer below decides */ }
        try { const s = await this.request('/transaction/status', { trnid, installmentindex }, this.t.requestMs); if (s?.status === FINAL_OK) return { ...this.result(s, trnid), status: 'timeout', late: true, message: 'Bank vaxt bitdikdən sonra təsdiqlədi.' }; } catch { /* unknown */ }
        return { status: 'timeout', trnid, response: last, message: 'Bank əməliyyatının vaxtı bitdi.' };
      }
      let s;
      try { s = await this.request('/transaction/status', { trnid, installmentindex }, this.t.requestMs); }
      catch { onUpdate({ state: 'reconnecting', trnid }); continue; }
      lastAnswer = this.now(); last = s;
      if (s?.installmentoptions && installmentindex < 0) installmentindex = 0; // ponytail: "Taksitsiz"; an installment picker comes when a bank asks
      if (s?.status && !WAITING.has(s.status)) return this.result(s, trnid);
      onUpdate({ state: s?.status || 'processing', trnid });
    }
  }

  result(s, trnid) {
    return {
      status: s.status === FINAL_OK ? 'approved' : 'declined', trnid: String(s.trnid || trnid), rrn: String(s.rrn || ''), approvalCode: String(s.approvalcode || ''),
      responseCode: String(s.responsecode || ''), message: String(s.responsecodeText || s.status || ''), pan: String(s.pan || ''),
      merchant: s.merchantreceipt || [], customer: s.customerreceipt || [], error: s.errorreceipt || [], signature: signaturePng([...(s.merchantreceipt || []), ...(s.customerreceipt || [])]),
      response: s,
    };
  }

  simple(route, timeoutMs = this.t.requestMs) { return this.exclusive(() => this.request(route, {}, timeoutMs)); }
  info() { return this.simple('/terminal/info'); }
  prereport() { return this.simple('/settlement/prereport', 60000); }
  settlement() { return this.simple('/settlement/start', this.t.settlementMs); }
  transactionCopy() { return this.simple('/transaction/copy', 30000); }
  settlementCopy() { return this.simple('/settlement/copy', 30000); }
}

module.exports = { BankTerminal, TIMEOUTS, signaturePng, receiptText };
