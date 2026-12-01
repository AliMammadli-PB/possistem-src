/* TABLE_QR_PAYMENT_UI_V1 */
// QR payment is for guests only: the guest scans the table's printed QR (QR menu) and presses "Hesabı ödə".
// The cashier has no "QR ilə ödə" button. While a guest's QR payment is open the bill is locked, so the
// payment page shows that state with "Nəticəni yoxla" and "QR ödənişi dayandır".
function PsTableQrPayment({orderId,onUpdated}){
 const h=psH,[sessionId,setSessionId]=reactExports.useState(null),[status,setStatus]=reactExports.useState(null),[error,setError]=reactExports.useState(''),[busy,setBusy]=reactExports.useState(false);
 const call=async(method,payload={})=>{const r=await window.possistemTablePay?.call(method,payload);if(!r?.success)throw Error(r?.error?.message||psText('QR ödənişi yoxlanmadı.'));return r.data;};
 const check=async()=>{try{const s=await call('qr.payments.inspect',{orderId});setSessionId(s?.sessionId||null);if(s?.sessionId){setStatus(await call('qr.payments.status',{sessionId:s.sessionId}));onUpdated?.();}setError('');}catch(e){setError(e.message)}};
 reactExports.useEffect(()=>{void check();const timer=setInterval(()=>{if(!document.hidden)void check()},8000);return()=>clearInterval(timer);},[orderId]);
 const stop=async()=>{setBusy(true);setError('');try{await call('qr.payments.stop',{sessionId,orderId});setSessionId(null);setStatus(null);onUpdated?.();}catch(e){setError(e.message)}finally{setBusy(false)}};
 if(!sessionId)return error?h('p',{role:'alert',className:'ps-table-pay-error ps-table-pay-live'},error):null;
 return h('div',{className:'ps-table-pay-live',role:'status'},
  h('strong',null,psText('Qonaq masadakı QR ilə ödəyir')),
  h('p',{className:'ps-table-pay-hint'},psText('QR ödəniş açıq olduqca hesabı dəyişmək olmur. Qonaq ödəməyəcəksə dayandırın.')),
  status&&h('div',{className:'ps-table-pay-totals'},h('span',null,psText('Ödənilib: '),formatMoney(status.paidMinor)),h('span',null,psText('Qalıq: '),formatMoney(status.remainingMinor)),status.pendingMinor>0&&h('strong',null,psText('Bankda gözləyir: '),formatMoney(status.pendingMinor))),
  error&&h('p',{role:'alert',className:'ps-table-pay-error'},error),
  h('div',{className:'ps-table-pay-buttons'},h('button',{type:'button',disabled:busy,onClick:()=>void check()},psText('Nəticəni yoxla')),h('button',{type:'button',disabled:busy||status?.pendingMinor>0,onClick:()=>void stop()},psText('QR ödənişi dayandır'))));
}
// Main sends ps:qr-paid after the bank-confirmed payment is applied to the bill.
if(!window.__psQrPaidListener){window.__psQrPaidListener=true;const seen=new Set();window.addEventListener('ps:qr-paid',e=>{const d=e.detail||{};if(d.paymentId){if(seen.has(d.paymentId))return;seen.add(d.paymentId);}toast((d.tableLabel?d.tableLabel+' — ':'')+formatMoney(d.amountMinor||0)+psText(' QR ilə ödənildi'),'success');});}
