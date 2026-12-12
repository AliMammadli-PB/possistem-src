'use strict';
const { randomUUID } = require('node:crypto');

const hour = 3_600_000;
const day = 24 * hour;

function periodRange(period, now = Date.now()) {
  const offset = 4 * hour; // Baku (UTC+4).
  const local = new Date(now + offset);
  const today = Math.floor((now + offset) / day) * day - offset;
  const monday = today - ((local.getUTCDay() + 6) % 7) * day;
  const month = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - offset;
  switch (period) {
    case 'today': return { from: today, to: now };
    case 'yesterday': return { from: today - day, to: today - 1 };
    case 'week': return { from: monday, to: now };
    case 'lastweek': return { from: monday - 7 * day, to: monday - 1 };
    case 'month': return { from: month, to: now };
    case 'lastmonth': return { from: Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1) - offset, to: month - 1 };
    default: throw Error('Satış hesabatı üçün tarix aralığını seçin.');
  }
}

function createCorekAssistant({ credentials, readSales, request }) {
  let conversation;
  let busy = false;
  return async (staffToken, question, language) => {
    if (busy) throw Error('Əvvəlki suala cavab gözlənilir.');
    const text = typeof question === 'string' ? question.trim() : '';
    if (!text || text.length > 800) throw Error('Sual 1–800 simvol olmalıdır.');
    const lang = ['az', 'ru', 'en'].includes(language) ? language : 'az';
    busy = true;
    try {
      const who = await credentials(staffToken);
      const fingerprint = (value) => JSON.stringify([staffToken, value.customerId, value.deviceId, value.actorId, value.token, value.canReport, lang]);
      const scope = fingerprint(who);
      const check = async () => {
        if (fingerprint(await credentials(staffToken)) !== scope) throw Error('Hesab və ya işçi icazəsi dəyişib.');
      };
      const send = async (route, payload) => {
        const result = await request(route, payload, who);
        await check();
        if (result?.protocol !== 1) throw Error('Köməkçi cavabı alınmadı.');
        return result;
      };
      if (conversation?.scope !== scope) {
        const { sessionId, secret } = await send('sessions', {
          protocol: 1, surface: 'corek', language: lang, deviceId: who.deviceId, actorId: who.actorId,
          permissions: who.canReport ? ['reports.view'] : [], tools: who.canReport ? ['sales'] : [],
        });
        if (!sessionId || !secret) throw Error('Köməkçi sessiyası açıla bilmədi.');
        conversation = { scope, sessionId, secret };
      }
      const turn = { sessionId: conversation.sessionId, secret: conversation.secret, requestId: randomUUID() };
      let result = await send('message', { ...turn, text });
      if (result.task) {
        const task = result.task;
        if (!who.canReport || task.protocol !== 1 || task.name !== 'sales' || task.mutating !== false || typeof task.id !== 'string' ||
            !Array.isArray(task.args) || task.args.length !== 1) throw Error('Bu əməliyyat Çörək POS köməkçisində əlçatan deyil.');
        const { from, to } = periodRange(task.args[0]);
        let outcome;
        try {
          const data = await readSales(staffToken, from, to);
          if (!Number.isSafeInteger(data?.revenueMinor) || !Number.isSafeInteger(data?.periodRefundsMinor)) {
            throw Error('Satış hesabatının məlumatları alınmadı.');
          }
          outcome = { value: { from, to, report: { sales: {
            grossMinor: data.revenueMinor,
            refundMinor: data.periodRefundsMinor,
            netMinor: data.revenueMinor - data.periodRefundsMinor,
            byMethod: [],
          } } } };
        } catch (error) { outcome = { error: String(error?.message || 'Hesabat alınmadı.').slice(0, 240) }; }
        await check();
        result = await send('result', { ...turn, taskId: task.id, outcome });
      }
      if (result.task || typeof result.reply?.body !== 'string') throw Error('Köməkçi cavabı tamamlanmadı.');
      return { body: result.reply.body };
    } catch (error) {
      conversation = undefined;
      throw error;
    } finally { busy = false; }
  };
}
module.exports = { periodRange, createCorekAssistant };
