import crypto from "node:crypto";
import type { Context } from "@netlify/functions";
import type { getDatabase } from "@netlify/database";
import { getEnv, jsonResponse } from "./security.mts";

type DbClient = ReturnType<typeof getDatabase>;

export const COOKIE_NAME = "prowash_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

export type UserRole = "owner" | "manager" | "cashier" | "washer";

export interface SessionPayload {
  jti: string;
  userId: number;
  tenantId: number;
  tenantSlug: string;
  email: string;
  name: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedContext {
  session: SessionPayload;
  user: {
    id: number;
    email: string;
    name: string;
    role: UserRole;
    mustChangePassword: boolean;
  };
  tenant: {
    id: number;
    slug: string;
    name: string;
    plan: "starter" | "pro" | "enterprise";
    status: "trial" | "active" | "suspended";
    currency: string;
    taxRate: number;
  };
}

export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

// Precomputed dummy scrypt hash to prevent timing-based user enumeration on unknown email login
export const DUMMY_PASSWORD_HASH =
  "dummy000000000000000000000000000:" +
  crypto.scryptSync("never-matches-dummy-value", "dummy000000000000000000000000000", 64).toString("hex");

const DEV_FALLBACK_SECRET = crypto.createHash("sha256").update("prowash-local-dev-only-secret").digest("hex");

export function getAuthSecret(): string {
  const configured = getEnv("AUTH_SECRET");
  const ctx = getEnv("CONTEXT");
  const isHosted = ctx === "production" || ctx === "deploy-preview" || ctx === "branch-deploy";

  if (configured && configured.length >= 32) {
    return configured;
  }

  if (isHosted) {
    throw new AuthConfigError("AUTH_SECRET environment variable must be configured with at least 32 characters");
  }

  if (configured && configured.length > 0) {
    throw new AuthConfigError("AUTH_SECRET must be at least 32 characters long");
  }

  return DEV_FALLBACK_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(hash, "hex");
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: Omit<SessionPayload, "exp">, ttlMs: number = SESSION_TTL_MS): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const data = Buffer.from(JSON.stringify(full)).toString("base64url");
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  let expected: string;
  try {
    expected = crypto.createHmac("sha256", getAuthSecret()).update(data).digest("base64url");
  } catch {
    return null;
  }
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now() || !parsed.jti || !parsed.userId || !parsed.tenantId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setSessionCookie(context: Context, token: string): void {
  const ctx = getEnv("CONTEXT");
  context.cookies.set({
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: ctx === "production" || ctx === "deploy-preview" || ctx === "branch-deploy",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(context: Context): void {
  context.cookies.delete({
    name: COOKIE_NAME,
    path: "/",
  });
}

export async function createSession(
  db: DbClient,
  context: Context,
  req: Request,
  user: { id: number; tenantId: number; tenantSlug: string; email: string; name: string; role: UserRole }
): Promise<string> {
  const jti = crypto.randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const ip = context.ip || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "";
  const userAgent = (req.headers.get("user-agent") || "").slice(0, 300);

  await db.sql`
    INSERT INTO user_sessions (jti, user_id, tenant_id, ip_address, user_agent, expires_at)
    VALUES (${jti}, ${user.id}, ${user.tenantId}, ${ip}, ${userAgent}, ${expiresAt.toISOString()}::timestamp)
  `;

  const token = signSessionToken({
    jti,
    userId: user.id,
    tenantId: user.tenantId,
    tenantSlug: user.tenantSlug,
    email: user.email,
    name: user.name,
    role: user.role,
  });

  setSessionCookie(context, token);
  return token;
}

export async function revokeSession(db: DbClient, jti: string): Promise<void> {
  await db.sql`UPDATE user_sessions SET revoked_at = NOW() WHERE jti = ${jti} AND revoked_at IS NULL`;
}

export async function revokeAllUserSessions(db: DbClient, userId: number, exceptJti?: string): Promise<void> {
  if (exceptJti) {
    await db.sql`
      UPDATE user_sessions
      SET revoked_at = NOW()
      WHERE user_id = ${userId} AND jti <> ${exceptJti} AND revoked_at IS NULL
    `;
  } else {
    await db.sql`
      UPDATE user_sessions
      SET revoked_at = NOW()
      WHERE user_id = ${userId} AND revoked_at IS NULL
    `;
  }
}

export async function getOptionalSession(db: DbClient, context: Context): Promise<AuthenticatedContext | null> {
  const token = context.cookies.get(COOKIE_NAME);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  try {
    const rows = await db.sql<{
      user_id: number;
      email: string;
      name: string;
      role: UserRole;
      active: boolean;
      must_change_password: boolean;
      tenant_id: number;
      tenant_slug: string;
      tenant_name: string;
      plan: "starter" | "pro" | "enterprise";
      tenant_status: "trial" | "active" | "suspended";
      currency: string;
      tax_rate: number;
    }>`
      SELECT
        u.id AS user_id,
        u.email,
        u.name,
        u.role,
        u.active,
        u.must_change_password,
        t.id AS tenant_id,
        t.slug AS tenant_slug,
        t.name AS tenant_name,
        t.plan,
        t.status AS tenant_status,
        t.currency,
        t.tax_rate::float8 AS tax_rate
      FROM user_sessions s
      JOIN admin_users u ON u.id = s.user_id
      JOIN tenants t ON t.id = s.tenant_id
      WHERE s.jti = ${payload.jti}
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()
        AND u.active = TRUE
        AND t.status <> 'suspended'
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return null;

    return {
      session: {
        ...payload,
        role: row.role,
        tenantId: row.tenant_id,
        tenantSlug: row.tenant_slug,
        email: row.email,
        name: row.name,
      },
      user: {
        id: row.user_id,
        email: row.email,
        name: row.name,
        role: row.role,
        mustChangePassword: row.must_change_password,
      },
      tenant: {
        id: row.tenant_id,
        slug: row.tenant_slug,
        name: row.tenant_name,
        plan: row.plan,
        status: row.tenant_status,
        currency: row.currency,
        taxRate: row.tax_rate,
      },
    };
  } catch (err) {
    console.error("Session lookup error:", err);
    return null;
  }
}

export async function requireSession(
  db: DbClient,
  context: Context,
  allowedRoles?: UserRole[]
): Promise<{ ok: true; auth: AuthenticatedContext } | { ok: false; response: Response }> {
  const auth = await getOptionalSession(db, context);
  if (!auth) {
    return {
      ok: false,
      response: jsonResponse({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(auth.user.role)) {
    return {
      ok: false,
      response: jsonResponse({ error: "Forbidden: insufficient role permissions" }, { status: 403 }),
    };
  }
  return { ok: true, auth };
}
