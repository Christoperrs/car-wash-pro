import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";

const db = getDatabase();

export default async (req: Request) => {
  const url = new URL(req.url);

  if (url.pathname.endsWith("/availability")) {
    const date = url.searchParams.get("date");
    if (!date) {
      return Response.json({ error: "Date is required" }, { status: 400 });
    }
    try {
      const settingsRows = await db.sql<{
        open_time: string;
        close_time: string;
        max_bays_per_slot: number;
      }>`SELECT open_time, close_time, max_bays_per_slot FROM business_settings LIMIT 1`;

      const settings = settingsRows[0] ?? {
        open_time: "08:00",
        close_time: "18:00",
        max_bays_per_slot: 3,
      };

      const bookedRows = await db.sql<{ time: string; count: number }>`
        SELECT appointment_time AS time, COUNT(*)::int AS count
        FROM appointments
        WHERE appointment_date = ${date}::date AND status != 'cancelled'
        GROUP BY appointment_time
      `;
      const counts = new Map(bookedRows.map((r) => [r.time, r.count]));

      const openHour = parseInt(settings.open_time.split(":")[0] || "8", 10);
      const closeHour = parseInt(settings.close_time.split(":")[0] || "18", 10);
      const slots: Array<{ time: string; remaining: number; available: boolean }> = [];

      for (let h = openHour; h < closeHour; h++) {
        const timeStr = `${String(h).padStart(2, "0")}:00`;
        const used = counts.get(timeStr) ?? 0;
        const remaining = Math.max(0, settings.max_bays_per_slot - used);
        slots.push({ time: timeStr, remaining, available: remaining > 0 });
      }

      return Response.json({ date, slots, maxBays: settings.max_bays_per_slot });
    } catch (err) {
      console.error("GET /api/availability error:", err);
      return Response.json({ error: "Failed to check availability" }, { status: 500 });
    }
  }

  // GET /api/track?id=123&query=email_or_plate
  const idParam = url.searchParams.get("id");
  const query = url.searchParams.get("query")?.trim().toLowerCase();

  if (!idParam && !query) {
    return Response.json({ error: "Provide booking ID or email/plate number" }, { status: 400 });
  }

  try {
    let rows;
    if (idParam && query) {
      rows = await db.sql`
        SELECT id, customer_name AS "customerName", service_name AS service,
          plate_number AS "plateNumber", staff_name AS "staffName",
          TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
          appointment_time AS time, vehicle_type AS "vehicleType",
          status, payment_status AS "paymentStatus", price::float8 AS price
        FROM appointments
        WHERE id = ${Number(idParam)}
          AND (LOWER(customer_email) = ${query} OR LOWER(plate_number) = ${query})
        LIMIT 1
      `;
    } else if (idParam) {
      rows = await db.sql`
        SELECT id, customer_name AS "customerName", service_name AS service,
          plate_number AS "plateNumber", staff_name AS "staffName",
          TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
          appointment_time AS time, vehicle_type AS "vehicleType",
          status, payment_status AS "paymentStatus", price::float8 AS price
        FROM appointments
        WHERE id = ${Number(idParam)}
        LIMIT 1
      `;
    } else {
      rows = await db.sql`
        SELECT id, customer_name AS "customerName", service_name AS service,
          plate_number AS "plateNumber", staff_name AS "staffName",
          TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
          appointment_time AS time, vehicle_type AS "vehicleType",
          status, payment_status AS "paymentStatus", price::float8 AS price
        FROM appointments
        WHERE LOWER(customer_email) = ${query!} OR LOWER(plate_number) = ${query!}
        ORDER BY created_at DESC
        LIMIT 5
      `;
    }

    return Response.json({ bookings: rows });
  } catch (err) {
    console.error("GET /api/track error:", err);
    return Response.json({ error: "Failed to look up booking" }, { status: 500 });
  }
};

export const config: Config = {
  path: ["/api/track", "/api/availability"],
};
