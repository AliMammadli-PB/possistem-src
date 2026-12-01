// Keep payment controllers/native contracts; replace only the checkout surface.
import fs from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),file=new URL('index-DAmHwBc4.js',root);
let source=fs.readFileSync(file,'utf8');
const mark='/* POS_PAYMENT_COMPACT_V1 */';
function controllerRange(text){
 const ast=ts.createSourceFile('ui.js',text,99,true);
 const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='PsPaymentController')||ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='PaymentPage');
 if(!node)throw Error('Payment controller missing');return [node.getStart(ast),node.end];
}
if(!source.includes(mark)){
 const tree=ts.createSourceFile('ui.js',source,99,true),page=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='PaymentPage');
 if(!page)throw Error('Missing payment page');
 const render=page.body.statements.filter(ts.isReturnStatement).at(-1),props=render.expression.arguments[1];
 const children=props.properties.find(p=>p.name?.getText(tree)==='children').initializer;
 const splitIndex=children.elements.findIndex(n=>n.getText(tree).startsWith('splitDialog &&'));
 if(splitIndex<0)throw Error('Missing payment dialogs');
 let deposit;
 function findDeposit(n){if(ts.isConditionalExpression(n)&&n.condition.getText(tree)==='order.tableId'&&n.whenTrue.getText(tree).includes('ps-order-deposit'))deposit=n;ts.forEachChild(n,findDeposit);}
 findDeposit(render);
 if(!deposit)throw Error('Missing original deposit controls');
 const qr=children.elements[0].getText(tree),dialogs=children.elements.slice(splitIndex).map(n=>n.getText(tree)).join(',\n');
 const next=`return psH(PsCompactPaymentView, {
 order,payments,remaining,busy,printingBill,cardResult,canSplit,canRefund,canClose,hasUnknown,
 split,splitPartId,splitMode,amountInput,setAmountInput,tenderedInput,setTenderedInput,
 onEditTotal:psEditTotal,onPayCash:()=>void payCash(),onPayCard:()=>void payCard(false),onBack:()=>navigate(-1),
 onPrint:()=>void printCustomerBill(),onClose:()=>void closeOrder(),onAccount:()=>void closeToAccount(),
 onSplit:()=>setSplitDialog(true),onMixed:openMixed,onPart:selectSplitPart,onRefund:openRefund,refresh:()=>void refresh(),
 onPartial:value=>{setSplitMode(value);if(!value){setSplitPartId(null);const next=(remaining/100).toFixed(2);setAmountInput(next);setTenderedInput(next);}},
 depositForm:(${deposit.getText(tree)}),qrEntry:(${qr}),promptDialog:psPromptDialog,
 dialogs:psH(reactExports.Fragment,null,${dialogs})
});`;
 let body=page.getText(tree);
 const oldReturn=render.getText(tree);body=body.replace(oldReturn,()=>next);
 const anchor='const psEditTotal = async () => {';
 if(!body.includes(anchor))throw Error('Missing total editor');
 body=body.replace(anchor,'const psEditTotal = async (rawValue) => {');
 body=body.replace('const raw = await psPrompt(', 'const raw = typeof rawValue === "string" ? rawValue : await psPrompt(');
 const tip='const [tipInput, setTipInput] = reactExports.useState("0");';
 if(!body.includes(tip))throw Error('Missing tip input state');
 body=body.replace(tip,'const tipInput = "0"; // Tips are not part of this checkout.');
 source=source.slice(0,page.getStart(tree))+body+source.slice(page.end)+'\n'+mark+'\n';
}
if(!source.includes('/* POS_PAYMENT_SPLIT_REFRESH_V1 */')){
 const [start,end]=controllerRange(source);
 let page=source.slice(start,end);
 const before='const remStr = (remaining2 / 100).toFixed(2);';
 if(!page.includes(before))throw Error('Payment balance refresh anchor changed');
 page=page.replace(before,`/* POS_PAYMENT_SPLIT_REFRESH_V1 */
    const activePart = splitMode ? payData.split?.parts?.find(part => part.id === splitPartId && part.paidMinor < part.amountMinor) : null;
    const remStr = ((activePart ? activePart.amountMinor - activePart.paidMinor : remaining2) / 100).toFixed(2);`);
 page=page.replace('setAmountInput((prev) => {\n      if (remainingChanged', 'setAmountInput((prev) => {\n      if (activePart) return remStr;\n      if (remainingChanged');
 page=page.replace('}, [orderId, splitMode]);','}, [orderId, splitMode, splitPartId]);');
 page=page.replace('if(!value){const next=(remaining/100)', 'if(!value){setSplitPartId(null);const next=(remaining/100)');
 source=source.slice(0,start)+page+source.slice(end);
}
{
 const [start,end]=controllerRange(source);
 const page=source.slice(start,end).replace(/jsxRuntimeExports\.jsx\(\s*Modal,/g,'jsxRuntimeExports.jsx(PsPaymentDialog,');
 source=source.slice(0,start)+page+source.slice(end);
}
if(!source.includes('/* POS_PAYMENT_UNRESOLVED_GUARD_V1 */')){
 const [start,end]=controllerRange(source);let page=source.slice(start,end);
 page=page.replace('const [payments, setPayments] = reactExports.useState([]);','const [payments, setPayments] = reactExports.useState([]);\n  /* POS_PAYMENT_UNRESOLVED_GUARD_V1 */ const [unresolvedCount,setUnresolvedCount]=reactExports.useState(0);');
 page=page.replace('setPayments(payData.payments ?? []);','setPayments(payData.payments ?? []);\n    setUnresolvedCount(Number(payData.unresolvedCount)||0);');
 page=page.replace('const hasUnknown = payments.some((p) => p.status === "unknown");','const hasUnknown = unresolvedCount > 0 || payments.some((p) => p.status === "unknown");');
 source=source.slice(0,start)+page+source.slice(end);
}
const runtime=fs.readFileSync(new URL('scripts/payment-compact-ui.js',root),'utf8');
const ast=ts.createSourceFile('payment.js',runtime,99,true);
if(ast.parseDiagnostics.length)throw Error('Invalid compact checkout');
const functions=new Map(ast.statements.filter(ts.isFunctionDeclaration).map(n=>[n.name.text,n.getText(ast)]));
const parsed=ts.createSourceFile('ui.js',source,99,true),edits=[],found=new Set();
for(const n of parsed.statements)if(ts.isFunctionDeclaration(n)&&functions.has(n.name?.text)){edits.push({start:n.getStart(parsed),end:n.end,text:functions.get(n.name.text)});found.add(n.name.text);}
for(const e of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,e.start)+e.text+source.slice(e.end);
for(const [name,definition]of functions)if(!found.has(name))source+='\n'+definition+'\n';
if(!source.includes('/* POS_PAYMENT_ORDER_SCOPE_V1 */')){
 const [start,end]=controllerRange(source);
 const page=source.slice(start,end).replace('function PaymentPage() {','function PsPaymentController() {');
 source=source.slice(0,start)+page+source.slice(end)+`\n/* POS_PAYMENT_ORDER_SCOPE_V1 */
function PaymentPage(){
 const {orderId=""}=useParams();
 return psH(PsPaymentController,{key:orderId});
}\n`;
}
if(ts.createSourceFile('result.js',source,99,true).parseDiagnostics.length)throw Error('Invalid checkout patch');
fs.writeFileSync(file,source);
const html=new URL('index.html',root);let text=fs.readFileSync(html,'utf8');
if(!text.includes('possistem-payment.css'))text=text.replace('</head>','    <link rel="stylesheet" href="./possistem-payment.css" />\n</head>');
fs.writeFileSync(html,text);
console.log('Compact payment UI applied; existing payment, deposit, refund and split controllers retained.');
