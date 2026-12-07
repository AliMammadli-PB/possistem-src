import test from 'node:test';import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';
import{advance,newDocument}from'./central-engine.mjs';
const march=Date.UTC(2026,2,20,9),april=Date.UTC(2026,3,2,9);
function till(tools){
 const cancelled=[];let doc=newDocument({surface:'restaurant',permissions:['suppliers.view','purchases.delete'],tools});
 const rows=[{id:'p1',number:'A-00014',supplierName:'Bravo',status:'received',totalMinor:12000,createdAt:march},{id:'p2',number:'A-00015',supplierName:'Araz',status:'received',totalMinor:5050,createdAt:march+3600000},{id:'p3',number:'A-00016',supplierName:'Bravo',status:'received',totalMinor:900,createdAt:april},{id:'p4',number:'A-00013',supplierName:'Bravo',status:'cancelled',totalMinor:100,createdAt:march}];
 const impl={purchases:()=>rows.filter(r=>!cancelled.includes(r.id)||true).map(r=>cancelled.includes(r.id)?{...r,status:'cancelled'}:r),cancelPurchase:id=>{cancelled.push(id);return{id};}};
 const options={revision:1,help:async()=>({id:'unknown',body:'?'})};
 async function send(text){const id=randomUUID();let out=await advance(doc,{type:'message',text,requestId:id},options);
  for(let n=0;out.result.task;n++){assert.ok(n<10);const task=out.result.task;out=await advance(JSON.parse(JSON.stringify(out.document)),{type:'result',requestId:id,taskId:task.id,outcome:{value:impl[task.name](...task.args)}},options);}
  doc=out.document;return out.result;}
 return{send,cancelled};
}
test('a month of invoices is offered one by one; the chosen one is cancelled only after Təsdiq et',async()=>{
 const t=till(['purchases','cancelPurchase']);
 const list=await t.send('mart ayının qaimələrini sil');
 assert.deepEqual(list.reply.choices.filter(c=>c.value!=='cancel').map(c=>c.value),['stockops:purchase:p2','stockops:purchase:p1']);
 const plan=await t.send('stockops:purchase:p2');
 assert.match(plan.reply.body,/A-00015 · Araz .* 50,50 ₼[\s\S]*geri çıxılacaq[\s\S]*silinmir/);
 assert.ok(plan.reply.choices.some(c=>c.value==='confirm'&&c.label==='Təsdiq et'));
 assert.deepEqual(plan.approval,{name:'cancelPurchase',args:['p2']});assert.deepEqual(t.cancelled,[]);
 const done=await t.send('confirm');
 assert.deepEqual(t.cancelled,['p2']);assert.match(done.reply.body,/A-00015 ləğv edildi/);
});
test('by number: our own number or a typed one, cancelled ones are not offered',async()=>{
 const t=till(['purchases','cancelPurchase']);
 assert.match((await t.send('15 nömrəli qaiməni ləğv et')).reply.body,/^Qaiməni ləğv etmək:\nA-00015/);
 assert.match((await t.send('qaimə 13 ləğv et')).reply.body,/13 nömrəli aktiv qaimə tapılmadı/);
});
test('a till without the tool is told to update and nothing runs',async()=>{
 const t=till(['purchases']);
 assert.match((await t.send('15 nömrəli qaiməni ləğv et')).reply.body,/ən son versiyaya yeniləyin/);assert.deepEqual(t.cancelled,[]);
});
