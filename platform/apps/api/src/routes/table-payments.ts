import QRCode from "qrcode";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod/v3";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { currentUser, requireSuperadmin } from "../plugins/auth.js";
import { resolveTenantToken } from "./tenant.js";
import { writeAudit } from "../lib/audit.js";
import { runOnTill, notePortalRpc } from "../lib/bot/queue.js";
import { query } from "../lib/billing/store.js";
import { BillingError } from "../lib/billing/domain.js";
import { TablePayments, seal, unseal } from "../lib/table-payments/service.js";
import { TablePaymentError } from "../lib/table-payments/domain.js";
import { readQrVisit, requireQrVisitActive } from "../lib/qr-visits.js";
import { QrError } from "../lib/qr-menu.js";

const uuid = z.string().uuid();
const selection = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("all") }).strict(),
  z
    .object({
      mode: z.literal("equal"),
      parts: z.number().int().min(2).max(20),
      part: z.number().int().min(0).max(19),
    })
    .strict(),
  z
    .object({
      mode: z.literal("items"),
      items: z
        .array(
          z
            .object({
              lineId: z.string().min(1).max(100),
              quantityMilli: z.number().int().positive().max(1_000_000_000),
            })
            .strict(),
        )
        .min(1)
        .max(300),
    })
    .strict(),
]);
const snapshot = z
  .object({
    orderId: z.string().min(1).max(100),
    orderNumber: z.string().max(100),
    tableId: z.string().min(1).max(100),
    tableLabel: z.string().max(200),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    totalMinor: z.number().int().positive().max(100_000_000),
    paidMinor: z.number().int().nonnegative(),
    lines: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            name: z.string().min(1).max(300),
            quantityMilli: z.number().int().positive().max(1_000_000_000),
            amountMinor: z.number().int().nonnegative().max(100_000_000),
          })
          .strict(),
      )
      .min(1)
      .max(300),
  })
  .strict();

type Options = {
  payments?: TablePayments;
  worker?: boolean;
  audit?: typeof writeAudit;
  deviceAuth?: (req: FastifyRequest) => Promise<string>;
};
export async function tablePaymentRoutes(
  app: FastifyInstance,
  opts: Options = {},
) {
  const audit = opts.audit ?? writeAudit;
  const payments =
    opts.payments ??
    new TablePayments(app.db, async (customerId, deviceId, action, payload, notice) => {
      notePortalRpc(customerId);
      const out = await runOnTill({
        customerId,
        deviceId,
        command: "qr.payment",
        args: {
          customerId,
          deviceId,
          action,
          payload,
          cloudExpiresAt: Date.now() + 20_000,
          ...(notice ? { notice } : {}),
        },
        requestedBy: "table-payment",
        timeoutMs: 20_000,
      });
      if (!out.ok) {
        const error = new TablePaymentError(
          out.error || "Kassa ilə bağlantı alınmadı.",
          out.timedOut ? 504 : 409,
        );
        Object.assign(error, { definitive: !out.timedOut && !!out.errorCode });
        throw error;
      }
      return out.result;
    });
  const wrap =
    (handler: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      reply.header("cache-control", "private, no-store");
      try {
        return await handler(req, reply);
      } catch (e) {
        if (e instanceof TablePaymentError)
          return reply.code(e.statusCode).send({ error: e.message });
        if (e instanceof QrError)
          return reply.code(e.statusCode).send({ error: e.message });
        if (e instanceof BillingError)
          return reply.code(e.httpStatus).send({ error: e.message });
        if (e instanceof z.ZodError)
          return reply
            .code(400)
            .send({ error: "Sorğunun məlumatlarını yoxlayın." });
        if ((e as any)?.code === "23505")
          return reply
            .code(409)
            .send({
              error:
                "Bu əməliyyat artıq qeydə alınıb. Nəticəni yenidən yoxlayın.",
            });
        req.log.error(
          { code: (e as any)?.code || "TABLE_PAYMENT_FAILURE" },
          "Table payment failed",
        );
        return reply
          .code(500)
          .send({
            error:
              "Ödəniş yoxlanılmadı. Təkrar ödəniş etməzdən əvvəl nəticəni yoxlayın.",
          });
      }
    };
  async function deviceAuth(req: FastifyRequest) {
    if (opts.deviceAuth) return opts.deviceAuth(req);
    const who = resolveTenantToken(
      req.headers.authorization?.replace(/^Bearer\s+/i, ""),
    );
    if (!who)
      throw new TablePaymentError("Yenidən hesabınıza daxil olun.", 401);
    const deviceId = uuid.parse((req.body as any)?.deviceId);
    const [d] = await query<any>(
      app.db,
      sql`SELECT d.id FROM devices d JOIN licenses l ON l.id=d.license_id JOIN customers c ON c.id=l.customer_id WHERE d.id=${deviceId}::uuid AND l.customer_id=${who.customerId}::uuid AND c.active AND d.status='active' AND l.status='active' AND COALESCE(l.features->>'product',CASE WHEN l.plan='market' THEN 'market' ELSE 'restaurant' END)='restaurant' AND (l.valid_until IS NULL OR l.valid_until>now())`,
    );
    if (!d)
      throw new TablePaymentError("Bu kassa üçün ödəniş icazəsi yoxdur.", 403);
    return who.customerId;
  }
  app.get(
    "/admin/restaurant-payments/:customer",
    wrap(async (req, reply) => {
      if (!requireSuperadmin(req, reply)) return;
      const customer = uuid.parse((req.params as any).customer);
      const merchants = await query<any>(
        app.db,
        sql`SELECT id,device_id,public_key,active,verified,created_at FROM restaurant_payment_merchants WHERE customer_id=${customer}::uuid ORDER BY created_at DESC`,
      );
      const reviews = await query<any>(
        app.db,
        sql`SELECT i.id,i.status,i.amount_minor,i.provider_transaction,i.error,i.created_at,b.device_id,b.snapshot->>'tableLabel' AS table_label FROM restaurant_table_payments i JOIN restaurant_payment_bills b ON b.id=i.bill_id WHERE b.customer_id=${customer}::uuid AND i.status IN('review','unknown','paid','creating') ORDER BY i.created_at DESC LIMIT 100`,
      );
      return {
        globallyEnabled: payments.enabled(),
        merchants: merchants.map((m) => ({
          ...m,
          hasPrivateKey: true,
          callbackUrl:
            "https://possistem.az/pos/api/billing/table/epoint/callback/" +
            m.id,
        })),
        reviews,
      };
    }),
  );
  app.post(
    "/admin/restaurant-payments/:customer",
    wrap(async (req, reply) => {
      if (!requireSuperadmin(req, reply)) return;
      const customer = uuid.parse((req.params as any).customer),
        actor = currentUser(req);
      const body = z
        .object({
          deviceId: uuid.nullable().default(null),
          publicKey: z.string().regex(/^i\d{4,30}$/),
          privateKey: z.string().min(8).max(4000).optional(),
          active: z.boolean().default(true),
          verified: z.boolean().default(false),
        })
        .strict()
        .parse(req.body);
      const [c] = await query<any>(
        app.db,
        sql`SELECT id FROM customers WHERE id=${customer}::uuid`,
      );
      if (!c) throw new TablePaymentError("Müştəri tapılmadı.", 404);
      if (body.deviceId) {
        const [d] = await query<any>(
          app.db,
          sql`SELECT d.id FROM devices d JOIN licenses l ON l.id=d.license_id WHERE d.id=${body.deviceId}::uuid AND l.customer_id=${customer}::uuid AND COALESCE(l.features->>'product',CASE WHEN l.plan='market' THEN 'market' ELSE 'restaurant' END)='restaurant'`,
        );
        if (!d)
          throw new TablePaymentError("Kassa bu restorana aid deyil.", 404);
      }
      const id = await app.db.transaction(async (tx: any) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${customer}))`,
        );
        const [old] = await query<any>(
          tx,
          sql`SELECT * FROM restaurant_payment_merchants WHERE customer_id=${customer}::uuid AND device_id IS NOT DISTINCT FROM ${body.deviceId}::uuid AND active FOR UPDATE`,
        );
        const key =
          body.privateKey ??
          (old?.public_key === body.publicKey
            ? unseal(old.private_cipher, customer, "merchant")
            : null);
        if (!key)
          throw new TablePaymentError(
            "Restoranın private açarını daxil edin.",
            400,
          );
        await tx.execute(
          sql`UPDATE restaurant_payment_merchants SET active=false WHERE customer_id=${customer}::uuid AND device_id IS NOT DISTINCT FROM ${body.deviceId}::uuid AND active`,
        );
        const id = randomUUID();
        await tx.execute(
          sql`INSERT INTO restaurant_payment_merchants(id,customer_id,device_id,public_key,private_cipher,active,verified,created_by) VALUES(${id}::uuid,${customer}::uuid,${body.deviceId}::uuid,${body.publicKey},${seal(key, customer, "merchant")},${body.active},${body.verified},${actor.id}::uuid)`,
        );
        return id;
      });
      await audit(app, {
        actorUserId: actor.id,
        action: "restaurant.payment.configure",
        entityType: "customer",
        entityId: customer,
        meta: {
          merchantId: id,
          deviceId: body.deviceId,
          publicKey: body.publicKey,
          verified: body.verified,
          active: body.active,
        },
        ip: req.ip,
      });
      return {
        id,
        callbackUrl:
          "https://possistem.az/pos/api/billing/table/epoint/callback/" + id,
      };
    }),
  );
  app.post(
    "/admin/restaurant-payments/:customer/payments/:id/check",
    wrap(async (req, reply) => {
      if (!requireSuperadmin(req, reply)) return;
      const customer = uuid.parse((req.params as any).customer),
        id = uuid.parse((req.params as any).id),
        b = z
          .object({ transaction: z.string().max(120).optional() })
          .strict()
          .parse(req.body);
      const result = await payments.adminCheck(customer, id, b.transaction);
      await audit(app, {
        actorUserId: currentUser(req).id,
        action: "restaurant.payment.reconcile",
        entityType: "table_payment",
        entityId: id,
        meta: { customerId: customer },
        ip: req.ip,
      });
      return result;
    }),
  );
  // The printed table QR (QR menu) → "Hesabı ödə". Only the table's own token can open that table's bill.
  const qrParams = z
    .object({
      menu: z.string().regex(/^[a-f0-9]{48}$/),
      table: z.string().regex(/^[a-f0-9]{48}$/),
    })
    .strict();
  async function qrTable(menuToken: string, tableToken: string) {
    const [m] = await query<any>(
      app.db,
      sql`SELECT * FROM restaurant_qr_menus WHERE public_token=${menuToken}`,
    );
    const table = m?.enabled
      ? (m.document?.tables ?? []).find(
          (t: any) => m.table_tokens?.[t.id] === tableToken,
        )
      : null;
    if (!m || !table)
      throw new TablePaymentError("QR menyu hazırda bağlıdır.", 404);
    const online =
      !!m.last_seen_at &&
      Date.now() - new Date(m.last_seen_at).getTime() < 90_000;
    return { m, table, online };
  }
  app.get(
    "/public/qr/:menu/:table/pay",
    { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } },
    wrap(async (req) => {
      const p = qrParams.parse(req.params),
        { m, online } = await qrTable(p.menu, p.table);
      const ready = await payments.ready(m.customer_id, m.device_id);
      return { available: ready.available, online };
    }),
  );
  app.post(
    "/public/qr/:menu/:table/pay",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    wrap(async (req) => {
      const p = qrParams.parse(req.params),
        { m, table, online } = await qrTable(p.menu, p.table);
      requireQrVisitActive(
        await readQrVisit(app.db, m.id, p.table, req.headers["x-qr-session"]),
      );
      if (!online)
        throw new TablePaymentError(
          "Kassa hazırda oflayndır. Əməkdaşa müraciət edin.",
          409,
        );
      const opened = await payments.openForTable(
        m.customer_id,
        m.device_id,
        String(table.id),
        (o) => {
          const v = z
            .object({
              sessionId: uuid,
              secret: z.string().regex(/^[a-f0-9]{64}$/),
              snapshot,
            })
            .parse(o);
          if (v.snapshot.tableId !== String(table.id))
            throw new TablePaymentError("Masa hesabı uyğun gəlmir.", 409);
          return v;
        },
      );
      return { url: opened.url };
    }),
  );
  app.post(
    "/qr/device/payments/ready",
    wrap(async (req) => {
      const cid = await deviceAuth(req);
      return payments.ready(cid, uuid.parse((req.body as any).deviceId));
    }),
  );
  app.post(
    "/qr/device/payments/open",
    wrap(async (req) => {
      const cid = await deviceAuth(req);
      const b = z
        .object({
          deviceId: uuid,
          sessionId: uuid,
          secret: z.string().regex(/^[a-f0-9]{64}$/),
          snapshot,
        })
        .strict()
        .parse(req.body);
      const opened = await payments.open(cid, b.deviceId, b);
      return {
        ...opened,
        qr: await QRCode.toDataURL(opened.url, {
          width: 320,
          margin: 3,
          errorCorrectionLevel: "M",
        }),
      };
    }),
  );
  app.post(
    "/qr/device/payments/stop",
    wrap(async (req) => {
      const cid = await deviceAuth(req);
      const b = z
        .object({ deviceId: uuid, sessionId: uuid })
        .strict()
        .parse(req.body);
      return payments.stop(cid, b.deviceId, b.sessionId);
    }),
  );
  app.post(
    "/qr/device/payments/status",
    wrap(async (req) => {
      const cid = await deviceAuth(req),
        b = z
          .object({ deviceId: uuid, sessionId: uuid })
          .strict()
          .parse(req.body);
      return payments.posView(cid, b.deviceId, b.sessionId);
    }),
  );
  // The owner connects the restaurant's own Epoint merchant from the till (Parametrlər → QR ödəniş).
  // The till checks settings.manage (or a manager PIN) before calling; the private key is never returned.
  const callbackUrl = (id: string) =>
    "https://possistem.az/pos/api/billing/table/epoint/callback/" + id;
  app.post(
    "/qr/device/payments/merchant",
    wrap(async (req) => {
      const cid = await deviceAuth(req);
      const [m] = await query<any>(
        app.db,
        sql`SELECT id,public_key,active,verified,created_at FROM restaurant_payment_merchants WHERE customer_id=${cid}::uuid AND device_id IS NULL ORDER BY created_at DESC LIMIT 1`,
      );
      return {
        globallyEnabled: payments.enabled(),
        merchant: m
          ? {
              publicKey: m.public_key,
              active: !!m.active,
              verified: !!m.verified,
              savedAt: m.created_at,
              callbackUrl: callbackUrl(m.id),
            }
          : null,
        ready: await payments.ready(
          cid,
          uuid.parse((req.body as any).deviceId),
        ),
      };
    }),
  );
  app.post(
    "/qr/device/payments/merchant/save",
    wrap(async (req) => {
      const cid = await deviceAuth(req);
      const b = z
        .object({
          deviceId: uuid,
          publicKey: z.string().trim().regex(/^i\d{4,30}$/),
          privateKey: z.string().trim().min(8).max(4000).optional(),
          active: z.boolean().default(true),
        })
        .strict()
        .parse(req.body);
      const id = await app.db.transaction(async (tx: any) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${cid}))`);
        const [old] = await query<any>(
          tx,
          // The latest one, on or off: switching back on keeps its private key.
          sql`SELECT * FROM restaurant_payment_merchants WHERE customer_id=${cid}::uuid AND device_id IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        );
        const key =
          b.privateKey ??
          (old?.public_key === b.publicKey
            ? unseal(old.private_cipher, cid, "merchant")
            : null);
        if (!key)
          throw new TablePaymentError(
            "Epoint kabinetindəki şəxsi açarı daxil edin.",
            400,
          );
        await tx.execute(
          sql`UPDATE restaurant_payment_merchants SET active=false WHERE customer_id=${cid}::uuid AND device_id IS NULL AND active`,
        );
        const id = randomUUID();
        // The owner vouches for their own merchant: verified, so QR payment opens at once
        // (the server-wide TABLE_QR_PAYMENTS_ENABLED switch still applies).
        await tx.execute(
          sql`INSERT INTO restaurant_payment_merchants(id,customer_id,device_id,public_key,private_cipher,active,verified,created_by) VALUES(${id}::uuid,${cid}::uuid,NULL,${b.publicKey},${seal(key, cid, "merchant")},${b.active},true,${b.deviceId}::uuid)`,
        );
        return id;
      });
      await audit(app, {
        actorCustomerId: cid,
        action: "restaurant.payment.owner_configure",
        entityType: "customer",
        entityId: cid,
        meta: {
          merchantId: id,
          deviceId: b.deviceId,
          publicKey: b.publicKey,
          active: b.active,
          privateKeyChanged: !!b.privateKey,
        },
        ip: req.ip,
      });
      return { id, callbackUrl: callbackUrl(id) };
    }),
  );
  app.get(
    "/billing/table/:token",
    wrap(async (req) =>
      payments.view(
        z
          .string()
          .max(150)
          .parse((req.params as any).token),
      ),
    ),
  );
  app.post(
    "/billing/table/:token/quote",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    wrap(async (req) =>
      payments.preview(
        z
          .string()
          .max(150)
          .parse((req.params as any).token),
        selection.parse(req.body),
      ),
    ),
  );
  app.post(
    "/billing/table/:token/checkout",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    wrap(async (req) => {
      const b = z
        .object({
          requestId: uuid,
          selection,
          expectedAmountMinor: z.number().int().positive().max(100_000_000),
        })
        .strict()
        .parse(req.body);
      return payments.checkout(
        z
          .string()
          .max(150)
          .parse((req.params as any).token),
        b.requestId,
        b.selection,
        b.expectedAmountMinor,
      );
    }),
  );
  app.get(
    "/billing/table/:token/payments/:id",
    wrap(async (req) =>
      payments.intentView(
        z
          .string()
          .max(150)
          .parse((req.params as any).token),
        uuid.parse((req.params as any).id),
      ),
    ),
  );
  if (!app.hasContentTypeParser("application/x-www-form-urlencoded"))
    app.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string" },
      (_req, body, done) =>
        done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
  app.post(
    "/billing/table/epoint/callback/:merchant",
    { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } },
    wrap(async (req) => {
      const b = z
        .object({ data: z.string(), signature: z.string() })
        .passthrough()
        .parse(req.body);
      return payments.callback(
        uuid.parse((req.params as any).merchant),
        b.data,
        b.signature,
      );
    }),
  );
  if (opts.worker !== false) {
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void payments
        .sweep()
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    }, 15_000);
    timer.unref();
    app.addHook("onClose", async () => clearInterval(timer));
  }
}
