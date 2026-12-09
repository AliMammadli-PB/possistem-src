// Waiter phones (Android "POSSİSTEM Ofisiant", az.possistem.waiter) on the till's LAN port.
// - main: waiter/phones.cjs answers phone-key-signed /rpc + /events before the PC terminal check;
//   the LAN server also runs on a single till (not only a marked host) once phones are switched on;
//   core events and the QR inbox feed the phone notifications; "waiter.phones" IPC for the settings page.
// - renderer: Parametrlər → Ofisiant telefonları (APK QR + pairing QR).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), MARK = '/* POS_WAITER_PHONES_1124 */';
const once = (s, a, b, label) => { if (s.split(a).length !== 2) throw Error('waiter-phones anchor missing or repeated: ' + label); return s.replace(a, b); };

// The Nayuki QR generator, as CommonJS for the main process.
const qrLib = fs.readFileSync(path.join(root, 'scripts/lib/ps-qr.mjs'), 'utf8').replaceAll('export function ', 'function ').replace(/export \{[^}]+\};\n?/g, '');
fs.mkdirSync(path.join(root, 'out/main'), { recursive: true });
fs.writeFileSync(path.join(root, 'out/main/ps-qr.cjs'), qrLib + '\nmodule.exports={psQrDataUrl};\n');
fs.copyFileSync(path.join(root, 'waiter/phones.cjs'), path.join(root, 'out/main/waiter-phones.cjs'));
// Köməkçi on the phone: the till runs the chat's own conversation + tools (bundled for the main process) as the phone's employee.
fs.copyFileSync(path.join(root, 'waiter/phone-assistant.cjs'), path.join(root, 'out/main/waiter-phone-assistant.cjs'));
(await import('esbuild')).buildSync({ entryPoints: [path.join(root, 'support/online.mjs')], bundle: true, platform: 'node', format: 'cjs', target: 'node20', outfile: path.join(root, 'out/main/waiter-assistant-tools.cjs'), logLevel: 'error' });

let main = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
// Each step stands on its own: other patches rewrite parts of index.js on re-assembly.
const step = (has, find, repl, label) => { if (!main.includes(has)) main = once(main, find, repl, label); };
step('_psPhonesGet().serve(', 'req.on("end",async()=>{try{if(!_psLan.host||!_psLanVerify(', 'req.on("end",async()=>{try{if(_psPhonesGet().serve(req,res,body))return;if(!_psLan.host||!_psLanVerify(', 'LAN request');
step('_psPhonesGet().enabled()))_psLanStart()', 'if(_psLan.host)_psLanStart();else _psLanStop();const terminal=!_psLan.host&&!!_psLan.hostAddress&&!!_psLan.key;',
  'const terminal=!_psLan.host&&!!_psLan.hostAddress&&!!_psLan.key;if(_psLan.host||(!terminal&&_psPhonesGet().enabled()))_psLanStart();else _psLanStop();', 'LAN start');
step('_psPhonesGet().onCore(r)', 'e.on("event",r=>{try{_psLanOnEvent(r)}catch{}})', 'e.on("event",r=>{try{_psLanOnEvent(r)}catch{}try{_psPhonesGet().onCore(r)}catch{}})', 'core events');
step('"waiter.phones":{auth', 'Cn={', 'Cn={"waiter.phones":{auth:!0,perm:"settings.manage",timeout:2e4,idempotent:!1},', 'method registry');
const HELPER = `
${MARK}
var _psPhones=null;
var PS_WAITER_APK="https://possistem.az/downloads/android/waiter/";
function _psPhonesCore(method,payload,o){const core=globalThis.__psCore;return core?core.invoke(method,payload,{...o,lanLocal:true}):Promise.resolve(d("E_CORE_DOWN","Kassa nüvəsi hazır deyil",!0))}
function _psPhonesAssistant(){try{return require("./waiter-phone-assistant.cjs").createPhoneAssistant({preloadFile:gn(),tools:()=>require("./waiter-assistant-tools.cjs"),invoke:_psPhonesCore,
 transportFor:({userId,perms})=>{const c=require("./assistant-online.cjs").createAssistantClient({credentials:async()=>{const tenant=ft(),device=await J();if(!tenant||!device||tenant.customerId!==device.customerId)throw Error("Köməkçi üçün kassa possistem.az hesabına qoşulmalıdır.");return{token:tenant.token,baseUrl:device.baseUrl,customerId:tenant.customerId,deviceId:device.deviceId,actorId:userId,permissions:perms}}});
  return async p=>{try{return{success:!0,data:await c.request(p)}}catch(e){return{success:!1,error:{message:e.message||"Köməkçi serveri əlçatan deyil."}}}}}})}catch(e){v.warn("phones_assistant_off",{message:e.message});return null}}
function _psPhonesGet(){if(!_psPhones){_psPhones=require("./waiter-phones.cjs")({file:m.join(Wt(),"waiter-phones.json"),invoke:_psPhonesCore,assistant:_psPhonesAssistant(),verifyPlatformPin:async pin=>{const access=await _psSubscriptionAccess();return access.loginAllowed?_psPlatformAuth().verifyPhonePin(pin):d("E_PLATFORM_PIN_UNAVAILABLE","Kassada POSSİSTEM girişi əlçatan deyil.")},log:(e,message)=>v.warn(e,{message})});globalThis.__psPhones=_psPhones}return _psPhones}
async function _psPhonesConfig(t){try{const ok=await b("qr.access",{manage:true});if(!ok?.success)return ok;if(globalThis.__psLanRoute)return y({terminal:true});const phones=_psPhonesGet(),action=["get","enable","disable","rotate","staff","unstaff","firewall"].includes(t?.action)?t.action:"get";
if(action==="firewall")await _psPhonesFirewall(true);
let name="";try{const s=await b("settings.getAll",{});name=String((s?.data?.settings||s?.data||{})["restaurant.name"]||"")}catch{}
const users=await b("auth.listUsers",{}),floor=await b("tables.list",{});if(!users?.success)return users;
const waiters=(users.data.users||[]).filter(u=>u.id!=="possistem-admin"&&u.active!==0&&u.active!==!1).map(u=>({id:u.id,fullName:u.fullName,code:u.code,color:u.color,role:u.role||u.roleName||""}));
const tables=(floor?.data?.tables||[]).filter(x=>x.areaId!=="area-delivery"&&x.areaId!=="area-takeaway"&&!x.mergedIntoId).map(x=>({id:x.id,label:x.label,areaName:x.areaName}));
const addresses=_psLanAddresses();let out;try{out=phones.config(action==="firewall"?"get":action,{name,addresses,waiters,staff:t?.staff,userId:t?.userId,cloud:await _psPhonesCloud()})}catch(error){return d("E_VALIDATION",error.message)}
if(action==="enable"||action==="disable"||action==="rotate"){_psLanApply({station:_psLan.station,lanHost:_psLan.host,hostAddress:_psLan.hostAddress,lanKey:_psLan.key},false)}
const qr=require("./ps-qr.cjs");let apkUrl=PS_WAITER_APK;try{const r=await fetch(PS_WAITER_APK+"latest.json",{signal:AbortSignal.timeout(5e3)});if(r.ok){const j=await r.json();if(typeof j.apkUrl==="string"&&j.apkUrl.startsWith(PS_WAITER_APK))apkUrl=j.apkUrl}}catch{}
return y({...out,pairing:void 0,waiters,tables,addresses,firewall:await _psPhonesFirewall(false),pairingQr:out.pairing?qr.psQrDataUrl(out.pairing):"",apkUrl,apkQr:qr.psQrDataUrl(apkUrl)})}catch(error){return d("E_INTERNAL",error instanceof Error?error.message:String(error))}}
async function _psPhonesCloud(){try{const tenant=ft(),device=await J();const customerId=tenant?.customerId||device?.customerId;return customerId&&device?.deviceId?{customerId,deviceId:device.deviceId}:null}catch{return null}}
/* Phones reach port 43180; a shop network is often "Public" in Windows, so the rule is for every profile (calls are signed). */
const _psPhonesRule="possistem Ofisiant";
function _psPhonesRuleOk(){if(process.platform!=="win32")return Promise.resolve(!0);return new Promise(r=>require("node:child_process").execFile("netsh.exe",["advfirewall","firewall","show","rule","name="+_psPhonesRule],{windowsHide:!0},x=>r(!x)))}
async function _psPhonesFirewall(fix){if(await _psPhonesRuleOk())return!0;if(!fix)return!1;const args=('advfirewall firewall add rule name="'+_psPhonesRule+'" dir=in action=allow protocol=TCP localport=43180 profile=any').replace(/'/g,"''");await new Promise(r=>require("node:child_process").execFile("powershell.exe",["-NoProfile","-NonInteractive","-Command","Start-Process -FilePath netsh.exe -ArgumentList '"+args+"' -Verb RunAs -Wait -WindowStyle Hidden"],{windowsHide:!0},()=>r()));return _psPhonesRuleOk()}
/* "waiter.phone": a phone off the Wi-Fi, carried by possistem.az. The till checks the phone's own signature in relay(). */
async function _psPhonesRelay(cmd,args){try{const ids=await _psPhonesCloud();if(globalThis.__psLanRoute||!ids||args.customerId!==ids.customerId||args.deviceId!==ids.deviceId)throw Error("Kassa uyğun deyil.");if(!(Number(args.cloudExpiresAt)>Date.now()))throw Error("Sorğunun vaxtı bitib.");if(!_psPhonesGet().enabled())throw Error("Ofisiant telefonları bu kassada söndürülüb.");return{commandId:cmd.id,ok:!0,result:await _psPhonesGet().relay(args)}}catch(e){return{commandId:cmd.id,ok:!1,error:e.message||"Telefon sorğusu alınmadı",errorCode:"E_WAITER_PHONE"}}}
c.app.whenReady().then(()=>{if(!_psLan.server&&!globalThis.__psLanRoute&&_psPhonesGet().enabled())_psLanStart()}).catch(()=>{});
/* END_POS_WAITER_PHONES_MAIN */
`;
const IS = 'async function Is(e,t){';
if (main.includes(MARK)) { // re-run: swap the helper block for this version
  const start = main.indexOf('\n' + MARK + '\nvar _psPhones=null;'), end = main.indexOf(IS, start);
  if (start < 0 || end < 0) throw Error('waiter-phones main block boundary missing');
  main = main.slice(0, start) + HELPER + main.slice(end);
} else main = once(main, IS, HELPER + IS, 'IPC');
step('if(e==="waiter.phones")return _psPhonesConfig(t);', IS, IS + 'if(e==="waiter.phones")return _psPhonesConfig(t);', 'IPC dispatch');
step('case"waiter.phone":return _psPhonesRelay(e,t);', 'case"waiter.portal":return _psWaiterCommand(e,t);', 'case"waiter.phone":return _psPhonesRelay(e,t);case"waiter.portal":return _psWaiterCommand(e,t);', 'relay command');
fs.writeFileSync(path.join(root, 'index.js'), main);

const preloadFile = path.join(root, 'out/preload/index.js'); let preload = fs.readFileSync(preloadFile, 'utf8');
if (!preload.includes(MARK)) { preload += `\n${MARK}\nelectron.contextBridge.exposeInMainWorld("possistemPhones",{call:(payload)=>electron.ipcRenderer.invoke(IPC.invoke,{method:"waiter.phones",payload:payload||{},options:{timeoutMs:20000}})});\n`; fs.writeFileSync(preloadFile, preload); }

const bundleFile = path.join(root, 'index-DAmHwBc4.js'); let r = fs.readFileSync(bundleFile, 'utf8');
const component = fs.readFileSync(path.join(root, 'waiter/admin.js'), 'utf8') + 'const PsPhoneIcon = createLucideIcon("smartphone", [["rect", { width: "14", height: "20", x: "5", y: "2", rx: "2", ry: "2", key: "1yt0o3" }], ["path", { d: "M12 18h.01", key: "mhygvu" }]]);\n';
const END = '/* END_POS_WAITER_PHONES_1124 */';
// Drop every earlier copy (apply-restaurant-qr-orders rewrites the text before settingsSections on
// re-assembly, so the component lives before PaymentPage and entries are de-duplicated here).
for (let at; (at = r.indexOf(MARK)) >= 0;) { const end = r.indexOf(END, at); if (end < 0) throw Error('waiter-phones component end marker missing'); r = r.slice(0, at) + r.slice(end + END.length); }
const ENTRY = '...(!window.__psMarketMode?[{id:"waiter-phones",label:psAdminText("Personal telefonları","Personel telefonları","Staff phones"),hint:psAdminText("Android tətbiqi və bildirişlər","Android uygulaması","Android app and alerts"),icon:PsPhoneIcon,tone:"blue"}]:[]),\n    ';
const PANE = '      settingsSection === "waiter-phones" && jsxRuntimeExports.jsx(PsWaiterPhones, {}),\n';
r = r.split(ENTRY).join('').split(PANE).join('');
r = once(r, 'function PaymentPage(){', component + END + '\nfunction PaymentPage(){', 'component');
r = once(r, '...(!window.__psMarketMode?[{id:"qr-orders",', ENTRY + '...(!window.__psMarketMode?[{id:"qr-orders",', 'settings entry');
r = once(r, '      settingsSection === "qr-orders" && jsxRuntimeExports.jsx(PsQrSettings, {}),', PANE + '      settingsSection === "qr-orders" && jsxRuntimeExports.jsx(PsQrSettings, {}),', 'settings pane');
fs.writeFileSync(bundleFile, r);

const cssFile = path.join(root, 'possistem-system.css'); let css = fs.readFileSync(cssFile, 'utf8'), CSS_END = '/* END_POS_WAITER_PHONES_1124 */';
if (css.includes(MARK)) { const st = css.indexOf('\n' + MARK), en = css.indexOf(CSS_END, st); css = css.slice(0, st) + (en > st ? css.slice(en + CSS_END.length) : ''); }
css += `\n${MARK}
.ps-phones-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}
.ps-phones-step,.ps-phones-staff{padding:20px;background:#f5f8fd;border:1px solid #d9e4f2;border-radius:12px}
.ps-phones-step h3,.ps-phones-staff-list>h3{margin:0 0 4px;font-size:16px}
.ps-phones-qr{margin:8px 0;display:grid;justify-items:start;gap:6px}
.ps-phones-qr img{width:200px;height:200px;background:#fff;border-radius:10px;border:1px solid #d9e4f2;padding:6px}
.ps-phones-qr figcaption,.ps-phones-url,.ps-phones-muted{font-size:12px;color:#5b708b}
.ps-phones-url{word-break:break-all;margin:4px 0}
.ps-phones-code{display:grid;gap:2px;margin:4px 0 10px;max-width:340px}
.ps-phones-code>span{font-size:12px;color:#5b708b}
.ps-phones-code strong{font:800 34px/1.15 Manrope,system-ui,sans-serif;letter-spacing:.12em;color:#253c77;font-variant-numeric:tabular-nums}
.ps-phones-code small{font-size:12px;color:#5b708b;line-height:1.4}
.ps-phones-staff-list{margin-top:24px;display:grid;gap:14px}
.ps-phones-staff header{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.ps-phones-staff header strong{font-size:16px;flex:1}
.ps-phones-avatar{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:800;font-size:13px}
.ps-phones-cred{display:flex;flex-wrap:wrap;align-items:end;gap:12px}
.ps-phones-cred .ps-qr-field{flex:0 1 240px}
.ps-phones-pin{letter-spacing:.35em;font-variant-numeric:tabular-nums;font-weight:700}
.ps-phones-random{min-height:44px;padding:0 16px;border:1px solid #cbd8e7;border-radius:8px;background:#fff;color:#253c77;font:inherit;font-weight:600}
.ps-phones-fw{display:grid;gap:10px;justify-items:start}
.ps-phones-fw p{margin:0}
.ps-phones-cred input{min-height:44px;border:1px solid #cbd8e7;border-radius:8px;padding:0 12px;font:inherit;font-size:15px;background:#fff}
.ps-phones-tables{margin-top:14px;display:grid;gap:8px;font-size:14px}
.ps-phones-area{display:grid;grid-template-columns:110px 1fr;gap:10px;align-items:start}
.ps-phones-area>span{font-size:12px;font-weight:700;color:#5b708b;padding-top:12px}
.ps-phones-area>div{display:flex;flex-wrap:wrap;gap:6px}
.ps-phones-table{min-width:72px;min-height:44px;padding:0 12px;border-radius:8px;border:1px solid #cbd8e7;background:#fff;color:#17304f;font:inherit;font-size:14px;font-weight:650;cursor:pointer}
.ps-phones-table.is-taken{border-style:dashed;color:#5b708b}
.ps-phones-table.is-on{background:#253c77;border-color:#253c77;color:#fff;border-style:solid}
.ps-phones-pay{display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-size:14px;cursor:pointer}
.ps-phones-pay input{width:20px;height:20px;margin-top:2px;accent-color:#253c77}
.ps-phones-pay small{display:block;font-size:12px;color:#5b708b}
.ps-phones-role{display:block;font-size:12px;font-weight:600;color:#5b708b}
.ps-phones-journal{width:100%;border-collapse:collapse;font-size:13px;background:#fff;border:1px solid #d9e4f2;border-radius:12px;overflow:hidden}
.ps-phones-journal th,.ps-phones-journal td{text-align:left;padding:10px 12px;border-bottom:1px solid #e6edf6;vertical-align:top}
.ps-phones-journal th{font-size:12px;color:#5b708b;font-weight:700;background:#f5f8fd}
.ps-phones-journal tr.is-bad td{color:#b42318}
${CSS_END}
`;
fs.writeFileSync(cssFile, css);
console.log('Waiter phones: LAN phone key, settings page, notifications feed');
