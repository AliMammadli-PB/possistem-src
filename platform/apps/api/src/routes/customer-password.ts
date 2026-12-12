import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod/v3';
import { customerSessions, customers } from '@milioner/database';
import { hashPassword } from '@milioner/security';
import { requireSuperadmin, currentUser } from '../plugins/auth.js';
import { clientIp, parseBody } from '../lib/validate.js';
import { writeAudit } from '../lib/audit.js';

// Superadmin sets a customer's panel password directly (same rules as the reset link).
// Open web sessions are closed, like after a reset; activated tills keep working.
const body = z.object({
  password: z.string().min(12, 'Şifrə ən azı 12 simvol olmalıdır').max(128, 'Şifrə ən çoxu 128 simvol ola bilər'),
  mustChange: z.boolean(),
}).strict();

export async function customerPasswordRoutes(app: FastifyInstance) {
  app.put<{ Params: { id: string } }>('/customers/:id/password', {
    config: { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  }, async (req, reply) => {
    if (!requireSuperadmin(req, reply)) return;
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    const input = parseBody(body, req.body, reply);
    if (!input) return;
    const [customer] = await app.db.select({ id: customers.id }).from(customers).where(eq(customers.id, id.data)).limit(1);
    if (!customer) return reply.code(404).send({ error: 'Müştəri tapılmadı.' });
    const passwordHash = await hashPassword(input.password);
    await app.db.transaction(async tx => {
      await tx.update(customers)
        .set({ passwordHash, mustChangePassword: input.mustChange, updatedAt: new Date() })
        .where(eq(customers.id, customer.id));
      await tx.delete(customerSessions).where(eq(customerSessions.customerId, customer.id));
    });
    await writeAudit(app, { actorUserId: currentUser(req).id, action: 'customer.password_set_by_admin',
      entityType: 'customer', entityId: customer.id, ip: clientIp(req) });
    return { ok: true };
  });
}
