import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { getAdminSession } from "./lib/auth.mts";

const db = getDatabase();

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;

  if (req.method === "GET") {
    try {
      const url = new URL(req.url);
      const includeAll = url.searchParams.get("all") === "true" && Boolean(getAdminSession(context));
      const rows = includeAll
        ? await db.sql`SELECT id, slug, name, description, duration, price::float8 AS price, features, popular, available FROM services ORDER BY price ASC`
        : await db.sql`SELECT id, slug, name, description, duration, price::float8 AS price, features, popular, available FROM services WHERE available = TRUE ORDER BY price ASC`;
      return Response.json({ services: rows });
    } catch (err) {
      console.error("GET /api/services error:", err);
      return Response.json({ error: "Failed to load services" }, { status: 500 });
    }
  }

  const session = getAdminSession(context);
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (req.method === "POST") {
    try {
      const body = (await req.json()) as {
        name?: string;
        description?: string;
        duration?: string;
        price?: number;
        features?: string[];
        popular?: boolean;
        available?: boolean;
      };
      if (!body.name || !body.description || !body.duration || body.price == null) {
        return Response.json({ error: "Missing required fields" }, { status: 400 });
      }
      const slug = body.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      const featuresJson = JSON.stringify(body.features ?? []);
      const [created] = await db.sql`
        INSERT INTO services (slug, name, description, duration, price, features, popular, available)
        VALUES (${slug}, ${body.name}, ${body.description}, ${body.duration}, ${body.price}, ${featuresJson}::jsonb, ${Boolean(body.popular)}, ${body.available ?? true})
        RETURNING id, slug, name, description, duration, price::float8 AS price, features, popular, available
      `;
      return Response.json({ service: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/services error:", err);
      return Response.json({ error: "Failed to create service" }, { status: 500 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    try {
      const id = Number(idParam);
      const body = (await req.json()) as {
        name?: string;
        description?: string;
        duration?: string;
        price?: number;
        available?: boolean;
        popular?: boolean;
      };
      const [existing] = await db.sql<{
        id: number;
        name: string;
        description: string;
        duration: string;
        price: number;
        available: boolean;
        popular: boolean;
      }>`SELECT id, name, description, duration, price::float8 AS price, available, popular FROM services WHERE id = ${id}`;
      if (!existing) {
        return Response.json({ error: "Service not found" }, { status: 404 });
      }
      const [updated] = await db.sql`
        UPDATE services
        SET
          name = ${body.name ?? existing.name},
          description = ${body.description ?? existing.description},
          duration = ${body.duration ?? existing.duration},
          price = ${body.price ?? existing.price},
          available = ${body.available ?? existing.available},
          popular = ${body.popular ?? existing.popular}
        WHERE id = ${id}
        RETURNING id, slug, name, description, duration, price::float8 AS price, features, popular, available
      `;
      return Response.json({ service: updated });
    } catch (err) {
      console.error("PATCH /api/services error:", err);
      return Response.json({ error: "Failed to update service" }, { status: 500 });
    }
  }

  if (req.method === "DELETE" && idParam) {
    try {
      const id = Number(idParam);
      await db.sql`DELETE FROM services WHERE id = ${id}`;
      return Response.json({ ok: true });
    } catch (err) {
      console.error("DELETE /api/services error:", err);
      return Response.json({ error: "Failed to delete service" }, { status: 500 });
    }
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/services", "/api/services/:id"],
};
