'use strict';
/**
 * Köməkçi for a phone user (POSSİSTEM Personal).
 *
 * The till runs the same online conversation and the same tools as its own chat screen
 * (support/online.mjs + local-tools), but as the phone's employee: `window.pos` is rebuilt
 * from the till's own preload and every call goes to the core with that employee as the
 * actor, so the core checks their role's permissions exactly as on the till. The phone
 * only sends text and shows the reply; no token or tool ever reaches it.
 */
const fs = require('node:fs');
const vm = require('node:vm');

function createPhoneAssistant({ preloadFile, tools, invoke, transportFor }) {
  const source = fs.readFileSync(preloadFile, 'utf8');
  const chats = new Map(); // phone session token -> { userId, perms, convo, at }

  /** The till's window.pos, calling the core as `userId`. Main-only calls (files, billing) just fail as tool errors. */
  function posFor(userId) {
    const exposed = {};
    const electron = {
      contextBridge: { exposeInMainWorld: (name, value) => { exposed[name] = value; } },
      ipcRenderer: {
        invoke: (_channel, q) => invoke(String(q?.method || ''), q?.payload || {}, { actor: { userId }, idempotencyKey: q?.options?.idempotencyKey, timeoutMs: Math.min(Number(q?.options?.timeoutMs) || 15000, 30000) }),
        on() {}, removeListener() {},
      },
    };
    const window = { dispatchEvent() {}, addEventListener() {}, location: { hash: '' } };
    vm.runInNewContext(source, { require: name => (name === 'electron' ? electron : {}), window, CustomEvent: class {}, console, setTimeout, clearTimeout, Promise, URL, JSON, Error, Object, Array, String, Number, Boolean, Date, Math, Map, Set }, { filename: 'preload-for-phone.js' });
    if (!exposed.pos) throw Error('Köməkçi bu kassada açıla bilmədi.');
    return exposed.pos;
  }

  async function talk({ token, userId, perms, text }) {
    const input = String(text || '').trim().slice(0, 4000);
    if (!input) throw Error('Mesaj yazın.');
    let chat = chats.get(token);
    if (!chat || chat.userId !== userId || chat.perms !== JSON.stringify(perms)) { // a role change starts a new conversation
      const { createOnlineConversation } = tools();
      chat = { userId, perms: JSON.stringify(perms), convo: createOnlineConversation({ api: posFor(userId), has: p => perms.includes(p), transport: transportFor({ userId, perms }), language: 'az' }) };
      chats.set(token, chat);
    }
    chat.at = Date.now();
    for (const [k, c] of chats) if (Date.now() - c.at > 6 * 3600e3) chats.delete(k);
    const reply = await chat.convo.send(input, [], () => true);
    return {
      body: String(reply?.body || ''),
      ai: !!reply?.ai,
      // nav: cards open a till screen; on the phone they are shown as text only.
      cards: (Array.isArray(reply?.cards) ? reply.cards : []).slice(0, 12).map(c => ({ title: String(c.title || ''), meta: String(c.meta || ''), value: String(c.value || ''), tone: String(c.tone || '') })),
      files: (Array.isArray(reply?.files) ? reply.files : []).map(f => ({ name: String(f.name || ''), bytes: Number(f.bytes) || 0 })),
    };
  }

  return { talk, reset: token => chats.delete(token) };
}

module.exports = { createPhoneAssistant };
