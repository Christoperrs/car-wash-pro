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

const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional().default(""),
  role: z.string().trim().min(2).max(50).optional().default("Washer"),
  branchId: z.number().int().positive().nullable().optional(),
  commissionRate: z.number().finite().min(0).max(100).optional().default(10),
  baseSalary: z.number().finite().min(0).max(100000000).optional().default(0),
});

const patchStaffSchema = createStaffSchema.partial().extend({
  active: z.boolean().optional(),
});

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET") {
    const authRes = await requireSession(db, context, ["owner", "manager", "cashier"]);
    if (!authRes.ok) return authRes.response;

    const rows = await db.sql`
      SELECT
        s.id,
        s.name,
        s.phone,
        s.role,
        s.active,
        s.branch_id AS "branchId",
        COALESCE(b.name, 'Main Branch') AS "branchName",
        s.commission_rate::float8 AS "commissionRate",
        s.base_salary::float8 AS "baseSalary",
        COALESCE((
          SELECT COUNT(*)::int FROM appointments a
          WHERE a.tenant_id = s.tenant_id AND a.staff_id = s.id
            AND a.status = 'completed'
            AND a.appointment_date >= DATE_TRUNC('month', CURRENT_DATE)
        ), 0) AS "mtdJobs",
        COALESCE((
          SELECT SUM(a.commission_amount)::float8 FROM appointments a
          WHERE a.tenant_id = s.tenant_id AND a.staff_id = s.id
            AND a.status = 'completed'
            AND a.appointment_date >= DATE_TRUNC('month', CURRENT_DATE)
        ), 0) AS "mtdCommission"
      FROM staff s
      LEFT JOIN branches b ON b.id = s.branch_id
      WHERE s.tenant_id = ${authRes.auth.tenant.id}
      ORDER BY s.id ASC
    `;
    return jsonResponse({ staff: rows });
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner", "manager"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createStaffSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;

    let branchId = b.branchId ?? null;
    if (branchId) {
      const br = await db.sql`SELECT id FROM branches WHERE id = ${branchId} AND tenant_id = ${auth.tenant.id}`;
      if (br.length === 0) return jsonResponse({ error: "Branch not found" }, { status: 404 });
    } else {
      const br = await db.sql<{ id: number }>`SELECT id FROM branches WHERE tenant_id = ${auth.tenant.id} ORDER BY id ASC LIMIT 1`;
      branchId = br[0]?.id ?? null;
    }

    const [created] = await db.sql`
      INSERT INTO staff (tenant_id, branch_id, name, phone, role, commission_rate, base_salary, active)
      VALUES (${auth.tenant.id}, ${branchId}, ${b.name}, ${b.phone}, ${b.role}, ${b.commissionRate}, ${b.baseSalary}, TRUE)
      RETURNING id, name, phone, role, active, branch_id AS "branchId",
        commission_rate::float8 AS "commissionRate", base_salary::float8 AS "baseSalary"
    `;
    await recordAudit(db, {
      tenantId: auth.tenant.id,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "staff.created",
      entityType: "staff",
      entityId: (created as { id: number }).id,
      ipAddress: ip,
      metadata: { name: b.name, role: b.role, commissionRate: b.commissionRate },
    });
    return jsonResponse({ member: created }, { status: 201 });
  }

  if (req.method === "PATCH" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid staff ID" }, { status: 400 });
    const parsed = await parseJsonBody(req, patchStaffSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;

    const [existing] = await db.sql<{
      name: string;
      phone: string;
      role: string;
      branch_id: number | null;
      commission_rate: number;
      base_salary: number;
      active: boolean;
    }>`
      SELECT name, phone, role, branch_id, commission_rate::float8 AS commission_rate, base_salary::float8 AS base_salary, active
      FROM staff WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
    `;
    if (!existing) return jsonResponse({ error: "Staff member not found" }, { status: 404 });

    let nextBranchId = b.branchId !== undefined ? b.branchId : existing.branch_id;
    if (nextBranchId) {
      const br = await db.sql`SELECT id FROM branches WHERE id = ${nextBranchId} AND tenant_id = ${auth.tenant.id}`;
      if (br.length === 0) return jsonResponse({ error: "Branch not found" }, { status: 404 });
    }

    const [updated] = await db.sql`
      UPDATE staff
      SET
        name = ${b.name ?? existing.name},
        phone = ${b.phone ?? existing.phone},
        role = ${b.role ?? existing.role},
        branch_id = ${nextBranchId},
        commission_rate = ${b.commissionRate ?? existing.commission_rate},
        base_salary = ${b.baseSalary ?? existing.base_salary},
        active = ${b.active ?? existing.active}
      WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
      RETURNING id, name, phone, role, active, branch_id AS "branchId",
        commission_rate::float8 AS "commissionRate", base_salary::float8 AS "baseSalary"
    `;
    await recordAudit(db, {
      tenantId: auth.tenant.id,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "staff.updated",
      entityType: "staff",
      entityId: id,
      ipAddress: ip,
    });
    return jsonResponse({ member: updated });
  }

  if (req.method === "DELETE" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid staff ID" }, { status: 400 });
    const deleted = await db.sql`
      DELETE FROM staff WHERE id = ${id} AND tenant_id = ${auth.tenant.id} RETURNING id
    `;
    if (deleted.length === 0) return jsonResponse({ error: "Staff member not found" }, { status: 404 });
    await recordAudit(db, {
      tenantId: auth.tenant.id,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "staff.deleted",
      entityType: "staff",
      entityId: id,
      ipAddress: ip,
    });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/staff", "/api/staff/:id"],
};
