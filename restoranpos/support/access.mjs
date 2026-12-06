const lifetime = 15 * 60_000;
const fold = value => String(value).trim().toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replaceAll('ə', 'e').replaceAll('ı', 'i');

export function assistantAccessIntent(message) {
  const text = fold(message).replace(/[.!?]+$/, '');
  if (/^(xususi giris|icazeni aktiv et|icaze kodu|activate access|unlock access|yetkiyi etkinlestir)$/.test(text)) return 'activate';
  if (/^(bugunku |bu gunun )?demo satislarini sil$|^delete (today.s )?demo sales$/.test(text)) return 'demoSales';
  return null;
}

const demoRules = /^\/rules(?:\s+([\s\S]*))?$/i;

export function demoRulesCode(message) {
  const command = demoRules.exec(String(message).trim());
  return command ? (command[1] ?? '').trim() : null;
}

export function isDemoRulesDraft(message) {
  const input = String(message).trimStart().toLowerCase();
  return input.startsWith('/') && ('/rules'.startsWith(input) || demoRules.test(input));
}

export function revealedLength(total, elapsed) {
  if (elapsed <= 0) return 0;
  const duration = Math.min(3200, Math.max(400, total * 14));
  return Math.min(total, Math.max(1, Math.floor(total * elapsed / duration)));
}

export function createDemoAccess(session, {
  now = Date.now,
  code = 'azad',
} = {}) {
  // This code belongs only to the demo's in-memory database and staff session.
  const sessions = new WeakMap();
  function state() {
    const current = session();
    if (!current?.permissions?.includes('reports.z')) return null;
    if (!sessions.has(current)) sessions.set(current, { expiresAt: 0, attempts: 0, retryAt: 0 });
    return sessions.get(current);
  }
  return {
    active: () => (state()?.expiresAt ?? 0) > now(),
    unlock(attempt) {
      const entry = state();
      if (!entry || entry.retryAt > now()) return null;
      if (attempt !== code) {
        if (++entry.attempts >= 5) {
          entry.attempts = 0;
          entry.retryAt = now() + 60_000;
        }
        return null;
      }
      entry.attempts = 0;
      entry.expiresAt = now() + lifetime;
      return entry.expiresAt;
    },
    lock() {
      const entry = state();
      if (entry) entry.expiresAt = 0;
    },
  };
}
