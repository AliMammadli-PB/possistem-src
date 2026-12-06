import fs from 'node:fs';

const file = new URL('../index.js', import.meta.url);
let main = fs.readFileSync(file, 'utf8');
const marker = '/* POS_LAN_PIN_SESSIONS */';

function replaceOnce(anchor, replacement) {
  if (main.split(anchor).length !== 2) throw Error('LAN session patch anchor changed');
  main = main.replace(anchor, replacement);
}

if (!main.includes(marker)) {
  replaceOnce('var PS_LAN_DENY=new Set([', 'var PS_LAN_DENY=new Set(["system.wipeAllData","database.localMaintenance","sales.purgeLocal",');
  replaceOnce('function _psLanStart(){', marker + `
const psLanStaffSessions = new Map();
const psLanStaffLifetime = 12 * 60 * 60 * 1000;
function psLanStaffSession(token, station, address) {
  const session = typeof token === "string" ? psLanStaffSessions.get(token) : null;
  if (!session || session.station !== station || session.address !== address) return null;
  if (session.expiresAt >= Date.now()) return session;
  psLanStaffSessions.delete(token);
  return null;
}
function psLanStaffSignIn(userId, station, address) {
  const now = Date.now();
  for (const [token, session] of psLanStaffSessions) {
    if (session.expiresAt < now || (session.station === station && session.address === address)) psLanStaffSessions.delete(token);
  }
  if (psLanStaffSessions.size >= 256) psLanStaffSessions.delete(psLanStaffSessions.keys().next().value);
  const token = W.randomBytes(32).toString("base64url");
  psLanStaffSessions.set(token, { userId, station, address, expiresAt: now + psLanStaffLifetime });
  return token;
}
function _psLanStart(){`);
  replaceOnce(
    'const actor=typeof q.actor?.userId==="string"?q.actor.userId:"";if(spec.auth&&!actor)',
    'const station=String(q.terminal?.id||"").slice(0,80);const address=req.socket.remoteAddress||"";const session=psLanStaffSession(q.sessionToken,station,address);const actor=session?.userId||"";if(method==="auth.login"&&q.payload?.newPin){_psLanJson(res,200,d("E_FORBIDDEN","İlk PIN-i əsas kassada dəyişin."));return}if(spec.auth&&!actor)'
  );
  replaceOnce(
    '});_psLanJson(res,200,out);return}if(req.method==="GET"',
    '});if(out?.success&&method==="auth.login"){const userId=(out.data?.session??out.data)?.userId;if(userId)out.lanSessionToken=psLanStaffSignIn(userId,station,address)}if(method==="auth.logout"&&session)psLanStaffSessions.delete(q.sessionToken);_psLanJson(res,200,out);return}if(req.method==="GET"'
  );
  replaceOnce('actor:{userId:_psLan.actor||""},terminal:opts?.terminal||_psTerminal()', 'sessionToken:_psLan.sessionToken||"",terminal:opts?.terminal||_psTerminal()');
  replaceOnce(
    'if(s&&typeof s.userId==="string")_psLan.actor=s.userId}else if(method==="auth.logout")_psLan.actor=null}return out',
    'if(s&&typeof s.userId==="string"){_psLan.actor=s.userId;_psLan.sessionToken=out.lanSessionToken||null}}else if(method==="auth.logout"){_psLan.actor=null;_psLan.sessionToken=null}}if(out&&Object.hasOwn(out,"lanSessionToken"))delete out.lanSessionToken;return out'
  );
  replaceOnce('if(!_psLan.server)return;try{_psLan.server.close()}', 'if(!_psLan.server)return;psLanStaffSessions.clear();try{_psLan.server.close()}');
  fs.writeFileSync(file, main);
}
