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

const createServiceSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(2).max(500),
  duration: z.string().trim().min(1).max(50),
  price: z.number().finite().min(0).max(100000),
  category: z.enum(["package", "addon"]).optional().default("package"),
  features: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  popular: z.boolean().optional().default(false),
  available: z.boolean().optional().default(true),
});

const patchServiceSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().min(2).max(500).optional(),
  duration: z.string().trim().min(1).max(50).optional(),
  price: z.number().finite().min(0).max(100000).optional(),
  category: z.enum(["package", "addon"]).optional(),
  features: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  available: z.boolean().optional(),
  popular: z.boolean().optional(),
});

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const ip = getClientIp(req, context.ip);

  if (req.method === "GET") {
    try {
      const url = new URL(req.url);
      const wantAll = url.searchParams.get("all") === "true";
      const category = url.searchParams.get("category");
      const validCategory = category === "package" || category === "addon" ? category : null;

      if (wantAll) {
        const auth = await getOptionalSession(db, context);
        if (!auth) {
          return jsonResponse({ error: "Unauthorized" }, { status: 401 });
        }
        const rows = validCategory
          ? await db.sql`
              SELECT id, slug, category, name, description, duration, price::float8 AS price, features, popular, available
              FROM services
              WHERE tenant_id = ${auth.tenant.id} AND category = ${validCategory}
              ORDER BY category ASC, price ASC
            `
          : await db.sql`
              SELECT id, slug, category, name, description, duration, price::float8 AS price, features, popular, available
              FROM services
              WHERE tenant_id = ${auth.tenant.id}
              ORDER BY category ASC, price ASC
            `;
        return jsonResponse({ services: rows });
      }

      const tenant = await resolvePublicTenant(db, req);
      if (!tenant) {
        return jsonResponse({ error: "Workspace not found" }, { status: 404 });
      }

      const rows = validCategory
        ? await db.sql`
            SELECT id, slug, category, name, description, duration, price::float8 AS price, features, popular, available
            FROM services
            WHERE tenant_id = ${tenant.id} AND available = TRUE AND category = ${validCategory}
            ORDER BY category ASC, price ASC
          `
        : await db.sql`
            SELECT id, slug, category, name, description, duration, price::float8 AS price, features, popular, available
            FROM services
            WHERE tenant_id = ${tenant.id} AND available = TRUE
            ORDER BY category ASC, price ASC
          `;

      return publicCachedJsonResponse(
        { services: rows, tenant: { slug: tenant.slug, name: tenant.name, currency: tenant.currency } },
        {
          ttl: 60,
          swr: 300,
          tags: [`tenant-${tenant.slug}-services`],
          varyQuery: ["tenant", "category"],
        }
      );
    } catch (err) {
      console.error("GET /api/services error:", err);
      return jsonResponse({ error: "Failed to load services" }, { status: 500 });
    }
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const authRes = await requireSession(db, context, ["owner", "manager"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "POST") {
    const parsed = await parseJsonBody(req, createServiceSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    try {
      const slug = body.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      if (!slug) {
        return jsonResponse({ error: "Invalid service name" }, { status: 400 });
      }
      const featuresJson = JSON.stringify(body.features);
      const [created] = await db.sql`
        INSERT INTO services (tenant_id, slug, category, name, description, duration, price, features, popular, available)
        VALUES (${auth.tenant.id}, ${slug}, ${body.category}, ${body.name}, ${body.description}, ${body.duration}, ${body.price}, ${featuresJson}::jsonb, ${body.popular}, ${body.available})
        RETURNING id, slug, category, name, description, duration, price::float8 AS price, features, popular, available
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "service.created",
        entityType: "service",
        entityId: (created as { id: number }).id,
        ipAddress: ip,
        metadata: { name: body.name, category: body.category, price: body.price },
      });
      await safePurgeCacheTags([`tenant-${auth.tenant.slug}-services`]);
      return jsonResponse({ service: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/services error:", err);
      return jsonResponse({ error: "Failed to create service (name may already exist)" }, { status: 409 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid service ID" }, { status: 400 });

    const parsed = await parseJsonBody(req, patchServiceSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    try {
      const [existing] = await db.sql<{
        id: number;
        name: string;
        description: string;
        duration: string;
        price: number;
        category: "package" | "addon";
        features: string[];
        available: boolean;
        popular: boolean;
      }>`
        SELECT id, name, description, duration, price::float8 AS price, category, features, available, popular
        FROM services
        WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
      `;
      if (!existing) {
        return jsonResponse({ error: "Service not found" }, { status: 404 });
      }
      const nextFeatures = JSON.stringify(body.features ?? existing.features ?? []);
      const [updated] = await db.sql`
        UPDATE services
        SET
          name = ${body.name ?? existing.name},
          description = ${body.description ?? existing.description},
          duration = ${body.duration ?? existing.duration},
          price = ${body.price ?? existing.price},
          category = ${body.category ?? existing.category},
          features = ${nextFeatures}::jsonb,
          available = ${body.available ?? existing.available},
          popular = ${body.popular ?? existing.popular}
        WHERE id = ${id} AND tenant_id = ${auth.tenant.id}
        RETURNING id, slug, category, name, description, duration, price::float8 AS price, features, popular, available
      `;
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "service.updated",
        entityType: "service",
        entityId: id,
        ipAddress: ip,
        metadata: body,
      });
      await safePurgeCacheTags([`tenant-${auth.tenant.slug}-services`]);
      return jsonResponse({ service: updated });
    } catch (err) {
      console.error("PATCH /api/services error:", err);
      return jsonResponse({ error: "Failed to update service" }, { status: 500 });
    }
  }

  if (req.method === "DELETE" && idParam) {
    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid service ID" }, { status: 400 });
    try {
      const deleted = await db.sql`
        DELETE FROM services WHERE id = ${id} AND tenant_id = ${auth.tenant.id} RETURNING id, name
      `;
      if (deleted.length === 0) {
        return jsonResponse({ error: "Service not found" }, { status: 404 });
      }
      await recordAudit(db, {
        tenantId: auth.tenant.id,
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: "service.deleted",
        entityType: "service",
        entityId: id,
        ipAddress: ip,
      });
      await safePurgeCacheTags([`tenant-${auth.tenant.slug}-services`]);
      return jsonResponse({ ok: true });
    } catch (err) {
      console.error("DELETE /api/services error:", err);
      return jsonResponse({ error: "Failed to delete service" }, { status: 500 });
    }
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/services", "/api/services/:id"],
};
