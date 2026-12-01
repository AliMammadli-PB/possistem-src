#!/usr/bin/env node
/**
 * Owner request of 2026-11-22: QR payment is for guests only. The guest scans the table's printed QR (QR menu),
 * presses "Hesabı ödə" and pays that table's bill; the till then shows "Masa 1 — 25.00 ₼ QR ilə ödənildi".
 * The cashier's "QR ilə ödə" tile on the payment page is gone; while a guest's QR payment is open the page shows
 * it with "Nəticəni yoxla" / "QR ödənişi dayandır" (qr-payments/components.js, re-applied by
 * apply-restaurant-table-payments.mjs). Server side: platform /public/qr/:menu/:table/pay + till command "open".
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const MARK='/* QR_TABLE_PAY_1122 */';
const patch=(file,steps)=>{let s=fs.readFileSync(file,'utf8');if(s.includes(MARK))return false;for(const[a,b]of steps){if(s.split(a).length!==2)throw Error('qr-table-pay-1122: anchor changed in '+path.basename(file)+': '+a.slice(0,90));s=s.replace(a,()=>b);}fs.writeFileSync(file,s);return true;};
patch(path.join(root,'index.js'),[
 ['"qr.payments.ready":{auth:!0,perm:"payment.take",timeout:6e4,idempotent:!1},','"qr.payments.ready":{auth:!0,perm:"payment.take",timeout:6e4,idempotent:!1},"qr.payments.inspect":{auth:!0,perm:"payment.take",timeout:6e4,idempotent:!0},'],
]);
{const f=path.join(root,'index.js');if(!fs.readFileSync(f,'utf8').includes(MARK))fs.appendFileSync(f,'\n'+MARK+'\n');}
patch(path.join(root,'out/preload/index.js'),[
 ['"qr.payments.saveMerchant"].includes(method)','"qr.payments.saveMerchant","qr.payments.inspect"].includes(method) '+MARK],
]);
// Renderer: by content, not by marker — apply-restaurant-payment-design.mjs may rewrite the payment surface.
{const f=path.join(root,'index-DAmHwBc4.js');let s=fs.readFileSync(f,'utf8');for(const[a,b]of[
 ["qrEntry&&h('fieldset',{className:'pm-pay-qr',disabled:busy||closed||remaining<=0||totalDirty||hasUnknown},h(PsPaymentIcon,{name:'qr'}),qrEntry)","qrEntry "+MARK],
 ['psText("Yoxlamaq üçün 1 ₼-lıq hesab açın: Ödəniş → «QR ilə ödə», telefonla oxudun və ödəyin.")','psText("QR menyu yayımlanmış olmalıdır: qonaq masadakı QR kodu oxudur və «Hesabı ödə» basır. Yoxlamaq üçün masada 1 ₼-lıq hesab açın və özünüz ödəyin.")'],
]){const n=s.split(a).length-1;if(n>1)throw Error('qr-table-pay-1122: anchor repeated: '+a.slice(0,80));if(n===1)s=s.replace(a,()=>b);else if(!s.includes(b))throw Error('qr-table-pay-1122: anchor changed: '+a.slice(0,80));}fs.writeFileSync(f,s);}
console.log('qr-table-pay-1122: guest-only table QR payment');
