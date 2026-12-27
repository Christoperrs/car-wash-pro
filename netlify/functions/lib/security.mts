import crypto from "node:crypto";
import { purgeCache } from "@netlify/cache";
import { z } from "zod";

export const MAX_JSON_BYTES = 64 * 1024; // 64 KB hard cap

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "Cache-Control": "no-store",
};

export function getEnv(key: string): string | undefined {
  const netlifyGlobal = (globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } }).Netlify;
  const fromNetlify = netlifyGlobal?.env?.get?.(key);
  if (fromNetlify !== undefined) return fromNetlify;
  return typeof process !== "undefined" ? process.env[key] : undefined;
}

export function jsonResponse(
  data: unknown,
  init: ResponseInit = {},
  extraHeaders: Record<string, string> = {}
): Response {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), {
    ...init,
    headers,
  });
}

export function publicCachedJsonResponse(
  data: unknown,
  options: {
    ttl: number;
    swr?: number;
    tags: string[];
    varyQuery?: string[];
  }
): Response {
  const swr = options.swr ?? options.ttl * 2;
  const headers: Record<string, string> = {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${options.ttl}, stale-while-revalidate=${swr}`,
    "Netlify-Cache-Tag": options.tags.join(","),
  };
  if (options.varyQuery && options.varyQuery.length > 0) {
    headers["Netlify-Vary"] = `query=${options.varyQuery.join("|")}`;
  }
  return jsonResponse(data, { status: 200 }, headers);
}

export function verifyCsrfOrigin(req: Request): Response | null {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const reqUrl = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || reqUrl.host;

  // Same-origin non-browser / server-to-server calls without Origin/Referer are allowed
  if (!origin && !referer) {
    return null;
  }

  const allowedOriginHost = host.split(",")[0].trim().toLowerCase();
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host.toLowerCase() !== allowedOriginHost) {
        return jsonResponse({ error: "CSRF origin validation failed" }, { status: 403 });
      }
      return null;
    } catch {
      return jsonResponse({ error: "Invalid Origin header" }, { status: 403 });
    }
  }

  if (referer) {
    try {
      const refererUrl = new URL(referer);
      if (refererUrl.host.toLowerCase() !== allowedOriginHost) {
        return jsonResponse({ error: "CSRF referer validation failed" }, { status: 403 });
      }
    } catch {
      return jsonResponse({ error: "Invalid Referer header" }, { status: 403 });
    }
  }
  return null;
}

export async function parseJsonBody<T>(
  req: Request,
  schema: z.ZodType<T>,
  maxBytes: number = MAX_JSON_BYTES
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        response: jsonResponse({ error: "Request body too large" }, { status: 413 }),
      };
    }
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: "Unable to read request body" }, { status: 400 }),
    };
  }

  const byteLength = Buffer.byteLength(rawText, "utf8");
  if (byteLength > maxBytes) {
    return {
      ok: false,
      response: jsonResponse({ error: "Request body too large" }, { status: 413 }),
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = rawText ? JSON.parse(rawText) : {};
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: "Invalid JSON payload" }, { status: 400 }),
    };
  }

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    return {
      ok: false,
      response: jsonResponse(
        {
          error: firstIssue ? `${firstIssue.path.join(".") || "input"}: ${firstIssue.message}` : "Validation failed",
        },
        { status: 400 }
      ),
    };
  }

  return { ok: true, data: result.data };
}

export function parsePositiveInt(raw: string | null | undefined, fallback?: number): number | null {
  if (raw === null || raw === undefined || raw === "") {
    return fallback ?? null;
  }
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function maskName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "***";
  return parts
    .map((part) => {
      if (part.length <= 1) return "*";
      if (part.length === 2) return `${part[0]}*`;
      return `${part[0]}${"*".repeat(Math.min(part.length - 2, 4))}${part[part.length - 1]}`;
    })
    .join(" ");
}

export function maskPlate(plate: string): string {
  const trimmed = plate.trim().toUpperCase();
  if (!trimmed) return "";
  if (trimmed.length <= 3) return "***";
  const prefix = trimmed.slice(0, 2);
  const suffix = trimmed.slice(-2);
  return `${prefix}${"*".repeat(Math.max(2, trimmed.length - 4))}${suffix}`;
}

export function generateBookingCode(): string {
  const bytes = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `PW-${bytes}`;
}

export function generateInvoiceNumber(dateStr?: string): string {
  const day = (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : new Date().toISOString().slice(0, 10)).replace(
    /-/g,
    ""
  );
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `INV-${day}-${rand}`;
}

export function validateStrongPassword(password: string): string | null {
  if (password.length < 10) return "Password must be at least 10 characters long";
  if (!/[a-z]/.test(password)) return "Password must contain at least one lowercase letter";
  if (!/[A-Z]/.test(password)) return "Password must contain at least one uppercase letter";
  if (!/\d/.test(password)) return "Password must contain at least one digit";
  return null;
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const trimmedStart = str.replace(/^[\t\r\n ]+/, "");
  const formulaRisk = /^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(trimmedStart);
  const safe = formulaRisk ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export async function safePurgeCacheTags(tags: string[]): Promise<void> {
  if (!tags.length) return;
  try {
    // Only invoke Netlify cache purge when running in deployed Netlify runtime or token is configured
    const ctx = getEnv("CONTEXT");
    if (!ctx || ctx === "dev") return;
    await purgeCache({ tags });
  } catch (err) {
    console.warn("Cache purge skipped or failed:", err);
  }
}

export function getClientIp(req: Request, contextIp?: string): string {
  if (contextIp) return contextIp;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "";
}

export function computeMembershipTier(totalSpent: number): "Regular" | "Silver" | "Gold" | "VIP" {
  if (totalSpent >= 1000) return "VIP";
  if (totalSpent >= 500) return "Gold";
  if (totalSpent >= 200) return "Silver";
  return "Regular";
}

export function getPaginationParams(url: URL, defaultLimit = 20): { page: number; limit: number; offset: number } {
  const pageRaw = parsePositiveInt(url.searchParams.get("page"), 1) ?? 1;
  const limitRaw = parsePositiveInt(url.searchParams.get("limit"), defaultLimit) ?? defaultLimit;
  const page = Math.max(1, pageRaw);
  const limit = Math.min(100, Math.max(1, limitRaw));
  return { page, limit, offset: (page - 1) * limit };
}
