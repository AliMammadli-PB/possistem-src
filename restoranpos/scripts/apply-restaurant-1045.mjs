import fs from 'node:fs';

const marker = '/* POS_DESKTOP_1045 */';

function patch(file, edits) {
  const url = new URL('../' + file, import.meta.url);
  let source = fs.readFileSync(url, 'utf8');
  if (source.includes(marker)) return;
  for (const [from, to] of edits) {
    if (source.split(from).length !== 2) throw new Error(`Unexpected 1.10.44 source in ${file}: ${from.slice(0, 90)}`);
    source = source.replace(from, to);
  }
  fs.writeFileSync(url, source);
}

patch('out/preload/index.js', [
  ['async function call(method, payload, options) {', `${marker}
const staffReads = new Set(['settings.getAll', 'tables.list', 'businessDay.current',
  'reports.dashboard', 'reports.salesSummary', 'shifts.current', 'catalog.products']);
async function call(method, payload, options) {`],
  ["    if(['payments.createCard','payments.createMixed'].includes(method))payload=await _sunmiPreparePayment(payload||{});", `    if (staffReads.has(method) && !(await electron.ipcRenderer.invoke(IPC.sessionGet))?.userId) {
      return { success: false, data: null, error: { code: 'E_UNAUTHORIZED', message: 'Növbəyə daxil olun.', retryable: false } };
    }
    const externalCard = method === 'payments.createCard' ||
      (method === 'payments.createMixed' && payload?.tenders?.some(tender => tender.method === 'card')) ||
      (method === 'payments.reconcile' && payload?.resolution === 'approved');
    if (externalCard) payload = await _sunmiPreparePayment(payload || {}, false, false, true);`],
  ["return _sunmiPreparePayment(payload,false,true,!market&&Number(original.data?.isDeposit)===1);", "return _sunmiPreparePayment(payload,market,true,!market);"],
]);

patch('index-DAmHwBc4.js', [
  ['    const res = await window.pos.orders.submit(order.id, {\n      idempotencyKey: ensureSubmitKey(order.id)\n    });\n    if (!res.success) {\n      toast(res.error.message, "danger");', `    ${marker}
    const res = await window.pos.orders.submit(order.id, {
      idempotencyKey: ensureSubmitKey(order.id)
    });
    if (!res.success && res.error?.code === 'E_ORDER_EMPTY') {
      try { await loadOrder(order.id); }
      finally { setSubmitting(false); }
      toast(psText('Mətbəxə göndəriləcək yeni məhsul yoxdur'), 'info');
      return;
    }
    if (!res.success) {
      toast(res.error.message, "danger");`],
  ["              title: t.reconcile.queryHint,\n              onClick: () => void reconcile(payment.id, \"query\"),", `              title: psAdminText('Bank terminalında əməliyyatın statusunu yoxlayın.', 'Banka terminalinden işlem durumunu kontrol edin.', 'Check the transaction on the bank terminal.'),
              onClick: () => toast(psAdminText('Bank terminalında əməliyyatı yoxlayın, sonra nəticəni burada seçin.', 'İşlemi banka terminalinde kontrol edin, ardından sonucu burada seçin.', 'Check the bank terminal, then record the result here.'), 'info'),`],
  ['              children: t.reconcile.query\n', "              children: psAdminText('Bankda yoxlayın', 'Bankadan doğrulayın', 'Check at the bank')\n"],
]);
