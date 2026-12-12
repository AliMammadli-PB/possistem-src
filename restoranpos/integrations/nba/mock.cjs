'use strict';
// Mock NBA token (FiscalService, port 9898) and NBA bank terminal (port 8885) for tests and demos.
// `node integrations/nba/mock.cjs` starts both on 127.0.0.1. Never shipped as a provider.
const http = require('node:http');

function listen(handler, port = 0) {
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      let json = {}; try { json = body ? JSON.parse(body) : {}; } catch { /* handler sees {} */ }
      const out = await handler(req.url, json, req, res);
      if (out === 'drop') { req.socket.destroy(); return; }   // processed, answer lost
      if (out === 'hang') return;                              // never answers
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(out));
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) })));
}

/** state.dropNext: the next createDocument is saved on the token but its answer is lost (the duplicate-receipt case). */
function createTokenState() {
  return {
    pin: '12348765', factory: 'P1170828642', shiftOpen: false, shiftOpenTime: null, docs: [], lastDocNumber: 156, reports: 532,
    lastOnline: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), dropNext: false, refuseNext: 0, calls: [],
  };
}

async function startToken(state = createTokenState(), port) {
  const ok = (data) => ({ ...(data ? { data } : {}), code: 0, message: 'Successful operation' });
  const err = (code, message = 'error') => ({ code, message });
  const totals = () => {
    const c = { currency: 'AZN' }; for (const t of ['sale', 'moneyBack', 'rollback', 'deposit', 'withdraw', 'correction', 'prepay', 'creditpay']) { c[t + 'Count'] = 0; c[t + 'Sum'] = 0; for (const k of ['Cash', 'Cashless', 'Prepayment', 'Credit', 'Bonus']) c[t + k + 'Sum'] = 0; c[t + 'VatAmounts'] = []; }
    for (const d of state.docs.filter((x) => x.shift === state.reports + 1)) {
      const t = { money_back: 'moneyBack' }[d.type] || d.type; c[t + 'Count']++; c[t + 'Sum'] += d.data.sum || 0;
      for (const [k, f] of [['Cash', 'cashSum'], ['Cashless', 'cashlessSum'], ['Credit', 'creditSum'], ['Bonus', 'bonusSum']]) c[t + k + 'Sum'] += d.data[f] || 0;
      for (const v of d.data.vatAmounts || []) { const g = c[t + 'VatAmounts'].find((x) => x.vatPercent === v.vatPercent); if (g) g.vatSum += v.vatSum; else c[t + 'VatAmounts'].push({ ...v }); }
    }
    const shiftDocs = state.docs.filter((x) => x.shift === state.reports + 1);
    return { shiftOpenAtUtc: state.shiftOpenTime, createdAtUtc: new Date().toISOString(), reportNumber: state.reports + 1, firstDocNumber: shiftDocs[0]?.number ?? null, lastDocNumber: shiftDocs.at(-1)?.number ?? null, docCountToSend: state.docs.filter((d) => !d.delivered).length, currencies: [c] };
  };
  return listen(async (url, req) => {
    state.calls.push(req.operationId);
    const p = req.parameters || {};
    const authed = () => p.access_token === 'TOKEN-' + state.pin;
    switch (req.operationId) {
      case 'getInfo': return ok({ company_tax_number: '9900050571', company_name: 'TEST MMC', object_tax_number: '9900050571-59002', object_name: 'Test Restoran', object_address: 'Bakı, Test küç. 1', cashbox_tax_number: 'test_02391', cashbox_factory_number: '2B87FD85353CAC5BADBC854CF36E90D4', firmware_version: '2.43.1', cashregister_factory_number: state.factory, cashregister_model: 'Possistem', qr_code_url: 'https://monitoring.e-kassa.az/#/index?doc=', not_before: '2024-11-25T08:12:57Z', not_after: '2027-11-25T08:13:27Z', state: 'ACTIVE', last_online_time: state.lastOnline, oldest_document_time: null, last_doc_number: state.lastDocNumber, production_uuid: 'x' });
      case 'toLogin': return p.pin === state.pin && p.cashregister_factory_number === state.factory ? ok({ access_token: 'TOKEN-' + state.pin }) : p.pin !== state.pin ? err(404, 'incorrect pin code') : err(602, 'cashregister number');
      case 'getLastDocument': { const d = state.docs.at(-1); if (!d) return err(231, 'last doc: no documents have been created yet'); return ok({ document_id: d.id, doc_type: d.type, doc: { ...d.data, docNumber: d.number, positionInShift: d.position, createdAtUtc: d.at } }); }
    }
    if (!authed()) return err(401, 'invalid login session');
    switch (req.operationId) {
      case 'getShiftStatus': return ok({ shift_open: state.shiftOpen, shift_open_time: state.shiftOpenTime });
      case 'openShift': state.shiftOpen = true; state.shiftOpenTime = new Date().toISOString().replace(/\.\d+Z$/, 'Z'); return ok();
      case 'getXReport': return ok(totals());
      case 'closeShift': { if (!state.shiftOpen) return err(503); const z = { ...totals(), shiftCloseAtUtc: null, document_id: 'Z' + Date.now() + 'ABCDEFGHIJKLMNOPQRSTUVWX' }; state.reports++; state.shiftOpen = false; return ok(z); }
      case 'getPeriodicZReport': return ok({ ...totals(), shiftCloseAtUtc: new Date().toISOString(), reportsQuantity: state.reports });
      case 'getControlTape': return ok({ tape: state.docs.filter((d) => d.shift === state.reports + 1).map((d) => ({ type: d.type, number: d.number, createdAtUtc: d.at, item_count: (d.data.items || []).length, total_sum: d.data.sum, total_vat: 0, document_id: null, short_document_id: null, parent_document_id: d.data.parentDocument ? d.data.parentDocument.slice(0, 12) : null, delivered: d.delivered })), documents_quantity: state.docs.length, shift_number: state.reports + 1, shiftOpenAtUtc: state.shiftOpenTime, shiftCloseAtUtc: null, createdAtUtc: new Date().toISOString() });
      case 'createDocument': {
        if (state.refuseNext > 0) { state.refuseNext--; return 'drop'; } // not saved, answer lost
        if (!state.shiftOpen) return err(503, 'document: invalid shift status');
        if (p.prev_doc_number !== undefined && p.prev_doc_number !== state.lastDocNumber) return err(505, 'document: invalid previous document number');
        if (p.doc_type === 'rollback' && state.docs.some((d) => d.type === 'rollback' && d.data.parentDocument === p.data.parentDocument)) return err(639);
        const number = ++state.lastDocNumber, id = ('DOC' + number + 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 44);
        const position = state.docs.filter((d) => d.shift === state.reports + 1).length + 1;
        state.docs.push({ id, number, position, type: p.doc_type, data: p.data, shift: state.reports + 1, at: new Date().toISOString(), delivered: !state.offline });
        if (state.dropNext) { state.dropNext = false; return 'drop'; }
        return ok({ document_id: id, document_number: number, shift_document_number: position, short_document_id: id.slice(0, 12) });
      }
    }
    return err(1201, 'invalid operation id');
  }, port);
}

/** Bank terminal. behaviour(type, req) => { polls, status, hang, dropPolls } decides each transaction. */
function createTerminalState() { return { apikey: 'test-apikey-not-a-real-key', next: 60, tx: new Map(), behaviour: () => ({ polls: 2, status: 'approved' }), calls: [], rrn: 135412884300 }; }

async function startTerminal(state = createTerminalState(), port) {
  const receipt = (title, t) => [{ font: 'normal', line: '              TEST NBA 4              ' }, { font: 'large', line: `   ${title}   ` }, { font: 'normal', line: `RRN:             ${t.rrn || ''}` }, { font: 'normal', line: `Məbləğ:          ${t.amount}` }, { font: 'normal', line: `Cavab kodu:      ${t.code}` }];
  return listen(async (url, body, req) => {
    state.calls.push(url);
    if (req.headers.apikey !== state.apikey) return { status: 'error', message: 'apikey' };
    if (url === '/terminal/info') return { serialNumber: '901-00-984', terminalId: 'PR100015', merchantId: '0001523', version: '01.00.47', state: [...state.tx.values()].some((t) => t.left > 0) ? 'busy' : 'idle' };
    if (url === '/transaction/start') {
      const b = state.behaviour(body.type, body); if (b.startHang) return 'hang';
      const trnid = String(state.next++);
      state.tx.set(trnid, { ...b, type: body.type, amount: body.amount, rrn: body.type === 'sale' ? String(state.rrn++) : body.rrn, left: b.polls ?? 2, dropPolls: b.dropPolls || 0, code: b.status === 'approved' ? '000' : '076' });
      return { trnid, status: 'initiated', state: 'idle' };
    }
    if (url === '/transaction/status') {
      const t = state.tx.get(String(body.trnid)); if (!t) return { status: 'error' };
      if (t.dropPolls > 0) { t.dropPolls--; return 'drop'; }
      if (t.hang) return { trnid: body.trnid, status: 'processing', state: 'busy' };
      if (t.left-- > 0) return { trnid: body.trnid, status: 'processing', state: 'busy' };
      if (t.status === 'approved') return { trnid: body.trnid, status: 'approved', rrn: t.rrn, approvalcode: '414119', responsecode: '000', responsecodeText: 'OK', pan: '461386******5064', merchantreceipt: receipt('Satış · Xəzinədar qəbzi', t), customerreceipt: [...receipt('Satış · Müştəri qəbzi', t), { font: 'signature', line: '89504e470d0a1a0a0000000d49484452' }], state: 'idle' };
      return { trnid: body.trnid, status: 'declined', responsecode: '076', responsecodeText: 'Yetərsiz vəsait', errorreceipt: receipt('Əməliyyat təsdiq olunmayıb', t), state: 'idle' };
    }
    if (url === '/transaction/cancel') { const t = state.tx.get(String(body.trnid)); if (t) { t.hang = false; t.left = 0; if (!t.approveOnCancel) t.status = 'cancelled'; } return { status: 'ok' }; }
    if (url === '/settlement/prereport' || url === '/settlement/start' || url === '/settlement/copy') return { status: 'approved', batchId: '2', settlementreceipt: [{ font: 'bold', line: url.includes('pre') ? 'ILKIN HESABAT' : 'GUN SONU' }, { font: 'normal', line: 'SATIŞ   Ümumi Say: 1' }], state: 'idle' };
    if (url === '/transaction/copy') { const t = [...state.tx.values()].at(-1) || { rrn: '', amount: '0', code: '' }; return { status: 'approved', customerreceipt: receipt('Surət', t), state: 'idle' }; }
    return { status: 'error' };
  }, port);
}

module.exports = { startToken, startTerminal, createTokenState, createTerminalState };

if (require.main === module) {
  (async () => {
    const t = createTokenState(); t.shiftOpen = true; t.shiftOpenTime = new Date().toISOString();
    await startToken(t, 9898); await startTerminal(createTerminalState(), 8885);
    console.log('NBA mock: token http://127.0.0.1:9898 (PIN 12348765, factory P1170828642), terminal http://127.0.0.1:8885 (apikey test-apikey-not-a-real-key)');
  })();
}
