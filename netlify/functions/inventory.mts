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

const createItemSchema = z.object({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,32}$/),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60).optional().default("Chemical"),
  unit: z.string().trim().min(1).max(30).optional().default("pcs"),
  stock: z.number().finite().min(0).max(1000000).optional().default(0),
  minStock: z.number().finite().min(0).max(1000000).optional().default(5),
  unitCost: z.number().finite().min(0).max(1000000).optional().default(0),
  branchId: z.number().int().positive().nullable().optional(),
});

const patchItemSchema = createItemSchema.omit({ stock: true }).partial();

const movementSchema = z.object({
  movementType: z.enum(["in", "out", "adjustment"]),
  quantity: z.number().finite().positive().max(1000000),
  unitCost: z.number().finite().min(0).max(1000000).optional(),
  note: z.string().trim().max(300).optional().default(""),
  recordExpense: z.boolean().optional().default(false),
});

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const url = new URL(req.url);
  const ip = getClientIp(req, context.ip);
  const isMovementsRoute = url.pathname.endsWith("/movements");

  if (req.method === "GET") {
    const authRes = await requireSession(db, context, ["owner", "manager", "cashier"]);
    if (!authRes.ok) return authRes.response;
    const { auth } = authRes;

    if (isMovementsRoute && idParam) {
      const id = parsePositiveInt(idParam);
      if (!id) return jsonResponse({ error: "Invalid item ID" }, { status: 400 });
      const rows = await db.sql`
        SELECT m.id, m.item_id AS "itemId", m.movement_type AS "movementType",
          m.quantity::float8 AS quantity, m.unit_cost::float8 AS "unitCost",
          m.note, COALESCE(u.email, 'system') AS "actorEmail",
          m.created_at AS "createdAt"
        FROM inventory_movements m
        LEFT JOIN admin_users u ON u.id = m.actor_id
        WHERE m.tenant_id = ${auth.tenant.id} AND m.item_id = ${id}
        ORDER BY m.created_at DESC
        LIMIT 50
      `;
      return jsonResponse({ movements: rows });
    }

    const items = await db.sql`
      SELECT i.id, i.sku, i.name, i.category, i.unit,
        i.stock::float8 AS stock, i.min_stock::float8 AS "minStock",
        i.unit_cost::float8 AS "unitCost",
        i.branch_id AS "branchId", COALESCE(b.name, 'Main Branch') AS "branchName",
        (i.stock <= i.min_stock) AS "lowStock",
        i.updated_at AS "updatedAt"
      FROM inventory_items i
      LEFT JOIN branches b ON b.id = i.branch_id
      WHERE i.tenant_id = ${auth.tenant.id}
      ORDER BY (i.stock <= i.min_stock) DESC, i.name ASC
    `;

    const recentMovements = await db.sql`
      SELECT m.id, m.item_id AS "itemId", i.name AS "itemName", i.unit,
        m.movement_type AS "movementType", m.quantity::float8 AS quantity,
        m.unit_cost::float8 AS "unitCost", m.note,
        COALESCE(u.email, 'system') AS "actorEmail",
        m.created_at AS "createdAt"
      FROM inventory_movements m
      JOIN inventory_items i ON i.id = m.item_id
      LEFT JOIN admin_users u ON u.id = m.actor_id
      WHERE m.tenant_id = ${auth.tenant.id}
      ORDER BY m.created_at DESC
      LIMIT 25
    `;

    return jsonResponse({ items, recentMovements });
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner", "manager"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "POST" && isMovementsRoute && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid item ID" }, { status: 400 });
    const parsed = await parseJsonBody(req, movementSchema);
    if (!parsed.ok) return parsed.response;
    const m = parsed.data;

    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      const itemRes = await client.query<{
        id: number;
        name: string;
        branch_id: number | null;
        stock: number;
        unit_cost: number;
      }>(
        `SELECT id, name, branch_id, stock::float8 AS stock, unit_cost::float8 AS unit_cost
         FROM inventory_items
         WHERE id = $1 AND tenant_id = $2
         FOR UPDATE`,
        [id, auth.tenant.id]
      );
      const item = itemRes.rows[0];
      if (!item) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: "Inventory item not found" }, { status: 404 });
      }

      const nextStock =
        m.movementType === "in"
          ? item.stock + m.quantity
          : m.movementType === "out"
          ? item.stock - m.quantity
          : m.quantity;

      if (nextStock < 0) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: `Insufficient stock (available: ${item.stock})` }, { status: 400 });
      }

      const cost = m.unitCost ?? item.unit_cost;

      const updRes = await client.query(
        `UPDATE inventory_items
         SET stock = $1, unit_cost = $2, updated_at = NOW()
         WHERE id = $3 AND tenant_id = $4
         RETURNING id, sku, name, category, unit, stock::float8 AS stock, min_stock::float8 AS "minStock",
           unit_cost::float8 AS "unitCost", (stock <= min_stock) AS "lowStock"`,
        [nextStock, cost, id, auth.tenant.id]
      );

      await client.query(
        `INSERT INTO inventory_movements (tenant_id, item_id, movement_type, quantity, unit_cost, note, actor_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [auth.tenant.id, id, m.movementType, m.quantity, cost, m.note, auth.user.id]
      );

      if (m.movementType === "in" && m.recordExpense && cost > 0) {
        const totalCost = Math.round((m.quantity * cost + Number.EPSILON) * 100) / 100;
        await client.query(
          `INSERT INTO expenses (tenant_id, branch_id, category, description, amount, expense_date, actor_id)
           VALUES ($1, $2, 'supplies', $3, $4, CURRENT_DATE, $5)`,
          [auth.tenant.id, item.branch_id, `Restock ${item.name} (${m.quantity})`, totalCost, auth.user.id]
        );
      }

      await client.query("COMMIT");

      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: `inventory.${m.movementType}`,
        entityType: "inventory_item",
        entityId: id,
        ipAddress: ip,
        metadata: { quantity: m.quantity, nextStock, recordExpense: m.recordExpense },
      });

      return jsonResponse({ item: updRes.rows[0] }, { status: 201 });
    } catch (e) {
      await client.query("ROLLBACK");
      console.error("POST movement error:", e);
      return jsonResponse({ error: "Failed to record stock movement" }, { status: 500 });
    } finally {
      client.release();
    }
  }

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createItemSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;

    let branchId = b.branchId ?? null;
    if (!branchId) {
      const br = await db.sql<{ id: number }>`SELECT id FROM branches WHERE tenant_id = ${auth.tenant.id} ORDER BY id ASC LIMIT 1`;
      branchId = br[0]?.id ?? null;
    }

    try {
      const [created] = await db.sql`
        INSERT INTO inventory_items (tenant_id, branch_id, sku, name, category, unit, stock, min_stock, unit_cost)
        VALUES (${auth.tenant.id}, ${branchId}, ${b.sku}, ${b.name}, ${b.category}, ${b.unit}, ${b.stock}, ${b.minStock}, ${b.unitCost})
        RETURNING id, sku, name, category, unit, stock::float8 AS stock, min_stock::float8 AS "minStock",
          unit_cost::float8 AS "unitCost", (stock <= min_stock) AS "lowStock"
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "inventory.created",
        entityType: "inventory_item",
        entityId: (created as { id: number }).id,
        ipAddress: ip,
        metadata: { sku: b.sku, name: b.name },
      });
      return jsonResponse({ item: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/inventory error:", err);
      return jsonResponse({ error: "Failed to create item (SKU may already exist)" }, { status: 409 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid item ID" }, { status: 400 });
    const parsed = await parseJsonBody(req, patchItemSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;

    const [existing] = await db.sql<{
      sku: string;
      name: string;
      category: string;
      unit: string;
      min_stock: number;
      unit_cost: number;
    }>`SELECT sku, name, category, unit, min_stock::float8 AS min_stock, unit_cost::float8 AS unit_cost FROM inventory_items WHERE id = ${id} AND tenant_id = ${auth.tenant.id}`;
    if (!existing) return jsonResponse({ error: "Item not found" }, { status: 404 });

    const [updated] = await db.sql`
      UPDATE inventory_items
      SET
        sku = ${b.sku ?? existing.sku},
        name = ${b.name ?? existing.name},
        category = ${b.category ?? existing.category},
        unit = ${b.unit ?? existing.unit},
        min_stock = ${b.minStock ?? existing.min_stock},
        unit_cost = ${b.unitCost ?? existing.unit_cost},
        updated_at = NOW()
      WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
      RETURNING id, sku, name, category, unit, stock::float8 AS stock, min_stock::float8 AS "minStock",
        unit_cost::float8 AS "unitCost", (stock <= min_stock) AS "lowStock"
    `;
    return jsonResponse({ item: updated });
  }

  if (req.method === "DELETE" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid item ID" }, { status: 400 });
    const deleted = await db.sql`
      DELETE FROM inventory_items WHERE id = ${id} AND tenant_id = ${auth.tenant.id} RETURNING id
    `;
    if (deleted.length === 0) return jsonResponse({ error: "Item not found" }, { status: 404 });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/inventory", "/api/inventory/:id", "/api/inventory/:id/movements"],
};
