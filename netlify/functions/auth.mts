import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import {
  AuthConfigError,
  COOKIE_NAME,
  DUMMY_PASSWORD_HASH,
  clearSessionCookie,
  createSession,
  hashPassword,
  requireSession,
  revokeSession,
  verifyPassword,
  verifySessionToken,
} from "./lib/auth.mts";
import {
  getClientIp,
  jsonResponse,
  parseJsonBody,
  validateStrongPassword,
  verifyCsrfOrigin,
} from "./lib/security.mts";

const db = getDatabase();

const loginSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
});

const registerSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, "Slug must be 3-40 lowercase letters, numbers, or hyphens"),
  ownerName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  password: z.string().min(10).max(200),
  phone: z.string().trim().max(40).optional().default(""),
  currency: z.enum(["USD", "IDR", "EUR", "SGD"]).optional().default("USD"),
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const action = url.pathname.split("/").pop();
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET" && action === "me") {
    const res = await requireSession(db, context);
    if (!res.ok) return res.response;
    return jsonResponse({
      user: res.auth.user,
      tenant: res.auth.tenant,
    });
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  if (req.method === "POST" && action === "login") {
    const parsed = await parseJsonBody(req, loginSchema);
    if (!parsed.ok) return parsed.response;

    const email = parsed.data.email.toLowerCase();
    const password = parsed.data.password;

    try {
      const rows = await db.sql<{
        id: number;
        tenant_id: number;
        tenant_slug: string;
        tenant_name: string;
        plan: "starter" | "pro" | "enterprise";
        tenant_status: "trial" | "active" | "suspended";
        currency: string;
        tax_rate: number;
        email: string;
        name: string;
        role: "owner" | "manager" | "cashier" | "washer";
        password_hash: string;
        active: boolean;
        must_change_password: boolean;
        failed_login_attempts: number;
        locked_until: string | null;
      }>`
        SELECT
          u.id,
          u.tenant_id,
          t.slug AS tenant_slug,
          t.name AS tenant_name,
          t.plan,
          t.status AS tenant_status,
          t.currency,
          t.tax_rate::float8 AS tax_rate,
          u.email,
          u.name,
          u.role,
          u.password_hash,
          u.active,
          u.must_change_password,
          u.failed_login_attempts,
          u.locked_until
        FROM admin_users u
        JOIN tenants t ON t.id = u.tenant_id
        WHERE LOWER(u.email) = ${email}
        LIMIT 1
      `;

      const user = rows[0];
      if (!user) {
        // Constant-time scrypt execution to prevent timing-based user enumeration
        verifyPassword(password, DUMMY_PASSWORD_HASH);
        await recordAudit(db, {
          tenantId: null,
          actorEmail: email,
          action: "auth.login_failed",
          entityType: "admin_user",
          ipAddress: ip,
          metadata: { reason: "unknown_email" },
        });
        return jsonResponse({ error: "Invalid email or password" }, { status: 401 });
      }

      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorId: user.id,
          actorEmail: user.email,
          action: "auth.login_locked",
          entityType: "admin_user",
          entityId: user.id,
          ipAddress: ip,
        });
        return jsonResponse(
          { error: `Account temporarily locked due to repeated failed attempts. Try again in ${LOCKOUT_MINUTES} minutes.` },
          { status: 429 }
        );
      }

      if (!user.active || user.tenant_status === "suspended") {
        verifyPassword(password, DUMMY_PASSWORD_HASH);
        return jsonResponse({ error: "Account or workspace is suspended" }, { status: 403 });
      }

      const valid = verifyPassword(password, user.password_hash);
      if (!valid) {
        const nextFails = user.failed_login_attempts + 1;
        if (nextFails >= MAX_FAILED_ATTEMPTS) {
          await db.sql`
            UPDATE admin_users
            SET failed_login_attempts = ${nextFails},
                locked_until = NOW() + ${LOCKOUT_MINUTES} * INTERVAL '1 minute'
            WHERE id = ${user.id}
          `;
        } else {
          await db.sql`
            UPDATE admin_users SET failed_login_attempts = ${nextFails} WHERE id = ${user.id}
          `;
        }
        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorId: user.id,
          actorEmail: user.email,
          action: "auth.login_failed",
          entityType: "admin_user",
          entityId: user.id,
          ipAddress: ip,
          metadata: { attempts: nextFails },
        });
        return jsonResponse({ error: "Invalid email or password" }, { status: 401 });
      }

      await db.sql`
        UPDATE admin_users
        SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW()
        WHERE id = ${user.id}
      `;

      await createSession(db, context, req, {
        id: user.id,
        tenantId: user.tenant_id,
        tenantSlug: user.tenant_slug,
        email: user.email,
        name: user.name,
        role: user.role,
      });

      await recordAudit(db, {
        tenantId: user.tenant_id,
        actorId: user.id,
        actorEmail: user.email,
        action: "auth.login_succeeded",
        entityType: "admin_user",
        entityId: user.id,
        ipAddress: ip,
      });

      return jsonResponse({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          mustChangePassword: user.must_change_password,
        },
        tenant: {
          id: user.tenant_id,
          slug: user.tenant_slug,
          name: user.tenant_name,
          plan: user.plan,
          status: user.tenant_status,
          currency: user.currency,
          taxRate: user.tax_rate,
        },
      });
    } catch (err) {
      if (err instanceof AuthConfigError) {
        console.error("Auth configuration error:", err.message);
        return jsonResponse({ error: "Server authentication is misconfigured" }, { status: 500 });
      }
      console.error("Login error:", err);
      return jsonResponse({ error: "Authentication failed" }, { status: 500 });
    }
  }

  if (req.method === "POST" && action === "register") {
    const parsed = await parseJsonBody(req, registerSchema);
    if (!parsed.ok) return parsed.response;

    const { businessName, slug, ownerName, password, phone, currency } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    const pwErr = validateStrongPassword(password);
    if (pwErr) {
      return jsonResponse({ error: pwErr }, { status: 400 });
    }

    try {
      const passwordHash = hashPassword(password);
      const client = await db.pool.connect();
      let createdUser: {
        id: number;
        tenantId: number;
        tenantSlug: string;
        tenantName: string;
        email: string;
        name: string;
        role: "owner";
      };

      try {
        await client.query("BEGIN");

        const existingTenant = await client.query(`SELECT id FROM tenants WHERE slug = $1 LIMIT 1`, [slug]);
        if (existingTenant.rows.length > 0) {
          await client.query("ROLLBACK");
          return jsonResponse({ error: "Workspace slug is already taken" }, { status: 409 });
        }

        const existingEmail = await client.query(`SELECT id FROM admin_users WHERE LOWER(email) = $1 LIMIT 1`, [email]);
        if (existingEmail.rows.length > 0) {
          await client.query("ROLLBACK");
          return jsonResponse({ error: "Email is already registered" }, { status: 409 });
        }

        const tenantRes = await client.query<{ id: number }>(
          `INSERT INTO tenants (slug, name, plan, status, currency, tax_rate, trial_ends_at)
           VALUES ($1, $2, 'pro', 'trial', $3, 0, NOW() + INTERVAL '14 days')
           RETURNING id`,
          [slug, businessName, currency]
        );
        const tenantId = tenantRes.rows[0].id;

        const branchRes = await client.query<{ id: number }>(
          `INSERT INTO branches (tenant_id, code, name, address, phone, open_time, close_time, max_bays_per_slot, active)
           VALUES ($1, 'MAIN', 'Main Branch', '', $2, '08:00', '18:00', 3, TRUE)
           RETURNING id`,
          [tenantId, phone]
        );
        const branchId = branchRes.rows[0].id;

        await client.query(
          `INSERT INTO business_settings (tenant_id, business_name, address, phone, currency, tax_rate, open_time, close_time, max_bays_per_slot)
           VALUES ($1, $2, '', $3, $4, 0, '08:00', '18:00', 3)`,
          [tenantId, businessName, phone, currency]
        );

        await client.query(
          `INSERT INTO services (tenant_id, slug, category, name, description, duration, price, features, popular, available)
           VALUES
             ($1, 'basic', 'package', 'Basic Wash', 'Exterior wash, wheel cleaning, and hand drying', '30 mins', 29.99, '["Exterior wash", "Wheel cleaning", "Hand drying"]'::jsonb, FALSE, TRUE),
             ($1, 'premium', 'package', 'Premium Wash', 'Basic wash plus interior vacuum and dashboard cleaning', '45 mins', 49.99, '["Everything in Basic Wash", "Interior vacuum", "Dashboard cleaning", "Tire dressing"]'::jsonb, TRUE, TRUE),
             ($1, 'ultimate', 'package', 'Ultimate Detail', 'Complete interior and exterior detailing with wax', '3 hours', 149.99, '["Everything in Premium Wash", "Clay bar treatment", "Wax application", "Paint protection"]'::jsonb, FALSE, TRUE),
             ($1, 'clay-bar', 'addon', 'Clay Bar Treatment', 'Deep contaminant removal for smooth paintwork', '30 mins', 39.99, '[]'::jsonb, FALSE, TRUE),
             ($1, 'interior-deep-clean', 'addon', 'Interior Deep Clean', 'Steam sanitization for seats and carpets', '60 mins', 59.99, '[]'::jsonb, FALSE, TRUE)`,
          [tenantId]
        );

        await client.query(
          `INSERT INTO inventory_items (tenant_id, branch_id, sku, name, category, unit, stock, min_stock, unit_cost)
           VALUES
             ($1, $2, 'CHM-SHAMP-01', 'Snow Foam Shampoo', 'Chemical', 'liter', 20, 8, 6.50),
             ($1, $2, 'SUP-MF-01', 'Microfiber Towel', 'Supplies', 'pcs', 30, 10, 2.25)`,
          [tenantId, branchId]
        );

        const userRes = await client.query<{ id: number }>(
          `INSERT INTO admin_users (tenant_id, email, name, role, password_hash, active, must_change_password, last_login_at)
           VALUES ($1, $2, $3, 'owner', $4, TRUE, FALSE, NOW())
           RETURNING id`,
          [tenantId, email, ownerName, passwordHash]
        );

        await client.query("COMMIT");
        createdUser = {
          id: userRes.rows[0].id,
          tenantId,
          tenantSlug: slug,
          tenantName: businessName,
          email,
          name: ownerName,
          role: "owner",
        };
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }

      await createSession(db, context, req, {
        id: createdUser.id,
        tenantId: createdUser.tenantId,
        tenantSlug: createdUser.tenantSlug,
        email: createdUser.email,
        name: createdUser.name,
        role: createdUser.role,
      });

      await recordAudit(db, {
        tenantId: createdUser.tenantId,
        actorId: createdUser.id,
        actorEmail: createdUser.email,
        action: "tenant.registered",
        entityType: "tenant",
        entityId: createdUser.tenantId,
        ipAddress: ip,
        metadata: { slug: createdUser.tenantSlug, plan: "pro", status: "trial" },
      });

      return jsonResponse(
        {
          user: {
            id: createdUser.id,
            email: createdUser.email,
            name: createdUser.name,
            role: createdUser.role,
            mustChangePassword: false,
          },
          tenant: {
            id: createdUser.tenantId,
            slug: createdUser.tenantSlug,
            name: createdUser.tenantName,
            plan: "pro",
            status: "trial",
            currency,
            taxRate: 0,
          },
        },
        { status: 201 }
      );
    } catch (err) {
      if (err instanceof AuthConfigError) {
        console.error("Auth configuration error:", err.message);
        return jsonResponse({ error: "Server authentication is misconfigured" }, { status: 500 });
      }
      console.error("Tenant registration error:", err);
      return jsonResponse({ error: "Registration failed" }, { status: 500 });
    }
  }

  if (req.method === "POST" && action === "logout") {
    const token = context.cookies.get(COOKIE_NAME);
    const payload = verifySessionToken(token);
    if (payload) {
      await revokeSession(db, payload.jti).catch(() => {});
      await recordAudit(db, {
        tenantId: payload.tenantId,
        actorId: payload.userId,
        actorEmail: payload.email,
        action: "auth.logout",
        entityType: "admin_user",
        entityId: payload.userId,
        ipAddress: ip,
      });
    }
    clearSessionCookie(context);
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Not found" }, { status: 404 });
};

export const config: Config = {
  path: ["/api/auth/login", "/api/auth/logout", "/api/auth/me", "/api/auth/register"],
  rateLimit: {
    windowLimit: 15,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
    action: "rate_limit",
  },
};
