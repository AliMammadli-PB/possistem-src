const lifetime = 15 * 60_000;
const fold = value => String(value).trim().toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replaceAll('ə', 'e').replaceAll('ı', 'i');

export function assistantAccessIntent(message) {
  const text = fold(message).replace(/[.!?]+$/, '');
  if (/^(xususi giris|icazeni aktiv et|icaze kodu|activate access|unlock access|yetkiyi etkinlestir)$/.test(text)) return 'activate';
  if (/^(bugunku |bu gunun )?demo satislarini sil$|^delete (today.s )?demo sales$/.test(text)) return 'demoSales';
  return null;
}

export function revealedLength(total, elapsed) {
  if (elapsed <= 0) return 0;
  const duration = Math.min(3200, Math.max(400, total * 14));
  return Math.min(total, Math.max(1, Math.floor(total * elapsed / duration)));
}

export function createDemoAccess(session, {
  now = Date.now,
  codeFactory = () => String(10_000_000 + crypto.getRandomValues(new Uint32Array(1))[0] % 90_000_000),
} = {}) {
  // This code belongs only to the demo's in-memory database and staff session.
  const sessions = new WeakMap();
  function state() {
    const current = session();
    if (!current?.permissions?.includes('reports.z')) return null;
    if (!sessions.has(current)) sessions.set(current, { code: codeFactory(), expiresAt: 0, attempts: 0, retryAt: 0 });
    return sessions.get(current);
  }
  return {
    demoCode: () => state()?.code ?? null,
    active: () => (state()?.expiresAt ?? 0) > now(),
    unlock(code) {
      const entry = state();
      if (!entry || entry.retryAt > now()) return null;
      if (entry.code !== code) {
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
