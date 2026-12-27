import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { requireSession } from "./lib/auth.mts";
import { jsonResponse } from "./lib/security.mts";

const db = getDatabase();

export default async (req: Request, context: Context) => {
  const authRes = await requireSession(db, context, ["owner", "manager", "cashier"]);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;
  const tenantId = auth.tenant.id;

  const url = new URL(req.url);

  if (url.pathname.endsWith("/analytics")) {
    try {
      const vehicleDistribution = await db.sql`
        SELECT COALESCE(NULLIF(vehicle_type, ''), 'sedan') AS name, COUNT(*)::int AS count
        FROM appointments
        WHERE tenant_id = ${tenantId} AND status <> 'cancelled'
        GROUP BY vehicle_type
        ORDER BY count DESC
      `;

      const peakHours = await db.sql`
        SELECT appointment_time AS hour, COUNT(*)::int AS bookings
        FROM appointments
        WHERE tenant_id = ${tenantId} AND status <> 'cancelled'
        GROUP BY appointment_time
        ORDER BY appointment_time ASC
      `;

      const paymentMethods = await db.sql`
        SELECT method, COUNT(*)::int AS count, COALESCE(SUM(amount)::float8, 0) AS total
        FROM payments
        WHERE tenant_id = ${tenantId} AND status = 'paid'
        GROUP BY method
        ORDER BY total DESC
      `;

      return jsonResponse({ vehicleDistribution, peakHours, paymentMethods });
    } catch (err) {
      console.error("GET /api/analytics error:", err);
      return jsonResponse({ error: "Failed to load analytics" }, { status: 500 });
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
          WHERE tenant_id = ${tenantId} AND status <> 'cancelled'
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

      return jsonResponse({
        forecast,
        totalProjectedRevenue: Number(totalProjectedRevenue.toFixed(2)),
        totalProjectedOrders,
      });
    } catch (err) {
      console.error("GET /api/predictions error:", err);
      return jsonResponse({ error: "Failed to load predictions" }, { status: 500 });
    }
  }

  if (url.pathname.endsWith("/reports")) {
    if (auth.user.role !== "owner" && auth.user.role !== "manager") {
      return jsonResponse({ error: "Forbidden: owner or manager role required" }, { status: 403 });
    }
    const range = url.searchParams.get("range") || "week";
    const days = range === "year" ? 365 : range === "month" ? 30 : 7;

    try {
      const [pnl] = await db.sql<{
        grossRevenue: number;
        discounts: number;
        taxCollected: number;
        totalServices: number;
        avgOrderValue: number;
        newCustomers: number;
        staffCommissions: number;
        operationalExpenses: number;
      }>`
        SELECT
          COALESCE((SELECT SUM(price)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND payment_status = 'paid' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "grossRevenue",
          COALESCE((SELECT SUM(discount_amount)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND status <> 'cancelled' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS discounts,
          COALESCE((SELECT SUM(tax_amount)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND payment_status = 'paid' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "taxCollected",
          COALESCE((SELECT COUNT(*)::int FROM appointments WHERE tenant_id = ${tenantId} AND status <> 'cancelled' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "totalServices",
          COALESCE((SELECT AVG(price)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND status <> 'cancelled' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "avgOrderValue",
          COALESCE((SELECT COUNT(*)::int FROM customers WHERE tenant_id = ${tenantId} AND join_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "newCustomers",
          COALESCE((SELECT SUM(commission_amount)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND status = 'completed' AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "staffCommissions",
          COALESCE((SELECT SUM(amount)::float8 FROM expenses WHERE tenant_id = ${tenantId} AND expense_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'), 0) AS "operationalExpenses"
      `;

      const netProfit =
        Math.round(
          ((pnl.grossRevenue - pnl.operationalExpenses - pnl.staffCommissions) + Number.EPSILON) * 100
        ) / 100;

      const summary = {
        ...pnl,
        totalRevenue: pnl.grossRevenue,
        netProfit,
      };

      const revenueSeries = await db.sql`
        SELECT TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
               COALESCE(SUM(price)::float8, 0) AS revenue
        FROM appointments
        WHERE tenant_id = ${tenantId} AND status <> 'cancelled'
          AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'
        GROUP BY appointment_date
        ORDER BY appointment_date ASC
      `;

      const popularServices = await db.sql`
        SELECT service_name AS name,
               COUNT(*)::int AS orders,
               COALESCE(SUM(price)::float8, 0) AS revenue
        FROM appointments
        WHERE tenant_id = ${tenantId} AND status <> 'cancelled'
          AND appointment_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'
        GROUP BY service_name
        ORDER BY orders DESC
      `;

      const expenseBreakdown = await db.sql`
        SELECT category, COUNT(*)::int AS count, COALESCE(SUM(amount)::float8, 0) AS total
        FROM expenses
        WHERE tenant_id = ${tenantId}
          AND expense_date >= CURRENT_DATE - ${days} * INTERVAL '1 day'
        GROUP BY category
        ORDER BY total DESC
      `;

      return jsonResponse({ summary, revenueSeries, popularServices, expenseBreakdown });
    } catch (err) {
      console.error("GET /api/reports error:", err);
      return jsonResponse({ error: "Failed to load reports" }, { status: 500 });
    }
  }

  // /api/dashboard
  try {
    const [stats] = await db.sql<{
      dailyRevenue: number;
      totalCustomers: number;
      appointmentsToday: number;
      pendingAppointments: number;
      activeQueueCount: number;
      lowStockCount: number;
      monthlyExpenses: number;
      todayExpenses: number;
      todayCommissions: number;
    }>`
      SELECT
        COALESCE((SELECT SUM(price)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND appointment_date = CURRENT_DATE AND status <> 'cancelled'), 0) AS "dailyRevenue",
        COALESCE((SELECT COUNT(*)::int FROM customers WHERE tenant_id = ${tenantId}), 0) AS "totalCustomers",
        COALESCE((SELECT COUNT(*)::int FROM appointments WHERE tenant_id = ${tenantId} AND appointment_date = CURRENT_DATE), 0) AS "appointmentsToday",
        COALESCE((SELECT COUNT(*)::int FROM appointments WHERE tenant_id = ${tenantId} AND status IN ('pending', 'confirmed', 'in_progress')), 0) AS "pendingAppointments",
        COALESCE((SELECT COUNT(*)::int FROM appointments WHERE tenant_id = ${tenantId} AND status = 'in_progress'), 0) AS "activeQueueCount",
        COALESCE((SELECT COUNT(*)::int FROM inventory_items WHERE tenant_id = ${tenantId} AND stock <= min_stock), 0) AS "lowStockCount",
        COALESCE((SELECT SUM(amount)::float8 FROM expenses WHERE tenant_id = ${tenantId} AND expense_date >= DATE_TRUNC('month', CURRENT_DATE)), 0) AS "monthlyExpenses",
        COALESCE((SELECT SUM(amount)::float8 FROM expenses WHERE tenant_id = ${tenantId} AND expense_date = CURRENT_DATE), 0) AS "todayExpenses",
        COALESCE((SELECT SUM(commission_amount)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND appointment_date = CURRENT_DATE AND status = 'completed'), 0) AS "todayCommissions"
    `;

    const netProfitToday =
      Math.round(((stats.dailyRevenue - stats.todayExpenses - stats.todayCommissions) + Number.EPSILON) * 100) / 100;

    const weeklyRevenue = await db.sql`
      SELECT TO_CHAR(d, 'Dy') AS name,
             COALESCE((SELECT SUM(price)::float8 FROM appointments WHERE tenant_id = ${tenantId} AND appointment_date = d::date AND status <> 'cancelled'), 0) AS revenue
      FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') AS d
      ORDER BY d ASC
    `;

    const recentActivity = await db.sql`
      SELECT id, booking_code AS "bookingCode", customer_name AS "customerName",
             service_name AS service, price::float8 AS price, status,
             TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
             appointment_time AS time
      FROM appointments
      WHERE tenant_id = ${tenantId}
      ORDER BY created_at DESC
      LIMIT 6
    `;

    return jsonResponse({
      stats: { ...stats, netProfitToday },
      weeklyRevenue,
      recentActivity,
    });
  } catch (err) {
    console.error("GET /api/dashboard error:", err);
    return jsonResponse({ error: "Failed to load dashboard" }, { status: 500 });
  }
};

export const config: Config = {
  path: ["/api/dashboard", "/api/reports", "/api/analytics", "/api/predictions"],
};
