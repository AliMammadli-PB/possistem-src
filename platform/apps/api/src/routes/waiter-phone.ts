import type{FastifyInstance}from'fastify';
import{z}from'zod/v3';
import{ownerBranchDevices,branchOnline}from'./cloud-branches.js';
import{notePortalRpc,runOnTill}from'../lib/bot/queue.js';
/**
 * POSSİSTEM Ofisiant off the restaurant Wi-Fi. The phone sends the same call it
 * would send to the till's LAN port (signed with the phone key, which only the
 * till and the phone hold); this route only carries it as a licence-signed
 * "waiter.phone" command and hands back the till's deflated answer. The till
 * checks the phone's signature, session and PIN rules itself, so nothing here
 * can make a call the phone did not sign.
 */
const Body=z.object({customerId:z.string().uuid(),deviceId:z.string().uuid(),method:z.enum(['GET','POST']),path:z.string().regex(/^\/(rpc|events\?since=-?\d{1,12})$/),ts:z.string().regex(/^\d{10,16}$/),sig:z.string().regex(/^[0-9a-f]{64}$/),session:z.string().regex(/^[0-9a-f]{0,96}$/),body:z.string().max(65536)});
export async function waiterPhoneRoutes(app:FastifyInstance,deps:Partial<{devices:typeof ownerBranchDevices;run:typeof runOnTill}>={}){
 const devices=deps.devices||ownerBranchDevices,run=deps.run||runOnTill;
 app.post('/waiter-phone/relay',{config:{rateLimit:{max:240,timeWindow:'1 minute'}},bodyLimit:100_000},async(req,reply)=>{
  const parsed=Body.safeParse(req.body);if(!parsed.success)return reply.code(400).send({error:'Sorğu düzgün deyil.'});
  const b=parsed.data;
  const device=(await devices(app,b.customerId)).find((d:any)=>d.id===b.deviceId&&d.product==='restaurant');
  if(!device)return reply.code(404).send({error:'Kassa tapılmadı və ya lisenziyası aktiv deyil.'});
  if(!branchOnline(device))return reply.code(503).send({error:'Kassa internetə qoşulmayıb.'});
  notePortalRpc(b.customerId);
  const out:any=await run({customerId:b.customerId,deviceId:b.deviceId,command:'waiter.phone',args:{method:b.method,path:b.path,ts:b.ts,sig:b.sig,session:b.session,body:b.body,customerId:b.customerId,deviceId:b.deviceId,cloudExpiresAt:Date.now()+25_000},requestedBy:'waiter-phone',timeoutMs:25_000});
  if(!out.ok)return reply.code(out.timedOut?504:502).send({error:out.timedOut?'Kassa vaxtında cavab vermədi.':out.error||'Kassa sorğunu qəbul etmədi.'});
  const r=out.result;if(!r||typeof r.status!=='number'||typeof r.z!=='string')return reply.code(502).send({error:'Kassanın cavabı düzgün deyil.'});
  return{status:r.status,z:r.z};
 });
}
