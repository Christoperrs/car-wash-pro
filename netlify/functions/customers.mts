import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { requireSession } from "./lib/auth.mts";
import {
  escapeLike,
  getClientIp,
  getPaginationParams,
  jsonResponse,
  parseJsonBody,
  parsePositiveInt,
  verifyCsrfOrigin,
} from "./lib/security.mts";

const db = getDatabase();

const createCustomerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(5).max(40),
});

const patchCustomerSchema = createCustomerSchema.partial();

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET") {
    const authRes = await requireSession(db, context, ["owner", "manager", "cashier"]);
    if (!authRes.ok) return authRes.response;
    const { auth } = authRes;

    try {
      const url = new URL(req.url);
      const qRaw = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
      const qPattern = qRaw ? `%${escapeLike(qRaw)}%` : null;
      const { page, limit, offset } = getPaginationParams(url, 20);

      const client = await db.pool.connect();
      try {
        const whereSql = qPattern
          ? `tenant_id = $1 AND (LOWER(name) LIKE $2 ESCAPE '\\' OR LOWER(email) LIKE $2 ESCAPE '\\' OR LOWER(phone) LIKE $2 ESCAPE '\\')`
          : `tenant_id = $1`;
        const values = qPattern ? [auth.tenant.id, qPattern] : [auth.tenant.id];

        const countRes = await client.query<{ total: number }>(
          `SELECT COUNT(*)::int AS total FROM customers WHERE ${whereSql}`,
          values
        );
        const total = countRes.rows[0]?.total ?? 0;

        const listRes = await client.query(
          `SELECT id, name, email, phone,
             TO_CHAR(join_date, 'YYYY-MM-DD') AS "joinDate",
             total_spent::float8 AS "totalSpent",
             COALESCE(TO_CHAR(last_visit, 'YYYY-MM-DD'), '-') AS "lastVisit",
             visits,
             loyalty_points AS "loyaltyPoints",
             membership_tier AS "membershipTier"
           FROM customers
           WHERE ${whereSql}
           ORDER BY id DESC
           LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
          [...values, limit, offset]
        );

        return jsonResponse({
          customers: listRes.rows,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("GET /api/customers error:", err);
      return jsonResponse({ error: "Failed to load customers" }, { status: 500 });
    }
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner", "manager", "cashier"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createCustomerSchema);
    if (!parsed.ok) return parsed.response;
    const { name, phone } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    try {
      const [created] = await db.sql`
        INSERT INTO customers (tenant_id, name, email, phone)
        VALUES (${auth.tenant.id}, ${name}, ${email}, ${phone})
        RETURNING id, name, email, phone,
          TO_CHAR(join_date, 'YYYY-MM-DD') AS "joinDate",
          total_spent::float8 AS "totalSpent",
          COALESCE(TO_CHAR(last_visit, 'YYYY-MM-DD'), '-') AS "lastVisit",
          visits, loyalty_points AS "loyaltyPoints", membership_tier AS "membershipTier"
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "customer.created",
        entityType: "customer",
        entityId: (created as { id: number }).id,
        ipAddress: ip,
        metadata: { email },
      });
      return jsonResponse({ customer: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/customers error:", err);
      return jsonResponse({ error: "Failed to create customer (email may already exist)" }, { status: 409 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid customer ID" }, { status: 400 });
    const parsed = await parseJsonBody(req, patchCustomerSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    try {
      const [existing] = await db.sql<{ name: string; email: string; phone: string }>`
        SELECT name, email, phone FROM customers WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
      `;
      if (!existing) return jsonResponse({ error: "Customer not found" }, { status: 404 });

      const [updated] = await db.sql`
        UPDATE customers
        SET
          name = ${body.name ?? existing.name},
          email = ${body.email ? body.email.toLowerCase() : existing.email},
          phone = ${body.phone ?? existing.phone}
        WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
        RETURNING id, name, email, phone,
          TO_CHAR(join_date, 'YYYY-MM-DD') AS "joinDate",
          total_spent::float8 AS "totalSpent",
          COALESCE(TO_CHAR(last_visit, 'YYYY-MM-DD'), '-') AS "lastVisit",
          visits, loyalty_points AS "loyaltyPoints", membership_tier AS "membershipTier"
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "customer.updated",
        entityType: "customer",
        entityId: id,
        ipAddress: ip,
      });
      return jsonResponse({ customer: updated });
    } catch (err) {
      console.error("PATCH /api/customers error:", err);
      return jsonResponse({ error: "Failed to update customer" }, { status: 500 });
    }
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/customers", "/api/customers/:id"],
};
