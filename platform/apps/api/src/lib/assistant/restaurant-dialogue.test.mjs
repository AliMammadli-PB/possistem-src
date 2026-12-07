import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { advance, newDocument } from './central-engine.mjs';

const sales={sales:{grossMinor:15500,refundMinor:0,netMinor:15500,byMethod:[{method:'cash',totalMinor:5400},{method:'card',totalMinor:10100}]},orders:{count:5}};
const help=async()=>({id:'unknown',body:'Ümumi kömək mətni',links:[],chips:[]});
async function answer(text, tools=['sales','tables','setupMenu','setupRaw','setupRecipe']) {
  let doc=newDocument({surface:'restaurant',permissions:['reports.view','order.view'],tools});
  const requestId=randomUUID();
  const used=[];
  const options={revision:1,help,understand:async()=>({kind:'commands',commands:[],unsupported:[text]})};
  let next=await advance(doc,{type:'message',requestId,text},options);
  while(next.result.task){
    const {name,id}=next.result.task;
    assert.ok(!next.result.task.mutating);
    used.push(name);
    let value=[];
    if(name==='sales')value={report:sales,from:new Date('2026-12-06T20:00Z').getTime(),to:new Date('2026-12-06T21:00Z').getTime()};
    doc=JSON.parse(JSON.stringify(next.document));
    next=await advance(doc,{type:'result',requestId,taskId:id,outcome:{value}},options);
  }
  return { ...next.result.reply, used };
}

test('handles ordinary conversation and asks what kind of report notification the customer wants', async()=>{
  assert.match((await answer('neynirsen?')).body,/Buradayam/);
  const reply=await answer('hesabat haqqinda bildiris ver mene');
  assert.match(reply.body,/X\/Z.*bildiriş/);
  assert.ok(reply.choices.some(choice=>choice.value==='Bugünkü satış'));
  assert.equal(reply.used.length,0);
});

test('helps with both reported faults without opening a bill or deleting a product', async()=>{
  const question=await answer('masalarda problem var');
  assert.match(question.body,/Masa açılmır/);
  const both=await answer('maslari aca bilmirem mehsulu sile bilmirem');
  assert.match(both.body,/Masa açılmır/);
  assert.match(both.body,/Məhsul silinmir/);
  assert.ok(both.choices.some(choice=>choice.value==='nav:/tables'));
  assert.ok(both.choices.some(choice=>choice.value==='nav:/admin/catalog'));
  assert.deepEqual(both.used,[]);
});

test('keeps a future recipe task separate and reads the requested sales period directly', async()=>{
  const plan=await answer('kalkulasiya edecem sonra mene hesabatimi de');
  assert.match(plan.body,/Kalkulyasiyanı bitirəndə/);
  assert.deepEqual(plan.used,[]);
  for(const text of ['indiyse hesabatimi de bu gunku','dunenki hesbatimi de','kecen ayki satisi de']){
    const reply=await answer(text);
    assert.match(reply.body,/Satış hesabatı/);
    assert.deepEqual(reply.used.filter(tool=>tool==='sales'),['sales']);
  }
});

test('describes subscription availability and capabilities according to actual tools', async()=>{
  const subscription=await answer('aboneliymi goster');
  assert.match(subscription.body,/abunə məlumatı/);
  assert.deepEqual(subscription.used,[]);
  const features=await answer('ne bacarirsan sen',['sales','tables']);
  assert.match(features.body,/Satış/);
  assert.match(features.body,/Masalar/);
  assert.doesNotMatch(features.body,/PDF|Printerə sınaq çeki|ödəniş səhifəsi/);
});
