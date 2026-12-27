import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { hashPassword, requireSession, revokeAllUserSessions } from "./lib/auth.mts";
import {
  getClientIp,
  getPaginationParams,
  jsonResponse,
  parseJsonBody,
  parsePositiveInt,
  validateStrongPassword,
  verifyCsrfOrigin,
} from "./lib/security.mts";

const db = getDatabase();

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  role: z.enum(["owner", "manager", "cashier", "washer"]),
  password: z.string().min(10).max(200),
});

const patchUserSchema = z.object({
  role: z.enum(["owner", "manager", "cashier", "washer"]).optional(),
  active: z.boolean().optional(),
  name: z.string().trim().min(2).max(100).optional(),
});

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const ip = getClientIp(req, context.ip);
  const idParam = context.params.id;

  if (url.pathname.endsWith("/audit-logs")) {
    if (req.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, { status: 405 });
    }
    const authRes = await requireSession(db, context, ["owner", "manager"]);
    if (!authRes.ok) return authRes.response;
    const { auth } = authRes;
    const { page, limit, offset } = getPaginationParams(url, 30);

    const [{ total }] = await db.sql<{ total: number }>`
      SELECT COUNT(*)::int AS total FROM audit_logs WHERE tenant_id = ${auth.tenant.id}
    `;
    const logs = await db.sql`
      SELECT id, actor_email AS "actorEmail", action,
        entity_type AS "entityType", entity_id AS "entityId",
        ip_address AS "ipAddress", metadata, created_at AS "createdAt"
      FROM audit_logs
      WHERE tenant_id = ${auth.tenant.id}
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    return jsonResponse({
      logs,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  }

  // /api/team - Owner only
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "GET") {
    const members = await db.sql`
      SELECT id, name, email, role, active,
        must_change_password AS "mustChangePassword",
        last_login_at AS "lastLoginAt", created_at AS "createdAt"
      FROM admin_users
      WHERE tenant_id = ${auth.tenant.id}
      ORDER BY id ASC
    `;
    return jsonResponse({ members });
  }

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createUserSchema);
    if (!parsed.ok) return parsed.response;
    const { name, role, password } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    const pwErr = validateStrongPassword(password);
    if (pwErr) return jsonResponse({ error: pwErr }, { status: 400 });

    const passwordHash = hashPassword(password);
    try {
      const [created] = await db.sql`
        INSERT INTO admin_users (tenant_id, name, email, role, password_hash, active, must_change_password)
        VALUES (${auth.tenant.id}, ${name}, ${email}, ${role}, ${passwordHash}, TRUE, FALSE)
        RETURNING id, name, email, role, active, created_at AS "createdAt"
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "team.user_created",
        entityType: "admin_user",
        entityId: (created as { id: number }).id,
        ipAddress: ip,
        metadata: { email, role },
      });
      return jsonResponse({ member: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/team error:", err);
      return jsonResponse({ error: "Failed to create team member (email may already exist)" }, { status: 409 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid user ID" }, { status: 400 });
    const parsed = await parseJsonBody(req, patchUserSchema);
    if (!parsed.ok) return parsed.response;
    const b = parsed.data;

    if (id === auth.user.id && b.active === false) {
      return jsonResponse({ error: "You cannot deactivate your own account" }, { status: 400 });
    }

    const [existing] = await db.sql<{ name: string; role: string; active: boolean }>`
      SELECT name, role, active FROM admin_users WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
    `;
    if (!existing) return jsonResponse({ error: "Team member not found" }, { status: 404 });

    const nextRole = b.role ?? existing.role;
    const nextActive = b.active ?? existing.active;
    const [updated] = await db.sql`
      UPDATE admin_users
      SET name = ${b.name ?? existing.name}, role = ${nextRole}, active = ${nextActive}
      WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
      RETURNING id, name, email, role, active
    `;

    // Immediately revoke sessions on deactivation or role change
    if (nextActive !== existing.active || nextRole !== existing.role) {
      await revokeAllUserSessions(db, id);
    }

    await recordAudit(db, {
      tenantId: auth.tenant.id,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "team.user_updated",
      entityType: "admin_user",
      entityId: id,
      ipAddress: ip,
      metadata: { role: nextRole, active: nextActive },
    });

    return jsonResponse({ member: updated });
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/team", "/api/team/:id", "/api/audit-logs"],
};
