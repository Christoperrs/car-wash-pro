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
    const rows = await db.sql`
      SELECT id, name, phone, role, active FROM staff ORDER BY id ASC
    `;
    return Response.json({ staff: rows });
  }

  if (req.method === "POST") {
    const body = (await req.json()) as { name?: string; phone?: string; role?: string };
    if (!body.name?.trim()) {
      return Response.json({ error: "Staff name is required" }, { status: 400 });
    }
    const [created] = await db.sql`
      INSERT INTO staff (name, phone, role, active)
      VALUES (${body.name.trim()}, ${body.phone?.trim() || ""}, ${body.role?.trim() || "Washer"}, TRUE)
      RETURNING id, name, phone, role, active
    `;
    return Response.json({ member: created }, { status: 201 });
  }

  if (req.method === "PATCH" && idParam) {
    const id = Number(idParam);
    const body = (await req.json()) as { name?: string; phone?: string; role?: string; active?: boolean };
    const [existing] = await db.sql<{ name: string; phone: string; role: string; active: boolean }>`
      SELECT name, phone, role, active FROM staff WHERE id = ${id}
    `;
    if (!existing) {
      return Response.json({ error: "Staff member not found" }, { status: 404 });
    }
    const [updated] = await db.sql`
      UPDATE staff
      SET
        name = ${body.name?.trim() || existing.name},
        phone = ${body.phone !== undefined ? body.phone.trim() : existing.phone},
        role = ${body.role?.trim() || existing.role},
        active = ${body.active ?? existing.active}
      WHERE id = ${id}
      RETURNING id, name, phone, role, active
    `;
    return Response.json({ member: updated });
  }

  if (req.method === "DELETE" && idParam) {
    await db.sql`DELETE FROM staff WHERE id = ${Number(idParam)}`;
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/staff", "/api/staff/:id"],
};
