import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { getAdminSession } from "./lib/auth.mts";

const db = getDatabase();

export default async (req: Request, context: Context) => {
  const session = getAdminSession(context);
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  if (url.pathname.endsWith("/reports")) {
    const range = url.searchParams.get("range") || "week";
    const days = range === "year" ? 365 : range === "month" ? 30 : 7;

    try {
      const [summary] = await db.sql<{
        totalRevenue: number;
        totalServices: number;
        avgOrderValue: number;
        newCustomers: number;
      }>`
        SELECT
          COALESCE((SELECT SUM(price)::float8 FROM appointments WHERE status = 'completed' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "totalRevenue",
          COALESCE((SELECT COUNT(*)::int FROM appointments WHERE status != 'cancelled' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "totalServices",
          COALESCE((SELECT AVG(price)::float8 FROM appointments WHERE status != 'cancelled' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "avgOrderValue",
          COALESCE((SELECT COUNT(*)::int FROM customers WHERE join_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "newCustomers"
      `;

      const revenueSeries = await db.sql`
        SELECT TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
               COALESCE(SUM(price)::float8, 0) AS revenue
        FROM appointments
        WHERE status != 'cancelled'
          AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'
        GROUP BY appointment_date
        ORDER BY appointment_date ASC
      `;

      const popularServices = await db.sql`
        SELECT service_name AS name,
               COUNT(*)::int AS orders,
               COALESCE(SUM(price)::float8, 0) AS revenue
        FROM appointments
        WHERE status != 'cancelled'
          AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'
        GROUP BY service_name
        ORDER BY orders DESC
      `;

      return Response.json({ summary, revenueSeries, popularServices });
    } catch (err) {
      console.error("GET /api/reports error:", err);
      return Response.json({ error: "Failed to load reports" }, { status: 500 });
    }
  }

  // /api/dashboard
  try {
    const [stats] = await db.sql<{
      dailyRevenue: number;
      totalCustomers: number;
      appointmentsToday: number;
      pendingAppointments: number;
    }>`
      SELECT
        COALESCE((SELECT SUM(price)::float8 FROM appointments WHERE appointment_date = CURRENT_DATE AND status != 'cancelled'), 0) AS "dailyRevenue",
        COALESCE((SELECT COUNT(*)::int FROM customers), 0) AS "totalCustomers",
        COALESCE((SELECT COUNT(*)::int FROM appointments WHERE appointment_date = CURRENT_DATE), 0) AS "appointmentsToday",
        COALESCE((SELECT COUNT(*)::int FROM appointments WHERE status = 'pending'), 0) AS "pendingAppointments"
    `;

    const weeklyRevenue = await db.sql`
      SELECT TO_CHAR(d, 'Dy') AS name,
             COALESCE((SELECT SUM(price)::float8 FROM appointments WHERE appointment_date = d::date AND status != 'cancelled'), 0) AS revenue
      FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') AS d
      ORDER BY d ASC
    `;

    const recentActivity = await db.sql`
      SELECT id, customer_name AS "customerName", service_name AS service,
             price::float8 AS price, status,
             TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
             appointment_time AS time
      FROM appointments
      ORDER BY created_at DESC
      LIMIT 5
    `;

    return Response.json({ stats, weeklyRevenue, recentActivity });
  } catch (err) {
    console.error("GET /api/dashboard error:", err);
    return Response.json({ error: "Failed to load dashboard" }, { status: 500 });
  }
};

export const config: Config = {
  path: ["/api/dashboard", "/api/reports"],
};
