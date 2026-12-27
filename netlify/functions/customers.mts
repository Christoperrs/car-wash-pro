import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { getAdminSession } from "./lib/auth.mts";

const db = getDatabase();

export default async (req: Request, context: Context) => {
  const session = getAdminSession(context);
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const idParam = context.params.id;

  if (req.method === "GET") {
    try {
      const url = new URL(req.url);
      const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
      const rows = q
        ? await db.sql`
            SELECT id, name, email, phone,
              TO_CHAR(join_date, 'YYYY-MM-DD') AS "joinDate",
              total_spent::float8 AS "totalSpent",
              COALESCE(TO_CHAR(last_visit, 'YYYY-MM-DD'), '-') AS "lastVisit",
              visits
            FROM customers
            WHERE LOWER(name) LIKE ${"%" + q + "%"}
               OR LOWER(email) LIKE ${"%" + q + "%"}
               OR LOWER(phone) LIKE ${"%" + q + "%"}
            ORDER BY id DESC
          `
        : await db.sql`
            SELECT id, name, email, phone,
              TO_CHAR(join_date, 'YYYY-MM-DD') AS "joinDate",
              total_spent::float8 AS "totalSpent",
              COALESCE(TO_CHAR(last_visit, 'YYYY-MM-DD'), '-') AS "lastVisit",
              visits
            FROM customers
            ORDER BY id DESC
          `;
      return Response.json({ customers: rows });
    } catch (err) {
      console.error("GET /api/customers error:", err);
      return Response.json({ error: "Failed to load customers" }, { status: 500 });
    }
  }

  if (req.method === "POST") {
    try {
      const body = (await req.json()) as { name?: string; email?: string; phone?: string };
      const name = body.name?.trim();
      const email = body.email?.trim().toLowerCase();
      const phone = body.phone?.trim();
      if (!name || !email || !phone) {
        return Response.json({ error: "Name, email, and phone are required" }, { status: 400 });
      }
      const [created] = await db.sql`
        INSERT INTO customers (name, email, phone)
        VALUES (${name}, ${email}, ${phone})
        RETURNING id, name, email, phone,
          TO_CHAR(join_date, 'YYYY-MM-DD') AS "joinDate",
          total_spent::float8 AS "totalSpent",
          COALESCE(TO_CHAR(last_visit, 'YYYY-MM-DD'), '-') AS "lastVisit",
          visits
      `;
      return Response.json({ customer: created }, { status: 201 });
    } catch (err) {
      console.error("POST /api/customers error:", err);
      return Response.json({ error: "Failed to create customer (email may already exist)" }, { status: 500 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    try {
      const id = Number(idParam);
      const body = (await req.json()) as { name?: string; email?: string; phone?: string };
      const [existing] = await db.sql<{ name: string; email: string; phone: string }>`
        SELECT name, email, phone FROM customers WHERE id = ${id}
      `;
      if (!existing) {
        return Response.json({ error: "Customer not found" }, { status: 404 });
      }
      const [updated] = await db.sql`
        UPDATE customers
        SET
          name = ${body.name?.trim() || existing.name},
          email = ${body.email?.trim().toLowerCase() || existing.email},
          phone = ${body.phone?.trim() || existing.phone}
        WHERE id = ${id}
        RETURNING id, name, email, phone,
          TO_CHAR(join_date, 'YYYY-MM-DD') AS "joinDate",
          total_spent::float8 AS "totalSpent",
          COALESCE(TO_CHAR(last_visit, 'YYYY-MM-DD'), '-') AS "lastVisit",
          visits
      `;
      return Response.json({ customer: updated });
    } catch (err) {
      console.error("PATCH /api/customers error:", err);
      return Response.json({ error: "Failed to update customer" }, { status: 500 });
    }
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/customers", "/api/customers/:id"],
};
