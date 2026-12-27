import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { requireSession } from "./lib/auth.mts";
import {
  getClientIp,
  jsonResponse,
  parseJsonBody,
  parsePositiveInt,
  verifyCsrfOrigin,
} from "./lib/security.mts";

const db = getDatabase();

const createPromoSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/),
  description: z.string().trim().max(250).optional().default(""),
  discountType: z.enum(["percent", "fixed"]),
  discountValue: z.number().finite().positive().max(100000),
  minSpend: z.number().finite().min(0).max(100000).optional().default(0),
  maxUses: z.number().int().positive().nullable().optional().default(null),
  expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null),
  active: z.boolean().optional().default(true),
});

const patchPromoSchema = createPromoSchema.partial();

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET") {
    const authRes = await requireSession(db, context, ["owner", "manager", "cashier"]);
    if (!authRes.ok) return authRes.response;

    const rows = await db.sql`
      SELECT id, code, description, discount_type AS "discountType",
        discount_value::float8 AS "discountValue", min_spend::float8 AS "minSpend",
        max_uses AS "maxUses", used_count AS "usedCount",
        TO_CHAR(expires_at, 'YYYY-MM-DD') AS "expiresAt", active
      FROM promos
      WHERE tenant_id = ${authRes.auth.tenant.id}
      ORDER BY id DESC
    `;
    return jsonResponse({ promos: rows });
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner", "manager"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createPromoSchema);
    if (!parsed.ok) return parsed.response;
    const p = parsed.data;
    if (p.discountType === "percent" && p.discountValue > 100) {
      return jsonResponse({ error: "Percent discount cannot exceed 100%" }, { status: 400 });
    }
    try {
      const [created] = await db.sql`
        INSERT INTO promos (tenant_id, code, description, discount_type, discount_value, min_spend, max_uses, expires_at, active)
        VALUES (${auth.tenant.id}, ${p.code}, ${p.description}, ${p.discountType}, ${p.discountValue}, ${p.minSpend}, ${p.maxUses}, ${p.expiresAt}::date, ${p.active})
        RETURNING id, code, description, discount_type AS "discountType",
          discount_value::float8 AS "discountValue", min_spend::float8 AS "minSpend",
          max_uses AS "maxUses", used_count AS "usedCount",
          TO_CHAR(expires_at, 'YYYY-MM-DD') AS "expiresAt", active
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "promo.created",
        entityType: "promo",
        entityId: (created as { id: number }).id,
        ipAddress: ip,
        metadata: { code: p.code, discountType: p.discountType, discountValue: p.discountValue },
      });
      return jsonResponse({ promo: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/promos error:", err);
      return jsonResponse({ error: "Failed to create promo (code may already exist)" }, { status: 409 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid promo ID" }, { status: 400 });
    const parsed = await parseJsonBody(req, patchPromoSchema);
    if (!parsed.ok) return parsed.response;
    const p = parsed.data;

    try {
      const [existing] = await db.sql<{
        code: string;
        description: string;
        discount_type: "percent" | "fixed";
        discount_value: number;
        min_spend: number;
        max_uses: number | null;
        expires_at: string | null;
        active: boolean;
      }>`
        SELECT code, description, discount_type, discount_value::float8 AS discount_value,
          min_spend::float8 AS min_spend, max_uses, TO_CHAR(expires_at, 'YYYY-MM-DD') AS expires_at, active
        FROM promos WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
      `;
      if (!existing) return jsonResponse({ error: "Promo not found" }, { status: 404 });

      const nextType = p.discountType ?? existing.discount_type;
      const nextVal = p.discountValue ?? existing.discount_value;
      if (nextType === "percent" && nextVal > 100) {
        return jsonResponse({ error: "Percent discount cannot exceed 100%" }, { status: 400 });
      }

      const [updated] = await db.sql`
        UPDATE promos
        SET
          code = ${p.code ?? existing.code},
          description = ${p.description ?? existing.description},
          discount_type = ${nextType},
          discount_value = ${nextVal},
          min_spend = ${p.minSpend ?? existing.min_spend},
          max_uses = ${p.maxUses !== undefined ? p.maxUses : existing.max_uses},
          expires_at = ${p.expiresAt !== undefined ? p.expiresAt : existing.expires_at}::date,
          active = ${p.active ?? existing.active}
        WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
        RETURNING id, code, description, discount_type AS "discountType",
          discount_value::float8 AS "discountValue", min_spend::float8 AS "minSpend",
          max_uses AS "maxUses", used_count AS "usedCount",
          TO_CHAR(expires_at, 'YYYY-MM-DD') AS "expiresAt", active
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "promo.updated",
        entityType: "promo",
        entityId: id,
        ipAddress: ip,
        metadata: p,
      });
      return jsonResponse({ promo: updated });
    } catch (err) {
      console.error("PATCH /api/promos error:", err);
      return jsonResponse({ error: "Failed to update promo" }, { status: 500 });
    }
  }

  if (req.method === "DELETE" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid promo ID" }, { status: 400 });
    const deleted = await db.sql`
      DELETE FROM promos WHERE id = ${id} AND tenant_id = ${auth.tenant.id} RETURNING id
    `;
    if (deleted.length === 0) return jsonResponse({ error: "Promo not found" }, { status: 404 });
    await recordAudit(db, {
      tenantId: auth.tenant.id,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "promo.deleted",
      entityType: "promo",
      entityId: id,
      ipAddress: ip,
    });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/promos", "/api/promos/:id"],
};
