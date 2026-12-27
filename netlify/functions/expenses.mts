import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { requireSession } from "./lib/auth.mts";
import {
  getClientIp,
  getPaginationParams,
  jsonResponse,
  parseJsonBody,
  parsePositiveInt,
  verifyCsrfOrigin,
} from "./lib/security.mts";

const db = getDatabase();

const CATEGORIES = ["supplies", "utilities", "rent", "payroll", "maintenance", "marketing", "other"] as const;

const createExpenseSchema = z.object({
  category: z.enum(CATEGORIES),
  description: z.string().trim().min(2).max(300),
  amount: z.number().finite().positive().max(100000000),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  branchId: z.number().int().positive().nullable().optional(),
});

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET") {
    const authRes = await requireSession(db, context, ["owner", "manager"]);
    if (!authRes.ok) return authRes.response;
    const { auth } = authRes;

    const url = new URL(req.url);
    const categoryParam = url.searchParams.get("category");
    const validCat = CATEGORIES.includes(categoryParam as (typeof CATEGORIES)[number]) ? categoryParam : null;
    const { page, limit, offset } = getPaginationParams(url, 20);

    const client = await db.pool.connect();
    try {
      const whereSql = validCat ? `e.tenant_id = $1 AND e.category = $2` : `e.tenant_id = $1`;
      const values = validCat ? [auth.tenant.id, validCat] : [auth.tenant.id];

      const countRes = await client.query<{ total: number; totalAmount: number }>(
        `SELECT COUNT(*)::int AS total, COALESCE(SUM(e.amount)::float8, 0) AS "totalAmount"
         FROM expenses e WHERE ${whereSql}`,
        values
      );
      const total = countRes.rows[0]?.total ?? 0;
      const totalAmount = countRes.rows[0]?.totalAmount ?? 0;

      const listRes = await client.query(
        `SELECT e.id, e.category, e.description, e.amount::float8 AS amount,
           TO_CHAR(e.expense_date, 'YYYY-MM-DD') AS "expenseDate",
           e.branch_id AS "branchId", COALESCE(b.name, 'Main Branch') AS "branchName",
           COALESCE(u.email, 'system') AS "actorEmail",
           e.created_at AS "createdAt"
         FROM expenses e
         LEFT JOIN branches b ON b.id = e.branch_id
         LEFT JOIN admin_users u ON u.id = e.actor_id
         WHERE ${whereSql}
         ORDER BY e.expense_date DESC, e.id DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset]
      );

      return jsonResponse({
        expenses: listRes.rows,
        totalAmount,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } finally {
      client.release();
    }
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner", "manager"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createExpenseSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;
    const expenseDate = b.expenseDate || new Date().toISOString().slice(0, 10);

    let branchId = b.branchId ?? null;
    if (!branchId) {
      const br = await db.sql<{ id: number }>`SELECT id FROM branches WHERE tenant_id = ${auth.tenant.id} ORDER BY id ASC LIMIT 1`;
      branchId = br[0]?.id ?? null;
    }

    const [created] = await db.sql`
      INSERT INTO expenses (tenant_id, branch_id, category, description, amount, expense_date, actor_id)
      VALUES (${auth.tenant.id}, ${branchId}, ${b.category}, ${b.description}, ${b.amount}, ${expenseDate}::date, ${auth.user.id})
      RETURNING id, category, description, amount::float8 AS amount,
        TO_CHAR(expense_date, 'YYYY-MM-DD') AS "expenseDate"
    `;
    await recordAudit(db, {
      tenantId: auth.tenant.id,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "expense.created",
      entityType: "expense",
      entityId: (created as { id: number }).id,
      ipAddress: ip,
      metadata: { category: b.category, amount: b.amount },
    });
    return jsonResponse({ expense: created }, { status: 201 });
  }

  if (req.method === "DELETE" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid expense ID" }, { status: 400 });
    const deleted = await db.sql`
      DELETE FROM expenses WHERE id = ${id} AND tenant_id = ${auth.tenant.id} RETURNING id
    `;
    if (deleted.length === 0) return jsonResponse({ error: "Expense not found" }, { status: 404 });
    await recordAudit(db, {
      tenantId: auth.tenant.id,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "expense.deleted",
      entityType: "expense",
      entityId: id,
      ipAddress: ip,
    });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/expenses", "/api/expenses/:id"],
};
