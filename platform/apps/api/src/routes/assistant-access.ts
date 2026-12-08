import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod/v3';
import { requireSuperadmin, currentUser } from '../plugins/auth.js';
import { parseBody, clientIp } from '../lib/validate.js';
import { writeAudit } from '../lib/audit.js';
import { resolveTenantToken } from './tenant.js';
import { ownerBranchDevices } from './cloud-branches.js';

const derive = promisify(scrypt);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const id = z.string().uuid();
const code = z.string().min(12).max(128);
// A grant lasts until the admin sets a new code or turns special access off (generation / cascade).
const lifetime = 3650 * 24 * 60 * 60_000;
const denial = { error: 'Bu əməliyyat üçün icazə yoxdur. Xüsusi giriş kodunu yoxlayın.' };
// Each till action belongs to one group; the admin picks per customer: free (no code), code, or off.
export const actionGroups: Record<string, readonly string[]> = {
  reportX: ['reportX'],
  reportZ: ['reportZ'],
  stock: ['save', 'writeOff', 'receiveGoods', 'cancelPurchase'],
  menu: ['setupCreateRaw', 'setupCreateMenu', 'setupSaveRecipe'],
  tables: ['setupCreateTable', 'tableApply', 'tableCreateArea', 'tableCreateMany'],
  printer: ['printerTest'],
  payment: ['openPayment'],
};
const groupOf = (action: string) => Object.keys(actionGroups).find(group => actionGroups[group]!.includes(action));
const mode = z.enum(['free', 'code', 'off']);
type Mode = z.infer<typeof mode>;
const offDenial = { error: 'Bu əməliyyat admin tərəfindən bağlanıb.', code: 'ACTION_OFF' };
const rows = <T>(result: unknown): T[] => (Array.isArray(result) ? result : (result as { rows?: T[] }).rows ?? []) as T[];

async function encode(value: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + '.' + (await derive(value, salt, 32) as Buffer).toString('hex');
}

async function matches(value: string, encoded?: string) {
  const [salt, hash] = encoded?.split('.') ?? [];
  const calculated = await derive(value, salt || 'assistant-access-unconfigured', 32) as Buffer;
  return !!hash && /^[a-f0-9]{64}$/.test(hash) && timingSafeEqual(calculated, Buffer.from(hash, 'hex'));
}

async function modesFor(app: FastifyInstance, customerId: string): Promise<Record<string, Mode>> {
  const [row] = rows<{ modes: Record<string, unknown> }>(await app.db.execute(sql`
    SELECT modes FROM assistant_customer_policy WHERE customer_id=${customerId}::uuid
  `));
  return Object.fromEntries(Object.keys(actionGroups).map(group => {
    const value = mode.safeParse(row?.modes?.[group]);
    return [group, value.success ? value.data : 'code'];
  }));
}

type Scope = { customerId: string; deviceId: string; actorId: string };
async function scopeFor(app: FastifyInstance, req: FastifyRequest): Promise<Scope | null> {
  const header = String(req.headers.authorization ?? '');
  const identity = /^Bearer /i.test(header) && resolveTenantToken(header.slice(7).trim(), true);
  const device = id.safeParse(req.headers['x-pos-device']);
  const actor = z.string().min(1).max(100).safeParse(req.headers['x-pos-actor']);
  if (!identity || !device.success || !actor.success) return null;
  const ownDevices = await ownerBranchDevices(app, identity.customerId);
  if (!ownDevices.some(item => item.id === device.data && item.product === 'restaurant')) return null;
  return { customerId: identity.customerId, deviceId: device.data, actorId: actor.data };
}

export async function assistantAccessRoutes(app: FastifyInstance) {
  const adminUrl = '/customers/:id/assistant-access';
  app.get<{ Params: { id: string } }>(adminUrl, async (req, reply) => {
    if (!requireSuperadmin(req, reply)) return;
    const customerId = id.safeParse(req.params.id);
    if (!customerId.success) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    const [record] = rows<{ enabled: boolean }>(await app.db.execute(sql`
      SELECT EXISTS(SELECT 1 FROM assistant_customer_access a WHERE a.customer_id=c.id) AS enabled
      FROM customers c WHERE c.id=${customerId.data}::uuid
    `));
    if (!record) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    return { ...record, modes: await modesFor(app, customerId.data) };
  });

  app.put<{ Params: { id: string } }>('/customers/:id/assistant-policy', async (req, reply) => {
    if (!requireSuperadmin(req, reply)) return;
    const customerId = id.safeParse(req.params.id);
    if (!customerId.success) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    const groups = Object.fromEntries(Object.keys(actionGroups).map(group => [group, mode]));
    const body = parseBody(z.object({ modes: z.object(groups as Record<string, typeof mode>).strict() }).strict(), req.body, reply);
    if (!body) return;
    const [customer] = rows<{ id: string }>(await app.db.execute(sql`SELECT id FROM customers WHERE id=${customerId.data}::uuid`));
    if (!customer) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    await app.db.execute(sql`
      INSERT INTO assistant_customer_policy(customer_id,modes) VALUES(${customer.id}::uuid,${JSON.stringify(body.modes)}::jsonb)
      ON CONFLICT(customer_id) DO UPDATE SET modes=excluded.modes, updated_at=now()
    `);
    await writeAudit(app, { actorUserId: currentUser(req).id, action: 'assistant.policy.update',
      entityType: 'customer', entityId: customer.id, ip: clientIp(req) });
    return { modes: await modesFor(app, customer.id) };
  });

  app.put<{ Params: { id: string } }>(adminUrl, async (req, reply) => {
    if (!requireSuperadmin(req, reply)) return;
    const customerId = id.safeParse(req.params.id);
    if (!customerId.success) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    const body = parseBody(z.object({ code: code.nullable() }).strict(), req.body, reply);
    if (!body) return;
    const [customer] = rows<{ id: string }>(await app.db.execute(sql`SELECT id FROM customers WHERE id=${customerId.data}::uuid`));
    if (!customer) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    if (body.code === null) {
      await app.db.execute(sql`DELETE FROM assistant_customer_access WHERE customer_id=${customer.id}::uuid`);
    } else {
      const hash = await encode(body.code);
      const generation = randomUUID();
      await app.db.execute(sql`
        INSERT INTO assistant_customer_access(customer_id,code_hash,generation) VALUES(${customer.id}::uuid,${hash},${generation}::uuid)
        ON CONFLICT(customer_id) DO UPDATE SET code_hash=excluded.code_hash, generation=excluded.generation, updated_at=now()
      `);
    }
    await writeAudit(app, { actorUserId: currentUser(req).id, action: body.code === null ? 'assistant.access.revoke' : 'assistant.access.configure',
      entityType: 'customer', entityId: customer.id, ip: clientIp(req) });
    return { enabled: body.code !== null };
  });

  app.post('/customer/assistant/v1/access/unlock', {
    bodyLimit: 1024,
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  }, async (req, reply) => {
    const scope = await scopeFor(app, req);
    if (!scope) return reply.code(403).send(denial);
    const body = parseBody(z.object({ code }).strict(), req.body, reply);
    if (!body) return;
    const [configured] = rows<{ code_hash: string; generation: string }>(await app.db.execute(sql`
      SELECT code_hash,generation FROM assistant_customer_access WHERE customer_id=${scope.customerId}::uuid
    `));
    if (!(await matches(body.code, configured?.code_hash)) || !configured) return reply.code(403).send(denial);

    const token = randomBytes(32).toString('hex');
    const expiresAt = Date.now() + lifetime;
    const created = await app.db.transaction(async tx => {
      await tx.execute(sql`DELETE FROM assistant_customer_access_sessions WHERE expires_at<=now()`);
      return rows<{ token_hash: string }>(await tx.execute(sql`
        INSERT INTO assistant_customer_access_sessions(token_hash,customer_id,generation,device_id,actor_id,expires_at)
        SELECT ${digest(token)},customer_id,generation,${scope.deviceId}::uuid,${scope.actorId},to_timestamp(${expiresAt}/1000.0)
        FROM assistant_customer_access WHERE customer_id=${scope.customerId}::uuid AND generation=${configured.generation}::uuid
        RETURNING token_hash
      `)).length > 0;
    });
    return created ? { token, expiresAt } : reply.code(403).send(denial);
  });

  app.post('/customer/assistant/v1/access/check', { bodyLimit: 512 }, async (req, reply) => {
    const scope = await scopeFor(app, req);
    if (!scope) return reply.code(403).send(denial);
    // Tills before 1.10.58 send only the token; newer ones also name the action so the admin's rule applies.
    const body = parseBody(z.object({
      token: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      action: z.string().regex(/^[A-Za-z]{1,40}$/).optional(),
    }).strict(), req.body, reply);
    if (!body) return;
    if (body.action) {
      const group = groupOf(body.action);
      if (!group) return reply.code(403).send(denial);
      const rule = (await modesFor(app, scope.customerId))[group];
      if (rule === 'off') return reply.code(403).send(offDenial);
      if (rule === 'free') return { active: true };
    }
    if (!body.token) return reply.code(403).send(denial);
    const [grant] = rows(await app.db.execute(sql`
      SELECT s.token_hash FROM assistant_customer_access_sessions s
      JOIN assistant_customer_access a ON a.customer_id=s.customer_id AND a.generation=s.generation
      WHERE s.token_hash=${digest(body.token)} AND s.customer_id=${scope.customerId}::uuid
        AND s.device_id=${scope.deviceId}::uuid AND s.actor_id=${scope.actorId} AND s.expires_at>now()
    `));
    return grant ? { active: true } : reply.code(403).send(denial);
  });
}
