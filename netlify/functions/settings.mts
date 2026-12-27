import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { hashPassword, requireSession, revokeAllUserSessions, verifyPassword } from "./lib/auth.mts";
import {
  getClientIp,
  jsonResponse,
  parseJsonBody,
  publicCachedJsonResponse,
  safePurgeCacheTags,
  validateStrongPassword,
  verifyCsrfOrigin,
} from "./lib/security.mts";
import { resolvePublicTenant } from "./lib/tenant.mts";

const db = getDatabase();
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

const patchSettingsSchema = z.object({
  businessName: z.string().trim().min(2).max(120).optional(),
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(40).optional(),
  currency: z.enum(["USD", "IDR", "EUR", "SGD"]).optional(),
  taxRate: z.number().finite().min(0).max(50).optional(),
  openTime: z.string().regex(timeRe).optional(),
  closeTime: z.string().regex(timeRe).optional(),
  maxBaysPerSlot: z.number().int().min(1).max(50).optional(),
  currentPassword: z.string().max(200).optional(),
  newPassword: z.string().max(200).optional(),
});

export default async (req: Request, context: Context) => {
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET") {
    try {
      const tenant = await resolvePublicTenant(db, req);
      if (!tenant) return jsonResponse({ error: "Workspace not found" }, { status: 404 });

      const rows = await db.sql`
        SELECT business_name AS "businessName", address, phone,
          currency, tax_rate::float8 AS "taxRate",
          open_time AS "openTime", close_time AS "closeTime",
          max_bays_per_slot AS "maxBaysPerSlot"
        FROM business_settings
        WHERE tenant_id = ${tenant.id}
        LIMIT 1
      `;
      const settings = rows[0] ?? {
        businessName: tenant.name,
        address: "",
        phone: "",
        currency: tenant.currency,
        taxRate: tenant.taxRate,
        openTime: "08:00",
        closeTime: "18:00",
        maxBaysPerSlot: 3,
      };
      return publicCachedJsonResponse(
        { settings },
        {
          ttl: 60,
          swr: 300,
          tags: [`tenant-${tenant.slug}-settings`],
          varyQuery: ["tenant"],
        }
      );
    } catch (err) {
      console.error("GET /api/settings error:", err);
      return jsonResponse({ error: "Failed to load settings" }, { status: 500 });
    }
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "PATCH") {
    const parsed = await parseJsonBody(req, patchSettingsSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    let passwordUpdated = false;
    if (body.newPassword) {
      if (!body.currentPassword) {
        return jsonResponse({ error: "Current password is required to change password" }, { status: 400 });
      }
      const pwErr = validateStrongPassword(body.newPassword);
      if (pwErr) return jsonResponse({ error: pwErr }, { status: 400 });

      const [userRow] = await db.sql<{ password_hash: string }>`
        SELECT password_hash FROM admin_users WHERE id = ${auth.user.id} AND tenant_id = ${auth.tenant.id}
      `;
      if (!userRow || !verifyPassword(body.currentPassword, userRow.password_hash)) {
        return jsonResponse({ error: "Current password is incorrect" }, { status: 401 });
      }

      const hashed = hashPassword(body.newPassword);
      await db.sql`
        UPDATE admin_users
        SET password_hash = ${hashed}, must_change_password = FALSE
        WHERE id = ${auth.user.id} AND tenant_id = ${auth.tenant.id}
      `;
      // Revoke all other active sessions for this user
      await revokeAllUserSessions(db, auth.user.id, auth.session.jti);
      passwordUpdated = true;

      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "auth.password_changed",
        entityType: "admin_user",
        entityId: auth.user.id,
        ipAddress: ip,
      });
    }

    const wantsBusinessUpdate =
      body.businessName !== undefined ||
      body.address !== undefined ||
      body.phone !== undefined ||
      body.currency !== undefined ||
      body.taxRate !== undefined ||
      body.openTime !== undefined ||
      body.closeTime !== undefined ||
      body.maxBaysPerSlot !== undefined;

    if (wantsBusinessUpdate) {
      if (auth.user.role !== "owner" && auth.user.role !== "manager") {
        return jsonResponse({ error: "Forbidden: only owner or manager can update business settings" }, { status: 403 });
      }

      const [existing] = await db.sql<{
        id: number;
        business_name: string;
        address: string;
        phone: string;
        currency: string;
        tax_rate: number;
        open_time: string;
        close_time: string;
        max_bays_per_slot: number;
      }>`SELECT id, business_name, address, phone, currency, tax_rate::float8 AS tax_rate, open_time, close_time, max_bays_per_slot FROM business_settings WHERE tenant_id = ${auth.tenant.id} LIMIT 1`;

      const nextName = body.businessName ?? existing?.business_name ?? auth.tenant.name;
      const nextAddress = body.address ?? existing?.address ?? "";
      const nextPhone = body.phone ?? existing?.phone ?? "";
      const nextCurrency = body.currency ?? existing?.currency ?? auth.tenant.currency;
      const nextTaxRate = body.taxRate ?? existing?.tax_rate ?? auth.tenant.taxRate;
      const nextOpen = body.openTime ?? existing?.open_time ?? "08:00";
      const nextClose = body.closeTime ?? existing?.close_time ?? "18:00";
      const nextMaxBays = body.maxBaysPerSlot ?? existing?.max_bays_per_slot ?? 3;

      let updated;
      if (existing) {
        [updated] = await db.sql`
          UPDATE business_settings
          SET
            business_name = ${nextName},
            address = ${nextAddress},
            phone = ${nextPhone},
            currency = ${nextCurrency},
            tax_rate = ${nextTaxRate},
            open_time = ${nextOpen},
            close_time = ${nextClose},
            max_bays_per_slot = ${nextMaxBays},
            updated_at = NOW()
          WHERE id = ${existing.id} AND tenant_id = ${auth.tenant.id}
          RETURNING business_name AS "businessName", address, phone,
            currency, tax_rate::float8 AS "taxRate",
            open_time AS "openTime", close_time AS "closeTime",
            max_bays_per_slot AS "maxBaysPerSlot"
        `;
      } else {
        [updated] = await db.sql`
          INSERT INTO business_settings (tenant_id, business_name, address, phone, currency, tax_rate, open_time, close_time, max_bays_per_slot)
          VALUES (${auth.tenant.id}, ${nextName}, ${nextAddress}, ${nextPhone}, ${nextCurrency}, ${nextTaxRate}, ${nextOpen}, ${nextClose}, ${nextMaxBays})
          RETURNING business_name AS "businessName", address, phone,
            currency, tax_rate::float8 AS "taxRate",
            open_time AS "openTime", close_time AS "closeTime",
            max_bays_per_slot AS "maxBaysPerSlot"
        `;
      }

      await db.sql`
        UPDATE tenants SET name = ${nextName}, currency = ${nextCurrency}, tax_rate = ${nextTaxRate}
        WHERE id = ${auth.tenant.id}
      `;

      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "settings.updated",
        entityType: "business_settings",
        entityId: auth.tenant.id,
        ipAddress: ip,
        metadata: { currency: nextCurrency, taxRate: nextTaxRate, maxBaysPerSlot: nextMaxBays },
      });
      await safePurgeCacheTags([`tenant-${auth.tenant.slug}-settings`]);

      return jsonResponse({ settings: updated, passwordUpdated });
    }

    return jsonResponse({ ok: true, passwordUpdated });
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: "/api/settings",
};
