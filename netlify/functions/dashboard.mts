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

  if (url.pathname.endsWith("/analytics")) {
    try {
      const vehicleDistribution = await db.sql`
        SELECT COALESCE(NULLIF(vehicle_type, ''), 'sedan') AS name, COUNT(*)::int AS count
        FROM appointments
        WHERE status != 'cancelled'
        GROUP BY vehicle_type
        ORDER BY count DESC
      `;

      const peakHours = await db.sql`
        SELECT appointment_time AS hour, COUNT(*)::int AS bookings
        FROM appointments
        WHERE status != 'cancelled'
        GROUP BY appointment_time
        ORDER BY appointment_time ASC
      `;

      const paymentMethods = await db.sql`
        SELECT method, COUNT(*)::int AS count, COALESCE(SUM(amount)::float8, 0) AS total
        FROM payments
        WHERE status = 'paid'
        GROUP BY method
        ORDER BY total DESC
      `;

      return Response.json({ vehicleDistribution, peakHours, paymentMethods });
    } catch (err) {
      console.error("GET /api/analytics error:", err);
      return Response.json({ error: "Failed to load analytics" }, { status: 500 });
    }
  }

  if (url.pathname.endsWith("/predictions")) {
    try {
      const [avgRow] = await db.sql<{ avgDailyRevenue: number; avgDailyOrders: number }>`
        SELECT
          COALESCE(AVG(daily_rev)::float8, 45.0) AS "avgDailyRevenue",
          COALESCE(AVG(daily_cnt)::float8, 2.0) AS "avgDailyOrders"
        FROM (
          SELECT appointment_date, SUM(price) AS daily_rev, COUNT(*) AS daily_cnt
          FROM appointments
          WHERE status != 'cancelled'
          GROUP BY appointment_date
        ) sub
      `;

      const baseRev = Math.max(avgRow?.avgDailyRevenue ?? 45, 30);
      const baseOrders = Math.max(avgRow?.avgDailyOrders ?? 2, 1);

      const forecast = Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() + i + 1);
        const day = d.getDay();
        const weekendBoost = day === 0 || day === 6 ? 1.35 : 1.0;
        return {
          date: d.toISOString().slice(0, 10),
          dayName: d.toLocaleDateString("en-US", { weekday: "short" }),
          predictedRevenue: Number((baseRev * weekendBoost).toFixed(2)),
          predictedOrders: Math.round(baseOrders * weekendBoost),
        };
      });

      const totalProjectedRevenue = forecast.reduce((acc, f) => acc + f.predictedRevenue, 0);
      const totalProjectedOrders = forecast.reduce((acc, f) => acc + f.predictedOrders, 0);

      return Response.json({
        forecast,
        totalProjectedRevenue: Number(totalProjectedRevenue.toFixed(2)),
        totalProjectedOrders,
      });
    } catch (err) {
      console.error("GET /api/predictions error:", err);
      return Response.json({ error: "Failed to load predictions" }, { status: 500 });
    }
  }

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
        COALESCE((SELECT COUNT(*)::int FROM appointments WHERE status IN ('pending', 'confirmed', 'in_progress')), 0) AS "pendingAppointments"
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
  path: ["/api/dashboard", "/api/reports", "/api/analytics", "/api/predictions"],
};
