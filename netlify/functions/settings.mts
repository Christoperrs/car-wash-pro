import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { getAdminSession, hashPassword } from "./lib/auth.mts";

const db = getDatabase();

export default async (req: Request, context: Context) => {
  if (req.method === "GET") {
    const rows = await db.sql`
      SELECT business_name AS "businessName", address, phone,
        open_time AS "openTime", close_time AS "closeTime",
        max_bays_per_slot AS "maxBaysPerSlot"
      FROM business_settings
      LIMIT 1
    `;
    return Response.json({
      settings: rows[0] ?? {
        businessName: "ProWash Car Wash & Detailing",
        address: "123 Wash Street, City, State 12345",
        phone: "(555) 123-4567",
        openTime: "08:00",
        closeTime: "18:00",
        maxBaysPerSlot: 3,
      },
    });
  }

  const session = getAdminSession(context);
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (req.method === "PATCH") {
    const body = (await req.json()) as {
      businessName?: string;
      address?: string;
      phone?: string;
      openTime?: string;
      closeTime?: string;
      maxBaysPerSlot?: number;
      newPassword?: string;
    };

    if (body.newPassword && body.newPassword.length >= 6) {
      const hashed = hashPassword(body.newPassword);
      await db.sql`UPDATE admin_users SET password_hash = ${hashed} WHERE id = ${session.userId}`;
    }

    const [existing] = await db.sql<{
      id: number;
      business_name: string;
      address: string;
      phone: string;
      open_time: string;
      close_time: string;
      max_bays_per_slot: number;
    }>`SELECT * FROM business_settings LIMIT 1`;

    if (existing) {
      const [updated] = await db.sql`
        UPDATE business_settings
        SET
          business_name = ${body.businessName?.trim() || existing.business_name},
          address = ${body.address?.trim() || existing.address},
          phone = ${body.phone?.trim() || existing.phone},
          open_time = ${body.openTime || existing.open_time},
          close_time = ${body.closeTime || existing.close_time},
          max_bays_per_slot = ${body.maxBaysPerSlot ?? existing.max_bays_per_slot},
          updated_at = NOW()
        WHERE id = ${existing.id}
        RETURNING business_name AS "businessName", address, phone,
          open_time AS "openTime", close_time AS "closeTime",
          max_bays_per_slot AS "maxBaysPerSlot"
      `;
      return Response.json({ settings: updated });
    }
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: "/api/settings",
};
