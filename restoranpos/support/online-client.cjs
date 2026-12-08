'use strict';
// Main process only. Tokens never reach the renderer or conversation payload.
// The special-code grant lasts until the admin changes or disables the code. It belongs to this
// till + staff member and survives PIN logins and restarts (saved only when OS encryption is available).
function createGrantStore(){
 let electron=null;const fs=require('node:fs'),path=require('node:path');
 const file=key=>{electron??=require('electron');return path.join(electron.app.getPath('userData'),'assistant-access',key+'.json');};
 const crypt=()=>{electron??=require('electron');return electron.safeStorage?.isEncryptionAvailable?.()?electron.safeStorage:null;};
 return{
  load(key){try{const c=crypt();if(!c)return null;const g=JSON.parse(c.decryptString(Buffer.from(fs.readFileSync(file(key),'utf8'),'base64')));return typeof g.token==='string'&&Number.isSafeInteger(g.expiresAt)?g:null;}catch{return null;}},
  save(key,g){try{const c=crypt();if(!c)return;fs.mkdirSync(path.dirname(file(key)),{recursive:true,mode:0o700});fs.writeFileSync(file(key),c.encryptString(JSON.stringify({token:g.token,expiresAt:g.expiresAt})).toString('base64'),{mode:0o600});}catch{/* memory only */}},
  clear(key){try{fs.unlinkSync(file(key));}catch{/* nothing saved */}},
 };
}
function createAssistantClient({credentials,fetchImpl=fetch,historyStore,runReports,grantStore}){
 const clean=c=>JSON.stringify([c.customerId,c.deviceId,c.actorId,c.loginAt,[...(c.permissions||[])].sort()]);
 const crypto=require('node:crypto'),grantKey=c=>crypto.createHash('sha256').update(JSON.stringify(['assistant-access',c.customerId,c.deviceId,c.actorId])).digest('hex');
 let grant=null;
 const grantFor=key=>{if(grant?.key!==key){grantStore??=createGrantStore();const saved=grantStore.load(key);grant=saved?{...saved,key}:null;}return grant&&grant.expiresAt>Date.now()?grant:null;};
 const dropGrant=key=>{if(grant?.key===key)grant=null;grantStore?.clear(key);};
 const accessDenied=(message='Bu əməliyyat üçün xüsusi icazə lazımdır. Çatda “/rules kod” yazın.')=>Object.assign(Error(message),{code:'E_ACCESS_DENIED'});
 async function requestAccess(action,payload,before,scope){
  const key=grantKey(before);
  if(action==='access:lock'){dropGrant(key);return {};}
  if(action==='access:status')return {expiresAt:grantFor(key)?.expiresAt||0};
  const unlock=action==='access:unlock';
  if(!unlock&&!['access:check','access:reports'].includes(action))throw accessDenied();
  // access:check names the action, so the server can apply the admin's rule even without a code (free / off).
  const task=action==='access:check'&&typeof payload.task==='string'&&/^[A-Za-z]{1,40}$/.test(payload.task)?payload.task:null;
  const startGrant=unlock?null:grantFor(key),live=!!startGrant;
  if(!unlock&&!live&&!task)throw accessDenied();
  const body=unlock?{code:payload.code}:{...(live?{token:grant.token}:{}),...(task?{action:task}:{})};
  const base=new URL(before.baseUrl);
  if(base.protocol!=='https:'||base.hostname!=='possistem.az')throw accessDenied();
  const response=await fetchImpl(base.href.replace(/\/$/,'')+'/customer/assistant/v1/access/'+(unlock?'unlock':'check'),{
   method:'POST',redirect:'error',headers:{authorization:'Bearer '+before.token,'content-type':'application/json',
    'x-pos-device':before.deviceId,'x-pos-actor':before.actorId},body:JSON.stringify(body),signal:AbortSignal.timeout(10000),
  });
  if(clean(await credentials())!==scope)throw accessDenied();
  const data=await response.json().catch(()=>({}));
  if(data.code==='ACTION_OFF')throw accessDenied(typeof data.error==='string'?data.error.slice(0,200):'Bu əməliyyat bağlanıb.');
  if(!response.ok){if(unlock)throw accessDenied('Xüsusi kod yanlışdır və ya bu restoran üçün qurulmayıb.');if(startGrant&&grant===startGrant)dropGrant(key);throw accessDenied();}
  if(unlock){
   if(typeof data.token!=='string'||!Number.isSafeInteger(data.expiresAt))throw accessDenied();
   grant={token:data.token,expiresAt:data.expiresAt,key};grantStore??=createGrantStore();grantStore.save(key,grant);
   return{expiresAt:data.expiresAt};
  }
  if((startGrant&&grant!==startGrant)||data.active!==true)throw accessDenied();
  if(action==='access:check')return {active:true};
  if(!before.permissions?.includes('database.maintainLocal')||
   !['previewReports','previewCurrentX','delete'].includes(payload.request?.action)||!runReports)throw accessDenied();
  return runReports(payload.request,before);
 }
 async function request(payload){
  const before=await credentials();if(!before?.token||!before.actorId)throw Error('Köməkçi üçün hesabınıza və PIN ilə daxil olun.');
  const scope=clean(before),action=String(payload?.action||'');
  if(action.startsWith('access:'))return requestAccess(action,payload,before,scope);
  if(['history:load','history:save','history:clear'].includes(action)){const {scopeOf,createHistoryStore}=require('./history-store.cjs'),key=scopeOf(before);if(payload.scope&&payload.scope!==key)throw Error('Hesab dəyişib. Söhbət saxlanmadı.');if(!historyStore){const electron=require('electron');historyStore=createHistoryStore({directory:electron.app.getPath('userData'),safeStorage:electron.safeStorage});}if(clean(await credentials())!==scope)throw Error('Hesab dəyişib.');return{scope:key,record:action==='history:load'?historyStore.load(key):action==='history:clear'?historyStore.clear(key,payload.generation):historyStore.save(key,payload.record)};}
  const paths={create:'sessions',message:'message',result:'result',report:'report'};
  if(!Object.hasOwn(paths,action))throw Error('Dəstəklənməyən köməkçi sorğusu.');
  const body=action==='create'?{protocol:1,surface:'restaurant',language:payload.language||'az',deviceId:before.deviceId,actorId:before.actorId,permissions:before.permissions||[],tools:payload.tools||[]}:
   action==='message'?{sessionId:payload.sessionId,secret:payload.secret,requestId:payload.requestId,text:payload.text}:
   action==='report'?{chatKey:payload.chatKey,language:payload.language||'az',comment:payload.comment||'',transcript:payload.transcript}:
   {sessionId:payload.sessionId,secret:payload.secret,requestId:payload.requestId,taskId:payload.taskId,outcome:payload.outcome};
  const base=new URL(before.baseUrl);if(base.protocol!=='https:'||base.hostname!=='possistem.az')throw Error('Köməkçi server ünvanı uyğun deyil.');
  const url=base.href.replace(/\/$/,'')+'/customer/assistant/v1/'+paths[action];
  // The assistant is online only: no network means no answer and no command, never a local fallback.
  let response;try{response=await fetchImpl(url,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+before.token,'content-type':'application/json','x-pos-device':before.deviceId,'x-pos-actor':before.actorId},body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});}catch(error){if(['TypeError','AbortError','TimeoutError'].includes(error?.name))throw Error('Köməkçi serverinə (possistem.az) qoşulmaq alınmadı'+(error?.cause?.code?' ('+String(error.cause.code).slice(0,40)+')':error?.name==='TimeoutError'?' (25 saniyə cavab gəlmədi)':'')+'. Köməkçi yalnız serverlə əlaqə olanda işləyir; bir az sonra yenidən yoxlayın.');throw error;}
  if(clean(await credentials())!==scope)throw Error('Hesab və ya icazələr dəyişib. Yeni söhbət başladın.');
  const data=await response.json();if(!response.ok)throw Error(data.error||'Serverlə əlaqə yoxdur. Yenidən yoxlayın.');return data;
 }
 return{request};
}
module.exports={createAssistantClient};
