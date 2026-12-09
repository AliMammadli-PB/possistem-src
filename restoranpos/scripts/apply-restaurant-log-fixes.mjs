import fs from 'node:fs';

/*
 * Fixes from the Yanar Dönər production logs (2026-11-23 .. 2026-12-09, 1.10.35 .. 1.10.60).
 *
 * - Owner live sync ran every 5 s as whoever was signed in on the till: a waiter got
 *   E_FORBIDDEN on reports.dashboard/salesSummary (5723 of 5769), nobody signed in got
 *   E_UNAUTHORIZED, and the owner's site showed no sales meanwhile. Its reads now go
 *   as the till's administrator, like the inventory and portal sync already do; the
 *   core still checks that role's permissions.
 * - Waiter phones stopped (316 E_WAITER_PHONE, 153 in one burst) when the website
 *   login on the till expired: the relay compared against the tenant login only.
 *   The till's license names the same customer and is used when that login is gone.
 *   command_finished now carries the error text, not only its code.
 * - All 28 "unsigned" commands had run ~0.5 s earlier: the fast poll and the sync
 *   poll fetched the same signed command, the replay guard refused the second copy
 *   and reported it as a bad signature. A copy already run is skipped quietly; the
 *   signature, device and expiry checks are unchanged.
 * - EADDRINUSE on 43180: a second program start lost the single-instance lock but
 *   app.quit() still let it reach app_ready and open the LAN server. The losing
 *   instance now stops before any start-up work; the server retries a busy port with
 *   backoff and is closed on quit.
 * - Live sync backs off (5 s .. 2 min) while the server or network is down and logs
 *   the 1st, 2nd, 4th, 8th ... failure instead of every 5 s.
 * - request_timeout carries timeoutMs, queue sizes and what the core was busy with.
 * - license_refreshed (21112 lines, one per ~15 s heartbeat) is info only when the
 *   expiry moves by more than an hour.
 */
const marker = '/* POS_LOG_FIXES_1061 */';
const url = new URL('../index.js', import.meta.url);
let source = fs.readFileSync(url, 'utf8');

function replaceOnce(from, to) {
  const parts = source.split(from);
  if (parts.length !== 2) throw new Error(`Unexpected main bundle (${parts.length - 1}x): ${from.slice(0, 90)}`);
  source = parts[0] + to + parts[1];
}

function replaceAll(from, to, expected) {
  const parts = source.split(from);
  if (parts.length - 1 !== expected) throw new Error(`Unexpected main bundle (${parts.length - 1}x, want ${expected}): ${from.slice(0, 90)}`);
  source = parts.join(to);
}

/** Replaces `await b(` with `await _psSyncB(` inside one top-level function. */
function scopeReads(name) {
  const start = source.indexOf(`async function ${name}(`);
  const end = source.indexOf('function ', start + 20);
  if (start < 0 || end < 0) throw new Error(`Unexpected main bundle: no ${name}()`);
  const body = source.slice(start, end);
  if (!body.includes('await b(')) throw new Error(`Unexpected main bundle: ${name}() has no core reads`);
  source = source.slice(0, start) + body.split('await b(').join('await _psSyncB(') + source.slice(end);
}

if (!source.includes(marker)) {
  // ---- owner live sync reads as the till's administrator
  scopeReads('xs');
  scopeReads('tt');
  scopeReads('gt');
  replaceAll('(await b("settings.getAll",{})).data?.settings?.["license.controlUrl"]',
    '(await _psSyncB("settings.getAll",{})).data?.settings?.["license.controlUrl"]', 2);
  replaceOnce('async function xs(e){',
    `${marker}async function _psSyncB(m,p={},t=8e3){if(!et||globalThis.__psLanRoute||await _psBillingDenied(m,p))return b(m,p,t);const a=await _psPortalActor().catch(()=>null);return a?et.invoke(m,p,{timeoutMs:t,actor:{userId:a.id}}):b(m,p,t)}async function xs(e){`);

  // ---- live sync backoff and deduplicated failure log
  replaceOnce('async function nt(){if(!je){', 'const _psSyncWait={until:0,n:0,fail(){this.n++;this.until=Date.now()+Math.min(12e4,5e3*2**Math.min(this.n-1,5));return(this.n&this.n-1)===0},ok(){this.n&&v.info("live_sync_recovered",{failures:this.n});this.n=0;this.until=0}};async function nt(){if(!je&&Date.now()>=_psSyncWait.until){');
  replaceOnce('v.warn("live_sync_failed",{error:i.error,status:i.status}),',
    '_psSyncWait.fail()&&v.warn("live_sync_failed",{error:i.error,status:i.status,failures:_psSyncWait.n,retryInMs:_psSyncWait.until-Date.now()}),');
  replaceOnce('ie=!1,X=null,sn=Date.now(),', 'ie=!1,X=null,sn=Date.now(),_psSyncWait.ok(),');

  // ---- waiter phones survive an expired website login
  // (the license-customer fallback itself lives in apply-restaurant-waiter-phones-1124.mjs,
  //  which rewrites _psPhonesCloud on every assembly)
  replaceOnce('Se.info("command_finished",{id:n.id,command:n.command,ok:s.ok,errorCode:s.errorCode})',
    'Se.info("command_finished",{id:n.id,command:n.command,ok:s.ok,errorCode:s.errorCode,error:s.ok?void 0:String(s.error||"").slice(0,200)})');

  // ---- a signed command delivered twice is skipped, not reported as unsigned
  replaceOnce('||_psSeenCommands.has(p.id))return null;_psSeenCommands.add(p.id);',
    ')return null;if(_psSeenCommands.has(p.id))return{seen:!0};_psSeenCommands.add(p.id);');
  replaceAll('const ok=_psVerifyCommand(cmd,e);',
    'const ok=_psVerifyCommand(cmd,e);if(ok&&ok.seen){v.debug("command_duplicate_skipped",{id:cmd.id});continue}', 2);

  // ---- one program, one LAN server
  replaceOnce('c.app.requestSingleInstanceLock()||c.app.quit();',
    'c.app.requestSingleInstanceLock()||(globalThis.__psSecondInstance=!0,c.app.quit());');
  replaceOnce('c.app.whenReady().then(()=>{if(process.platform==="win32")c.app.setAppUserModelId(',
    'c.app.whenReady().then(()=>{if(globalThis.__psSecondInstance)return;if(process.platform==="win32")c.app.setAppUserModelId(');
  replaceOnce('function _psLanStart(){if(_psLan.server)return;', 'function _psLanStart(){if(_psLan.server||globalThis.__psSecondInstance)return;');
  replaceOnce('srv.on("error",err=>{v.warn("lan_server_error",{message:err instanceof Error?err.message:String(err)});_psLan.server=null});',
    'srv.on("error",err=>{const busy=err&&err.code==="EADDRINUSE"&&(_psLanRetries=(_psLanRetries||0)+1)<=5;v.warn("lan_server_error",{message:err instanceof Error?err.message:String(err),code:err&&err.code,retryInMs:busy?2e3*2**(_psLanRetries-1):void 0});if(_psLan.server===srv)_psLan.server=null;busy&&setTimeout(()=>_psLanStart(),2e3*2**(_psLanRetries-1)).unref()});srv.on("listening",()=>{_psLanRetries=0});');
  replaceOnce('function _psLanStop(){', 'var _psLanRetries=0;c.app.once?.("will-quit",()=>{try{_psLanStop()}catch{}});function _psLanStop(){');

  // ---- timeouts say what they waited for
  replaceOnce('w.warn("request_timeout",{requestId:t.requestId,method:t.method})',
    'w.warn("request_timeout",{requestId:t.requestId,method:t.method,timeoutMs:s,pending:this.pending.size,queued:this.queue.length,coreBusy:this.busy?.method,coreBusyMs:this.busy?.ms})');

  // ---- one license line per real change, not per heartbeat
  replaceOnce('r.success?D.info("license_refreshed",{expiresAt:u.payload.expiresAt})',
    'r.success?D[Math.abs(u.payload.expiresAt-p)>36e5?"info":"debug"]("license_refreshed",{expiresAt:u.payload.expiresAt})');

  fs.writeFileSync(url, source);
}

/*
 * Kitchen ticket not printed (1.10.62). Yanar Dönər's kitchen printer dropped off the Wi-Fi;
 * the till said "sent", nothing printed, the waiter sent the dish again, and when the
 * printer came back both tickets printed: the kitchen made it twice. After "send" the
 * till now watches this round's kitchen tickets and keeps a red warning up while one is
 * waiting for its printer (the core also marks such a ticket "GECİKMİŞ ÇEK" on paper).
 */
const rmarker = '/* POS_KITCHEN_PRINT_WARN_1062 */';
const rurl = new URL('../index-DAmHwBc4.js', import.meta.url);
let renderer = fs.readFileSync(rurl, 'utf8');
if (!renderer.includes(rmarker)) {
  const once = (from, to) => {
    const parts = renderer.split(from);
    if (parts.length !== 2) throw new Error(`Unexpected renderer (${parts.length - 1}x): ${from.slice(0, 90)}`);
    renderer = parts[0] + to + parts[1];
  };
  once('function toast(message, tone = "info") {', `${rmarker}
async function psWatchKitchen(orderId, since) {
  const stuckText = psText("Mətbəx çeki ÇAP OLUNMADI: printer əlçatmazdır. Sifariş qeydə alınıb, YENİDƏN GÖNDƏRMƏYİN — printer qoşulanda çek özü çıxacaq.");
  let warned = false;
  for (let waited = 0; waited < 90000; waited += 3000) {
    await new Promise((r) => setTimeout(r, 3000));
    const res = await window.pos.print.jobs({ limit: 40 }).catch(() => null);
    if (!res?.success) return;
    const mine = (res.data?.jobs ?? []).filter((j) => j.orderId === orderId && j.kind === "kitchen_ticket" && j.createdAt >= since - 5000);
    if (!mine.length) return;
    if (mine.every((j) => j.status === "completed")) {
      if (warned) toast(psText("Mətbəx çeki çap olundu."), "success");
      return;
    }
    if (mine.some((j) => j.status === "retrying" || j.status === "failed")) {
      warned = true;
      toast(stuckText, "danger");
    }
  }
}
function toast(message, tone = "info") {`);
  once(`    const res = await window.pos.orders.submit(order.id, {
      idempotencyKey: ensureSubmitKey(order.id)
    });`, `    const psSentAt = Date.now();
    const res = await window.pos.orders.submit(order.id, {
      idempotencyKey: ensureSubmitKey(order.id)
    });`);
  once(`    rotateSubmitKey(order.id);
    toast(t.order.sent, "success");`, `    rotateSubmitKey(order.id);
    toast(t.order.sent, "success");
    void psWatchKitchen(order.id, psSentAt);`);
  fs.writeFileSync(rurl, renderer);
}
