import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { getOptionalSession, requireSession } from "./lib/auth.mts";
import {
  getClientIp,
  jsonResponse,
  parseJsonBody,
  parsePositiveInt,
  publicCachedJsonResponse,
  safePurgeCacheTags,
  verifyCsrfOrigin,
} from "./lib/security.mts";
import { resolvePublicTenant } from "./lib/tenant.mts";

const db = getDatabase();

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

const createBranchSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,16}$/),
  name: z.string().trim().min(2).max(100),
  address: z.string().trim().max(300).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  openTime: z.string().regex(timeRe).optional().default("08:00"),
  closeTime: z.string().regex(timeRe).optional().default("18:00"),
  maxBaysPerSlot: z.number().int().min(1).max(50).optional().default(3),
  active: z.boolean().optional().default(true),
});

const patchBranchSchema = createBranchSchema.partial();

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET") {
    try {
      const url = new URL(req.url);
      if (url.searchParams.get("all") === "true") {
        const auth = await getOptionalSession(db, context);
        if (!auth) return jsonResponse({ error: "Unauthorized" }, { status: 401 });
        const rows = await db.sql`
          SELECT id, code, name, address, phone,
            open_time AS "openTime", close_time AS "closeTime",
            max_bays_per_slot AS "maxBaysPerSlot", active
          FROM branches
          WHERE tenant_id = ${auth.tenant.id}
          ORDER BY id ASC
        `;
        return jsonResponse({ branches: rows });
      }

      const tenant = await resolvePublicTenant(db, req);
      if (!tenant) return jsonResponse({ error: "Workspace not found" }, { status: 404 });

      const rows = await db.sql`
        SELECT id, code, name, address, phone,
          open_time AS "openTime", close_time AS "closeTime",
          max_bays_per_slot AS "maxBaysPerSlot", active
        FROM branches
        WHERE tenant_id = ${tenant.id} AND active = TRUE
        ORDER BY id ASC
      `;
      return publicCachedJsonResponse(
        { branches: rows },
        {
          ttl: 60,
          swr: 300,
          tags: [`tenant-${tenant.slug}-branches`],
          varyQuery: ["tenant"],
        }
      );
    } catch (err) {
      console.error("GET /api/branches error:", err);
      return jsonResponse({ error: "Failed to load branches" }, { status: 500 });
    }
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner", "manager"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createBranchSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;
    try {
      const [created] = await db.sql`
        INSERT INTO branches (tenant_id, code, name, address, phone, open_time, close_time, max_bays_per_slot, active)
        VALUES (${auth.tenant.id}, ${b.code}, ${b.name}, ${b.address}, ${b.phone}, ${b.openTime}, ${b.closeTime}, ${b.maxBaysPerSlot}, ${b.active})
        RETURNING id, code, name, address, phone,
          open_time AS "openTime", close_time AS "closeTime",
          max_bays_per_slot AS "maxBaysPerSlot", active
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "branch.created",
        entityType: "branch",
        entityId: (created as { id: number }).id,
        ipAddress: ip,
        metadata: { code: b.code, name: b.name },
      });
      await safePurgeCacheTags([`tenant-${auth.tenant.slug}-branches`]);
      return jsonResponse({ branch: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/branches error:", err);
      return jsonResponse({ error: "Failed to create branch (code may already exist)" }, { status: 409 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid branch ID" }, { status: 400 });
    const parsed = await parseJsonBody(req, patchBranchSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;

    try {
      const [existing] = await db.sql<{
        code: string;
        name: string;
        address: string;
        phone: string;
        open_time: string;
        close_time: string;
        max_bays_per_slot: number;
        active: boolean;
      }>`SELECT code, name, address, phone, open_time, close_time, max_bays_per_slot, active FROM branches WHERE id = ${id} AND tenant_id = ${auth.tenant.id}`;
      if (!existing) return jsonResponse({ error: "Branch not found" }, { status: 404 });

      const [updated] = await db.sql`
        UPDATE branches
        SET
          code = ${b.code ?? existing.code},
          name = ${b.name ?? existing.name},
          address = ${b.address ?? existing.address},
          phone = ${b.phone ?? existing.phone},
          open_time = ${b.openTime ?? existing.open_time},
          close_time = ${b.closeTime ?? existing.close_time},
          max_bays_per_slot = ${b.maxBaysPerSlot ?? existing.max_bays_per_slot},
          active = ${b.active ?? existing.active}
        WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
        RETURNING id, code, name, address, phone,
          open_time AS "openTime", close_time AS "closeTime",
          max_bays_per_slot AS "maxBaysPerSlot", active
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "branch.updated",
        entityType: "branch",
        entityId: id,
        ipAddress: ip,
      });
      await safePurgeCacheTags([`tenant-${auth.tenant.slug}-branches`]);
      return jsonResponse({ branch: updated });
    } catch (err) {
      console.error("PATCH /api/branches error:", err);
      return jsonResponse({ error: "Failed to update branch" }, { status: 500 });
    }
  }

  if (req.method === "DELETE" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid branch ID" }, { status: 400 });
    try {
      const [{ count }] = await db.sql<{ count: number }>`
        SELECT COUNT(*)::int AS count FROM branches WHERE tenant_id = ${auth.tenant.id}
      `;
      if (count <= 1) {
        return jsonResponse({ error: "Cannot delete the last remaining branch" }, { status: 400 });
      }
      const deleted = await db.sql`
        DELETE FROM branches WHERE id = ${id} AND tenant_id = ${auth.tenant.id} RETURNING id
      `;
      if (deleted.length === 0) return jsonResponse({ error: "Branch not found" }, { status: 404 });
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "branch.deleted",
        entityType: "branch",
        entityId: id,
        ipAddress: ip,
      });
      await safePurgeCacheTags([`tenant-${auth.tenant.slug}-branches`]);
      return jsonResponse({ ok: true });
    } catch (err) {
      console.error("DELETE /api/branches error:", err);
      return jsonResponse({ error: "Failed to delete branch" }, { status: 500 });
    }
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/branches", "/api/branches/:id"],
};
