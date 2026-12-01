function PsPaymentIcon({name='cash'}) {
  return psH('span',{className:'pm-pay-icon','aria-hidden':true},psH(PsModuleImage,{name}));
}
function PsPaymentDialog({title,subtitle,children,footer,wide,onDismiss}) {
  return psH(PsAdminDialog,{title,onClose:onDismiss||(()=>{}),busy:!onDismiss,className:'pm-pay-dialog'+(wide?' is-wide':'')},
    subtitle&&psH('p',{className:'pm-pay-dialog-subtitle'},subtitle),children,footer&&psH('div',{className:'pm-pay-dialog-footer'},footer));
}
function PsCompactPaymentView(props) {
  const h=psH,{t}=useI18n();
  const {order,payments,remaining,busy,printingBill,cardResult,canSplit,canRefund,canClose,hasUnknown,
    split,splitPartId,splitMode,amountInput,setAmountInput,tenderedInput,setTenderedInput,
    onEditTotal,onPayCash,onPayCard,onBack,onPrint,onClose,onAccount,onSplit,onMixed,onPart,onPartial,
    onRefund,refresh,depositForm,qrEntry,promptDialog,dialogs}=props;
  const [method,setMethod]=reactExports.useState('cash'),[panel,setPanel]=reactExports.useState(null);
  const [totalDraft,setTotalDraft]=reactExports.useState((order.totalMinor/100).toFixed(2));
  const [editError,setEditError]=reactExports.useState('');
  reactExports.useEffect(()=>{setTotalDraft((order.totalMinor/100).toFixed(2));setEditError('');},[order.id,order.totalMinor]);
  const parsedTotal=parseMoneyInput(totalDraft),totalDirty=parsedTotal!==order.totalMinor;
  const payAmount=parseMoneyInput(amountInput),received=parseMoneyInput(tenderedInput);
  const part=split?.parts?.find(p=>p.id===splitPartId);
  const change=received!=null&&payAmount!=null?Math.max(0,received-payAmount):0;
  const invalidAmount=payAmount==null||payAmount<=0||payAmount>remaining||(part&&payAmount>part.amountMinor-part.paidMinor);
  const cashShort=method==='cash'&&(received==null||payAmount==null||received<payAmount);
  const closed=order.status==='closed';
  const canTake=useAuthStore(s=>s.hasPermission('payment.take'));
  const blocked=busy||closed||hasUnknown||totalDirty||invalidAmount||cashShort||!canTake;
  const saveTotal=async()=>{
    if(busy||closed||hasUnknown)return;
    if(parsedTotal==null||parsedTotal<0){setEditError(psLang4('Məbləği düzgün yazın','Tutarı doğru yazın','Enter a valid amount','Введите правильную сумму'));return;}
    if(parsedTotal<(order.paidMinor||0)){setEditError(t.payment.targetBelowPaid);return;}
    setEditError('');try{await onEditTotal(totalDraft);}catch(e){setEditError(e?.message||t.common.error);}
  };
  const items=(order.items||[]).filter(i=>i.status!=='voided');
  const minimum=typeof order.minimumTableMinor==='number'?order.minimumTableMinor:(order.depositMinor||0);
  const amount=payAmount??remaining;
  const suggestions=[...new Set([amount,Math.ceil(amount/2000)*2000,Math.ceil(amount/5000)*5000])].filter(v=>v>=amount&&v>0).slice(0,3);
  const iconButton=(label,icon,action,disabled=false,attributes={})=>h('button',{type:'button',className:'pm-pay-button',disabled,onClick:action,...attributes},h(PsPaymentIcon,{name:icon}),h('span',null,label));
  return h('div',{className:'pm-payment ps-payment-workspace'},
    h('header',{className:'pm-payment-heading'},h('div',{className:'pm-payment-identity'},iconButton(t.common.back,'returns',onBack,busy),h('div',null,
      h('h1',null,t.payment.title),h('p',null,order.tableLabel,' · #',order.orderNumber))),
      iconButton(printingBill?t.payment.customerBillPrinting:t.payment.customerBill,'printer',onPrint,busy||printingBill,{'data-payment-action':'print'})),
    hasUnknown&&h('div',{className:'pm-pay-warning',role:'alert'},h('span',null,t.payment.unresolved),h('button',{type:'button',onClick:refresh,disabled:busy},t.common.retry)),
    h('main',{className:'pm-payment-columns'},
      h('section',{className:'pm-pay-receipt','aria-label':t.order.total},
        h('header',null,h(PsPaymentIcon,{name:'documents'}),h('h2',null,t.payment.receipt),h('span',null,items.length)),
        h('div',{className:'pm-pay-items',tabIndex:0},items.map((item,index)=>h('div',{key:item.id||index,className:'pm-pay-item'},
          h('span',{className:'pm-pay-item-qty'},item.quantity||1,'×'),h('span',{className:'pm-pay-item-name'},item.name||item.nameAz||item.nameEn),
          h('strong',null,formatMoney(item.lineTotalMinor??Math.round((item.unitPriceMinor||0)*(item.quantity||1))))))),
        h('div',{className:'pm-pay-summary'},h('dl',null,
          h('div',null,h('dt',null,t.order.subtotal),h('dd',null,formatMoney(order.subtotalMinor??order.totalMinor))),
          (order.discountMinor||0)>0&&h('div',null,h('dt',null,t.order.discount),h('dd',null,'−',formatMoney(order.discountMinor))),
          minimum>0&&h('div',null,h('dt',null,typeof order.minimumTableMinor==='number'?psText('Minimum masa fərqi'):psText('Köhnə depozit əlavəsi')),h('dd',null,formatMoney(minimum))),
          (order.paidMinor||0)>0&&h('div',null,h('dt',null,t.order.paid),h('dd',null,formatMoney(order.paidMinor)))),
          h('div',{className:'pm-pay-final-total'},h('label',{htmlFor:'pm-pay-total'},t.order.total),
            h('div',{className:'pm-pay-final-input'},h('input',{
              id:'pm-pay-total',inputMode:'decimal',autoComplete:'off',value:totalDraft,disabled:busy||closed||hasUnknown,
              'aria-label':psLang4('Yekun məbləği dəyiş','Toplam tutarı değiştir','Change the final total','Изменить итоговую сумму'),
              onChange:e=>{setTotalDraft(e.target.value);setEditError('');},onKeyDown:e=>{if(e.key==='Enter'){e.preventDefault();void saveTotal();}}
            }),h('span',{'aria-hidden':true},'₼'),h('button',{type:'button',className:'pm-pay-apply',disabled:busy||closed||hasUnknown||!totalDirty,onClick:()=>void saveTotal(),'data-payment-action':'total'},psLang4('Dəyiş','Değiştir','Change','Изменить')))),
          editError&&h('p',{className:'pm-pay-field-error',role:'alert'},editError),
          totalDirty&&!editError&&h('div',{className:'pm-pay-total-draft'},h('span',null,t.payment.targetTotal,': ',parsedTotal==null?'—':formatMoney(parsedTotal)),h('button',{type:'button',disabled:busy,onClick:()=>setTotalDraft((order.totalMinor/100).toFixed(2))},t.order.cancel)),
          payments.length>0&&iconButton(psText('Ödənişlər')+' · '+payments.length,'documents',()=>setPanel('history'),false,{'data-payment-action':'history'}))),
      h('section',{className:'pm-pay-checkout','aria-label':t.payment.due},
        h('div',{className:'pm-pay-due'},h('div',null,h('span',null,part?.label||t.payment.due),h('strong',null,formatMoney(amount))),h(PsPaymentIcon,{name:'cash'})),
        split&&h('div',{className:'pm-pay-split-parts','aria-label':t.payment.splitOpen},split.parts.map(p=>h('button',{
          key:p.id,type:'button',disabled:busy||p.paidMinor>=p.amountMinor,'aria-pressed':splitPartId===p.id,onClick:()=>onPart(p)
        },h('span',null,p.label),h('strong',null,formatMoney(Math.max(0,p.amountMinor-p.paidMinor)))))),
        h('div',{className:'pm-pay-methods','aria-label':psText('Ödəniş üsulu')},['cash','card'].map(value=>h('button',{
          key:value,type:'button',disabled:busy||closed,'aria-pressed':method===value,onClick:()=>setMethod(value),'data-payment-method':value
        },h(PsPaymentIcon,{name:value==='cash'?'cash':'income'}),h('span',null,value==='cash'?t.payment.cash:t.payment.card),h('span',{className:'pm-pay-method-check','aria-hidden':true},method===value?'✓':'')))),
        splitMode&&h('label',{className:'pm-pay-field'},t.payment.amount,h('input',{inputMode:'decimal',value:amountInput,disabled:busy||closed,onChange:e=>setAmountInput(e.target.value),'data-payment-field':'amount'})),
        method==='cash'&&remaining>0&&!closed&&h('div',{className:'pm-pay-cash-fields'},
          h('label',{className:'pm-pay-field'},t.payment.tendered,h('div',{className:'pm-pay-money-input'},h('input',{inputMode:'decimal',autoComplete:'off',value:tenderedInput,disabled:busy,onChange:e=>setTenderedInput(e.target.value),'data-payment-field':'tendered'}),h('span',{'aria-hidden':true},'₼'))),
          h('div',{className:'pm-pay-quick'},suggestions.map(value=>h('button',{key:value,type:'button',disabled:busy,onClick:()=>setTenderedInput((value/100).toFixed(2))},formatMoney(value)))),
          h('div',{className:'pm-pay-change'},h('span',null,t.payment.change),h('strong',null,formatMoney(change)))),
        cardResult&&h('p',{className:'pm-pay-status is-'+cardResult.tone,role:'status'},cardResult.text),
        method==='cash'&&cashShort&&received!=null&&h('p',{className:'pm-pay-field-error',role:'alert'},t.payment.tenderedShort),
        h('div',{className:'pm-pay-submit-area'},remaining>0&&!closed&&h('button',{
          type:'button',className:'pm-pay-submit',disabled:blocked,onClick:()=>method==='cash'?onPayCash():onPayCard(),'data-payment-action':'pay'
        },h('span',null,busy?(method==='card'?t.payment.processing:t.common.saving):psText('Ödənişi al')),h('strong',null,formatMoney(amount)),h('span',{'aria-hidden':true},'→')),
          canClose&&h('button',{type:'button',className:'pm-pay-submit',disabled:busy||totalDirty||hasUnknown,onClick:onClose,'data-payment-action':'close'},t.payment.closeOrder)),
        h('div',{className:'pm-pay-other-actions'},
          canSplit&&!split&&iconButton(t.payment.splitBill,'partners',onSplit,busy||remaining<=0||totalDirty||hasUnknown,{'data-payment-action':'split'}),
          iconButton(t.payment.mixed,'trade',onMixed,busy||remaining<=0||closed||totalDirty||hasUnknown,{'data-payment-action':'mixed'}),
          order.tableId&&iconButton(psText('Masa depoziti'),'cash',()=>setPanel('deposit'),busy||closed||totalDirty||hasUnknown,{'data-payment-action':'deposit'}),
          iconButton(t.payment.split,'documents',()=>setPanel('partial'),busy||remaining<=0||closed||totalDirty||hasUnknown,{'data-payment-action':'partial'}),
          order.customerId&&remaining>0&&!closed&&iconButton(psText('Partnyor'),'partners',()=>setPanel('account'),busy||totalDirty||hasUnknown),
          qrEntry&&h('fieldset',{className:'pm-pay-qr',disabled:busy||closed||remaining<=0||totalDirty||hasUnknown},h(PsPaymentIcon,{name:'qr'}),qrEntry))
      )),
    panel&&h(PsPaymentDialog,{title:panel==='deposit'?psText('Masa depoziti'):panel==='history'?psText('Ödənişlər'):panel==='partial'?t.payment.split:t.order.total,
      onDismiss:busy?undefined:()=>setPanel(null),footer:h('button',{type:'button',className:'pm-pay-button',disabled:busy,onClick:()=>setPanel(null)},t.common.close)},
      panel==='deposit'?h('div',{className:'pm-pay-deposit'},depositForm):
      panel==='partial'?h('div',{className:'pm-pay-partial'},h('label',{className:'pm-pay-field'},t.payment.amount,h('input',{inputMode:'decimal',value:amountInput,disabled:busy,onChange:e=>{if(!splitMode)onPartial(true);setAmountInput(e.target.value);}})),h('button',{type:'button',className:'pm-pay-button',disabled:busy,onClick:()=>{onPartial(false);setPanel(null);}},t.order.cancel),h('button',{type:'button',className:'pm-pay-button is-primary',disabled:busy||invalidAmount,onClick:()=>{onPartial(true);setPanel(null);}},t.common.confirmTitle)):
      panel==='account'?h('div',null,h('p',null,psText('Qalanı '),formatMoney(remaining),' — ',order.partnerName||psText('Partnyor')),h('button',{type:'button',className:'pm-pay-button',disabled:busy,onClick:onAccount},psText(' borcuna yaz və bağla'))):
      h('div',{className:'pm-pay-history'},payments.map(payment=>{const outcome=cardOutcomeLabel(payment.status,{approved:t.payment.approved,declined:t.payment.declined,needsVerification:t.payment.needsVerification});return h('div',{key:payment.id},
        h(PsPaymentIcon,{name:payment.method==='cash'?'cash':'income'}),h('span',null,h('strong',null,payment.method==='cash'?t.payment.cash:payment.method==='card'?t.payment.card:t.payment.mixed),h('small',null,outcome?.text||payment.status,payment.cardLast4?' ·••'+payment.cardLast4:'')),
        h('b',null,formatMoney(payment.amountMinor)),canRefund&&payment.status==='approved'&&!payment.qrPaymentId&&h('button',{type:'button',className:'pm-pay-button',disabled:busy,onClick:()=>{setPanel(null);onRefund(payment);}},t.payment.refund));}))),
    promptDialog,dialogs);
}
