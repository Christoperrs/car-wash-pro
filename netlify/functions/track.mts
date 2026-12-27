import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import {
  jsonResponse,
  maskName,
  maskPlate,
  parseJsonBody,
  parsePositiveInt,
} from "./lib/security.mts";
import { resolvePublicTenant } from "./lib/tenant.mts";

const db = getDatabase();
const dateRe = /^\d{4}-\d{2}-\d{2}$/;

const validatePromoSchema = z.object({
  tenant: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/).optional(),
  code: z.string().trim().toUpperCase().min(2).max(32),
  subtotal: z.number().finite().positive().max(100000),
});

export default async (req: Request) => {
  const url = new URL(req.url);

  if (url.pathname.endsWith("/promos/validate")) {
    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, { status: 405 });
    }
    const parsed = await parseJsonBody(req, validatePromoSchema);
    if (!parsed.ok) return parsed.response;

    try {
      const publicUrl = new URL(req.url);
      if (parsed.data.tenant) publicUrl.searchParams.set("tenant", parsed.data.tenant);
      const tenant = await resolvePublicTenant(db, new Request(publicUrl.toString(), { headers: req.headers }));
      if (!tenant) return jsonResponse({ error: "Workspace not found" }, { status: 404 });

      const rows = await db.sql<{
        code: string;
        description: string;
        discount_type: "percent" | "fixed";
        discount_value: number;
        min_spend: number;
        max_uses: number | null;
        used_count: number;
        expires_at: string | null;
        active: boolean;
      }>`
        SELECT code, description, discount_type, discount_value::float8 AS discount_value,
          min_spend::float8 AS min_spend, max_uses, used_count,
          TO_CHAR(expires_at, 'YYYY-MM-DD') AS expires_at, active
        FROM promos
        WHERE tenant_id = ${tenant.id} AND UPPER(code) = ${parsed.data.code}
        LIMIT 1
      `;
      const promo = rows[0];
      const today = new Date().toISOString().slice(0, 10);

      if (!promo || !promo.active) {
        return jsonResponse({ valid: false, error: "Promo code not found or inactive" }, { status: 404 });
      }
      if (promo.expires_at && promo.expires_at < today) {
        return jsonResponse({ valid: false, error: "Promo code has expired" }, { status: 400 });
      }
      if (promo.max_uses !== null && promo.used_count >= promo.max_uses) {
        return jsonResponse({ valid: false, error: "Promo code usage limit reached" }, { status: 400 });
      }
      if (parsed.data.subtotal < promo.min_spend) {
        return jsonResponse(
          { valid: false, error: `Minimum spend of ${promo.min_spend.toFixed(2)} required` },
          { status: 400 }
        );
      }

      const discountAmount =
        promo.discount_type === "percent"
          ? Math.round(parsed.data.subtotal * promo.discount_value) / 100
          : Math.min(parsed.data.subtotal, promo.discount_value);

      return jsonResponse({
        valid: true,
        promo: {
          code: promo.code,
          description: promo.description,
          discountType: promo.discount_type,
          discountValue: promo.discount_value,
          discountAmount: Math.round((discountAmount + Number.EPSILON) * 100) / 100,
        },
      });
    } catch (err) {
      console.error("POST /api/promos/validate error:", err);
      return jsonResponse({ error: "Failed to validate promo code" }, { status: 500 });
    }
  }

  if (url.pathname.endsWith("/availability")) {
    const date = url.searchParams.get("date");
    if (!date || !dateRe.test(date)) {
      return jsonResponse({ error: "Valid date (YYYY-MM-DD) is required" }, { status: 400 });
    }
    try {
      const tenant = await resolvePublicTenant(db, req);
      if (!tenant) return jsonResponse({ error: "Workspace not found" }, { status: 404 });

      const branchId = parsePositiveInt(url.searchParams.get("branchId"));
      const branchRows = branchId
        ? await db.sql<{ id: number; open_time: string; close_time: string; max_bays_per_slot: number }>`
            SELECT id, open_time, close_time, max_bays_per_slot
            FROM branches
            WHERE id = ${branchId} AND tenant_id = ${tenant.id} AND active = TRUE
            LIMIT 1
          `
        : await db.sql<{ id: number; open_time: string; close_time: string; max_bays_per_slot: number }>`
            SELECT id, open_time, close_time, max_bays_per_slot
            FROM branches
            WHERE tenant_id = ${tenant.id} AND active = TRUE
            ORDER BY id ASC
            LIMIT 1
          `;

      const branch = branchRows[0];
      const openTime = branch?.open_time ?? "08:00";
      const closeTime = branch?.close_time ?? "18:00";
      const maxBays = branch?.max_bays_per_slot ?? 3;

      const bookedRows = branch
        ? await db.sql<{ time: string; count: number }>`
            SELECT appointment_time AS time, COUNT(*)::int AS count
            FROM appointments
            WHERE tenant_id = ${tenant.id}
              AND branch_id = ${branch.id}
              AND appointment_date = ${date}::date
              AND status <> 'cancelled'
            GROUP BY appointment_time
          `
        : await db.sql<{ time: string; count: number }>`
            SELECT appointment_time AS time, COUNT(*)::int AS count
            FROM appointments
            WHERE tenant_id = ${tenant.id}
              AND appointment_date = ${date}::date
              AND status <> 'cancelled'
            GROUP BY appointment_time
          `;

      const counts = new Map(bookedRows.map((r) => [r.time, r.count]));
      const openHour = parseInt(openTime.split(":")[0] || "8", 10);
      const closeHour = parseInt(closeTime.split(":")[0] || "18", 10);
      const slots: Array<{ time: string; remaining: number; available: boolean }> = [];

      for (let h = openHour; h < closeHour; h++) {
        const timeStr = `${String(h).padStart(2, "0")}:00`;
        const used = counts.get(timeStr) ?? 0;
        const remaining = Math.max(0, maxBays - used);
        slots.push({ time: timeStr, remaining, available: remaining > 0 });
      }

      return jsonResponse({ date, branchId: branch?.id ?? null, slots, maxBays });
    } catch (err) {
      console.error("GET /api/availability error:", err);
      return jsonResponse({ error: "Failed to check availability" }, { status: 500 });
    }
  }

  // GET /api/track?code=PW-XXXXXXXX&verify=email_or_plate
  const code = url.searchParams.get("code")?.trim().toUpperCase() || "";
  const verify = url.searchParams.get("verify")?.trim().toLowerCase() || "";

  if (!/^PW-[A-F0-9]{8}$/.test(code) || verify.length < 3) {
    return jsonResponse(
      { error: "Please provide both a valid Booking Code (e.g. PW-1A2B3C4D) and your email or plate number" },
      { status: 400 }
    );
  }

  try {
    const rows = await db.sql<{
      bookingCode: string;
      invoiceNumber: string;
      branchName: string;
      customerName: string;
      service: string;
      plateNumber: string;
      staffName: string;
      date: string;
      time: string;
      vehicleType: string;
      status: string;
      paymentStatus: string;
      price: number;
    }>`
      SELECT
        a.booking_code AS "bookingCode",
        COALESCE(a.invoice_number, '') AS "invoiceNumber",
        COALESCE(b.name, 'Main Branch') AS "branchName",
        a.customer_name AS "customerName",
        a.service_name AS service,
        a.plate_number AS "plateNumber",
        a.staff_name AS "staffName",
        TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
        a.appointment_time AS time,
        a.vehicle_type AS "vehicleType",
        a.status,
        a.payment_status AS "paymentStatus",
        a.price::float8 AS price
      FROM appointments a
      LEFT JOIN branches b ON b.id = a.branch_id
      WHERE a.booking_code = ${code}
        AND (LOWER(a.customer_email) = ${verify} OR LOWER(a.plate_number) = ${verify})
      LIMIT 1
    `;

    // Mask PII in public tracking responses
    const masked = rows.map((r) => ({
      ...r,
      customerName: maskName(r.customerName),
      plateNumber: maskPlate(r.plateNumber),
    }));

    return jsonResponse({ bookings: masked });
  } catch (err) {
    console.error("GET /api/track error:", err);
    return jsonResponse({ error: "Failed to look up booking" }, { status: 500 });
  }
};

export const config: Config = {
  path: ["/api/track", "/api/availability", "/api/promos/validate"],
  rateLimit: {
    windowLimit: 30,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
    action: "rate_limit",
  },
};
