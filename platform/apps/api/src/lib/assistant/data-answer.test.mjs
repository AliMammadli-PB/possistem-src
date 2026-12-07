import test from 'node:test';import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';
import{advance,newDocument}from'./central-engine.mjs';
// A data question whose first query fails on the till and whose second finds nothing for a misspelt name:
// the third query matches loosely, the answer is a plain sentence over the rows, and replays ask the AI nothing new.
test('data question: rejected and empty queries are rewritten, answer is a sentence over the rows',async()=>{
 const asked=[],said=[],ran=[];
 const help=async()=>({id:'unknown',body:'?'});
 const understand=async()=>({kind:'data_question',commands:[],unsupported:[],ignored:[]});
 const writeSql=async(question,tries)=>{asked.push(tries.map(t=>t.error));return[
  {sql:"SELECT nme FROM menu_items",explain:'x'},
  {sql:"SELECT name_az AS \"Yemək\" FROM menu_items WHERE name_az='coban salati'",explain:'x'},
  {sql:"SELECT name_az AS \"Yemək\", 12 AS \"Say\" FROM menu_items WHERE name_az LIKE '%oban%'",explain:'Çoban salatı satışı'}][tries.length];};
 const sayData=async(question,data)=>{said.push(data.rows);return'Çoban salatı 12 dəfə satılıb.';};
 const tools={dataQuery:sql=>{ran.push(sql);if(sql.includes('nme'))throw Error('no such column: nme');return sql.includes('LIKE')?{columns:['Yemək','Say'],rows:[['Çoban salatı',12]],truncated:false}:{columns:['Yemək'],rows:[],truncated:false};}};
 const options={revision:1,help,understand,writeSql,sayData};
 let doc=newDocument({surface:'restaurant',permissions:['reports.view'],tools:['dataQuery']}),id=randomUUID();
 let out=await advance(doc,{type:'message',text:'coban salatini nece defe satmisiq',requestId:id},options);
 for(let n=0;out.result.task;n++){assert.ok(n<10);const task=out.result.task;let outcome;try{outcome={value:tools[task.name](...task.args)};}catch(e){outcome={error:e.message};}
  out=await advance(JSON.parse(JSON.stringify(out.document)),{type:'result',requestId:id,taskId:task.id,outcome},options);
  // Postgres jsonb refuses \u0000, so a retry key with one in it makes the session unsavable (409 on /result)
  assert.ok(!JSON.stringify(out.document).includes('\\u0000'));}
 assert.deepEqual(asked,[[],['no such column: nme'],['no such column: nme','0 rows']]);
 assert.equal(ran.length,3);assert.equal(said.length,1);
 assert.match(out.result.reply.body,/^Çoban salatı 12 dəfə satılıb\.\n\n• Yemək: Çoban salatı\n• Say: 12/);
});
