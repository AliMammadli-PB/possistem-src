#!/usr/bin/env node
// NBA e-kassa token + NBA bank terminal: main registration, card-payment wrapper, settings pane, preload bridge.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const replaceOnce = (s, a, b) => { if (s.split(a).length !== 2) throw Error('NBA integration anchor missing or repeated: ' + a.slice(0, 70)); return s.replace(a, () => b); };
const marker = '/* POSSISTEM_NBA_v1 */';

const mainFile = path.join(root, 'index.js'); let main = fs.readFileSync(mainFile, 'utf8');
if (!main.includes(marker)) {
  main = marker + '\n' + replaceOnce(main, '"use strict";let _psSunmi;', '"use strict";let _psSunmi,_psNba;');
  // Both e-kassa providers share the core's outbox switch: whichever is enabled owns it.
  main = replaceOnce(main, 'setLocalCopy:async(suppress,cfg)=>{for(', 'setLocalCopy:async(suppress,cfg)=>{if(!cfg.enabled&&_psNba?.enabled())return;for(');
  main = replaceOnce(main, ',Qs(A),ur(A)', `,_psNba=require("./nba/electron.cjs").registerNba({ipcMain:c.ipcMain,app:c.app,safeStorage:c.safeStorage,assertTrusted:event=>{if(!U(event))throw Error("Untrusted IPC sender")},actor:()=>{const user=ce();if(!user?.userId)throw Error("Giriş tələb olunur");return user},invoke:(method,payload)=>A.invoke(method,payload,{timeoutMs:8000}),getDbPath:()=>Me(),setLocalCopy:async(suppress,cfg)=>{if(!cfg.enabled&&_psSunmi?.service.get().enabled)return;for(const [key,value]of [["sunmi.suppressLocalReceipt",suppress?"1":"0"],["sunmi.activatedAt",String(cfg.enabled?cfg.activatedAt||0:0)]]){const result=await A.invoke("settings.set",{key,value});if(!result.success)throw Error(result.error?.message||"NBA ayarı saxlanmadı")}}}),Qs(A),ur(A)`);
  main = replaceOnce(main, 'C=await e.invoke(s,r??{},{idempotencyKey:P,timeoutMs:l});', 'C=await(_psNba?_psNba.around(s,r??{},P,x=>e.invoke(s,x,{idempotencyKey:P,timeoutMs:l})):e.invoke(s,r??{},{idempotencyKey:P,timeoutMs:l}));');
  main = replaceOnce(main, 'void _psSunmi?.process().catch(()=>{});', 'void _psSunmi?.process().catch(()=>{});if(C.success&&_psNba?.enabled())void _psNba.process().catch(()=>{});');
  fs.writeFileSync(mainFile, main);
}

const rendererFile = path.join(root, 'index-DAmHwBc4.js'); let renderer = fs.readFileSync(rendererFile, 'utf8');
if (!renderer.includes(marker)) {
  const needle = 'settingsSection === "sunmi" && jsxRuntimeExports.jsx("div", {"data-sunmi-settings":""}),';
  renderer = marker + '\n' + replaceOnce(renderer, needle, needle + '\n      settingsSection === "sunmi" && jsxRuntimeExports.jsx("div", {"data-nba-settings":""}),');
  fs.writeFileSync(rendererFile, renderer);
}

const preload = path.join(root, 'out/preload/index.js'); let pre = fs.readFileSync(preload, 'utf8');
if (!pre.includes(marker)) {
  pre += '\n' + marker + '\nelectron.contextBridge.exposeInMainWorld("nbaApi",{call:input=>electron.ipcRenderer.invoke("possistem:nba",input),onStatus:handler=>{const listener=(_event,value)=>handler(value);electron.ipcRenderer.on("possistem:nba-status",listener);return()=>electron.ipcRenderer.removeListener("possistem:nba-status",listener)}});\n';
  fs.writeFileSync(preload, pre);
}

const htmlFile = path.join(root, 'index.html'); let html = fs.readFileSync(htmlFile, 'utf8');
if (!html.includes('nba-renderer.js')) { html = replaceOnce(html, '</head>', '  <script defer src="./nba-renderer.js"></script>\n  </head>'); fs.writeFileSync(htmlFile, html); }
fs.copyFileSync(path.join(root, 'integrations/nba/renderer.js'), path.join(root, 'nba-renderer.js'));
console.log('[NBA] restaurant main, settings and preload wired');
