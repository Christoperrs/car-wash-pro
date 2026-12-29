import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { getOptionalSession, requireSession } from "./lib/auth.mts";
import {
  computeMembershipTier,
  escapeLike,
  generateBookingCode,
  generateInvoiceNumber,
  getClientIp,
  getPaginationParams,
  jsonResponse,
  parseJsonBody,
  parsePositiveInt,
  verifyCsrfOrigin,
} from "./lib/security.mts";
import { resolvePublicTenant } from "./lib/tenant.mts";

const db = getDatabase();

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

const createAppointmentSchema = z.object({
  tenant: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/).optional(),
  branchId: z.number().int().positive().nullable().optional(),
  service: z.string().trim().min(1).max(120).optional(),
  serviceId: z.number().int().positive().optional(),
  addonIds: z.array(z.number().int().positive()).max(15).optional().default([]),
  promoCode: z.string().trim().toUpperCase().max(32).optional().default(""),
  date: z.string().regex(dateRe, "Date must be YYYY-MM-DD"),
  time: z.string().regex(timeRe, "Time must be HH:MM"),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(5).max(40),
  vehicleType: z.enum(["sedan", "suv", "truck", "van", "hatchback", "motorcycle"]).optional().default("sedan"),
  plateNumber: z.string().trim().max(30).optional().default(""),
  brandModel: z.string().trim().max(80).optional().default(""),
  color: z.string().trim().max(40).optional().default(""),
  notes: z.string().trim().max(500).optional().default(""),
  source: z.enum(["online", "walk_in"]).optional().default("online"),
  staffId: z.number().int().positive().nullable().optional(),
  markPaid: z.boolean().optional().default(false),
  paymentMethod: z.enum(["cash", "qris", "transfer", "card"]).optional().default("cash"),
});

const patchAppointmentSchema = z.object({
  status: z.enum(["pending", "confirmed", "in_progress", "completed", "cancelled"]).optional(),
  staffId: z.number().int().positive().nullable().optional(),
  paymentStatus: z.enum(["unpaid", "paid", "refunded"]).optional(),
  paymentMethod: z.enum(["cash", "qris", "transfer", "card"]).optional(),
});

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;
  const ip = getClientIp(req, context.ip);

  if (req.method === "POST") {
    const csrfErr = verifyCsrfOrigin(req);
    if (csrfErr) return csrfErr;

    const parsed = await parseJsonBody(req, createAppointmentSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    if (!body.service && !body.serviceId) {
      return jsonResponse({ error: "Service selection is required" }, { status: 400 });
    }

    const auth = await getOptionalSession(db, context);
    const isPosStaff =
      Boolean(auth) && (auth!.user.role === "owner" || auth!.user.role === "manager" || auth!.user.role === "cashier");

    // Walk-in POS and immediate mark-paid require authenticated cashier/manager/owner
    const source = body.source === "walk_in" && isPosStaff ? "walk_in" : "online";
    const markPaid = body.markPaid && isPosStaff;

    if (body.source === "walk_in" && !isPosStaff) {
      return jsonResponse({ error: "Forbidden: walk-in POS requires authenticated staff" }, { status: 403 });
    }

    // Determine tenant context
    let tenantId: number;
    let tenantTaxRate = 0;
    if (auth && source === "walk_in") {
      tenantId = auth.tenant.id;
      tenantTaxRate = auth.tenant.taxRate;
    } else {
      const publicUrl = new URL(req.url);
      if (body.tenant) publicUrl.searchParams.set("tenant", body.tenant);
      const tenant = await resolvePublicTenant(db, new Request(publicUrl.toString(), { headers: req.headers }));
      if (!tenant) return jsonResponse({ error: "Workspace not found" }, { status: 404 });
      tenantId = tenant.id;
      tenantTaxRate = tenant.taxRate;
    }

    const idempotencyKeyRaw = req.headers.get("idempotency-key")?.trim() || "";
    const idempotencyKey = idempotencyKeyRaw.length >= 8 && idempotencyKeyRaw.length <= 128 ? idempotencyKeyRaw : null;

    const email = body.email.toLowerCase();
    const plateNumber = (body.plateNumber ?? "").toUpperCase();

    try {
      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");

        if (idempotencyKey) {
          await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
            `idemp:${tenantId}:${idempotencyKey}`,
          ]);
          const existingIdemp = await client.query(
            `SELECT a.id, a.booking_code AS "bookingCode", a.invoice_number AS "invoiceNumber",
               a.branch_id AS "branchId", b.name AS "branchName", a.source,
               a.customer_id AS "customerId", a.customer_name AS "customerName",
               a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
               a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
               a.addons_json AS addons, a.promo_code AS "promoCode",
               a.subtotal::float8 AS subtotal, a.discount_amount::float8 AS "discountAmount",
               a.tax_amount::float8 AS "taxAmount", a.price::float8 AS price,
               a.staff_id AS "staffId", a.staff_name AS "staffName",
               TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
               a.appointment_time AS time, a.vehicle_type AS "vehicleType",
               a.notes, a.status, a.payment_status AS "paymentStatus",
               COALESCE(p.method, 'cash') AS "paymentMethod"
             FROM appointments a
             LEFT JOIN branches b ON b.id = a.branch_id
             LEFT JOIN payments p ON p.appointment_id = a.id
             WHERE a.tenant_id = $1 AND a.idempotency_key = $2
             LIMIT 1`,
            [tenantId, idempotencyKey]
          );
          if (existingIdemp.rows.length > 0) {
            await client.query("COMMIT");
            return jsonResponse({ appointment: existingIdemp.rows[0], idempotentReplay: true }, { status: 200 });
          }
        }

        // Resolve branch (and max bays per slot)
        let branchRow: { id: number; name: string; max_bays_per_slot: number } | undefined;
        if (body.branchId) {
          const brRes = await client.query<{ id: number; name: string; max_bays_per_slot: number }>(
            `SELECT id, name, max_bays_per_slot FROM branches WHERE id = $1 AND tenant_id = $2 AND active = TRUE LIMIT 1`,
            [body.branchId, tenantId]
          );
          branchRow = brRes.rows[0];
        } else {
          const brRes = await client.query<{ id: number; name: string; max_bays_per_slot: number }>(
            `SELECT id, name, max_bays_per_slot FROM branches WHERE tenant_id = $1 AND active = TRUE ORDER BY id ASC LIMIT 1`,
            [tenantId]
          );
          branchRow = brRes.rows[0];
        }
        const branchId = branchRow?.id ?? null;
        const maxBays = branchRow?.max_bays_per_slot ?? 3;

        // Concurrency guard: serialize bookings for same tenant + branch + date + time slot
        const lockKey = `slot:${tenantId}:${branchId ?? 0}:${body.date}:${body.time}`;
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [lockKey]);

        if (source === "online") {
          const slotCountRes = await client.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM appointments
             WHERE tenant_id = $1
               AND (branch_id = $2 OR ($2::int IS NULL AND branch_id IS NULL))
               AND appointment_date = $3::date
               AND appointment_time = $4
               AND status <> 'cancelled'`,
            [tenantId, branchId, body.date, body.time]
          );
          if ((slotCountRes.rows[0]?.cnt ?? 0) >= maxBays) {
            await client.query("ROLLBACK");
            return jsonResponse(
              { error: "Selected time slot is fully booked. Please choose another time." },
              { status: 409 }
            );
          }
        }

        // Resolve primary package service (100% server-side pricing)
        const svcRes = body.serviceId
          ? await client.query<{ id: number; name: string; price: number }>(
              `SELECT id, name, price::float8 AS price
               FROM services
               WHERE id = $1 AND tenant_id = $2 AND available = TRUE
               LIMIT 1`,
              [body.serviceId, tenantId]
            )
          : await client.query<{ id: number; name: string; price: number }>(
              `SELECT id, name, price::float8 AS price
               FROM services
               WHERE (slug = $1 OR LOWER(name) = LOWER($1))
                 AND tenant_id = $2 AND available = TRUE
               LIMIT 1`,
              [body.service!, tenantId]
            );
        const service = svcRes.rows[0];
        if (!service) {
          await client.query("ROLLBACK");
          return jsonResponse({ error: "Selected service not found" }, { status: 404 });
        }

        // Resolve add-on services server-side
        let addons: Array<{ id: number; name: string; price: number }> = [];
        const requestedAddonIds = body.addonIds ?? [];
        if (requestedAddonIds.length > 0) {
          const uniqueAddonIds = Array.from(new Set(requestedAddonIds));
          const addonRes = await client.query<{ id: number; name: string; price: number }>(
            `SELECT id, name, price::float8 AS price
             FROM services
             WHERE tenant_id = $1 AND category = 'addon' AND available = TRUE AND id = ANY($2::int[])`,
            [tenantId, uniqueAddonIds]
          );
          addons = addonRes.rows;
        }

        const addonsTotal = addons.reduce((acc, a) => acc + Number(a.price), 0);
        const subtotal = round2(Number(service.price) + addonsTotal);

        // Server-side promo validation & redemption
        let discountAmount = 0;
        let appliedPromoCode = "";
        if (body.promoCode) {
          const promoRes = await client.query<{
            id: number;
            code: string;
            discount_type: "percent" | "fixed";
            discount_value: number;
            min_spend: number;
            max_uses: number | null;
            used_count: number;
            expires_at: string | null;
            active: boolean;
          }>(
            `SELECT id, code, discount_type, discount_value::float8 AS discount_value,
               min_spend::float8 AS min_spend, max_uses, used_count,
               TO_CHAR(expires_at, 'YYYY-MM-DD') AS expires_at, active
             FROM promos
             WHERE tenant_id = $1 AND UPPER(code) = $2
             FOR UPDATE`,
            [tenantId, body.promoCode]
          );
          const promo = promoRes.rows[0];
          const today = new Date().toISOString().slice(0, 10);
          if (
            promo &&
            promo.active &&
            (!promo.expires_at || promo.expires_at >= today) &&
            (promo.max_uses === null || promo.used_count < promo.max_uses) &&
            subtotal >= promo.min_spend
          ) {
            discountAmount =
              promo.discount_type === "percent"
                ? round2((subtotal * promo.discount_value) / 100)
                : round2(Math.min(subtotal, promo.discount_value));
            appliedPromoCode = promo.code;
            await client.query(`UPDATE promos SET used_count = used_count + 1 WHERE id = $1`, [promo.id]);
          } else if (source === "walk_in") {
            await client.query("ROLLBACK");
            return jsonResponse({ error: "Promo code is invalid, expired, or does not meet minimum spend" }, { status: 400 });
          }
        }

        const taxableBase = Math.max(0, subtotal - discountAmount);
        const taxAmount = round2((taxableBase * tenantTaxRate) / 100);
        const finalTotal = round2(taxableBase + taxAmount);

        // Resolve optional staff assignment for POS
        let staffId: number | null = null;
        let staffName = "";
        let staffCommissionRate = 0;
        if (isPosStaff && body.staffId) {
          const stRes = await client.query<{ id: number; name: string; commission_rate: number }>(
            `SELECT id, name, commission_rate::float8 AS commission_rate
             FROM staff
             WHERE id = $1 AND tenant_id = $2
             LIMIT 1`,
            [body.staffId, tenantId]
          );
          if (stRes.rows[0]) {
            staffId = stRes.rows[0].id;
            staffName = stRes.rows[0].name;
            staffCommissionRate = stRes.rows[0].commission_rate;
          }
        }

        const initialStatus = source === "walk_in" && markPaid ? "completed" : source === "walk_in" ? "confirmed" : "pending";
        const initialPaymentStatus = markPaid ? "paid" : "unpaid";
        const commissionAmount = initialStatus === "completed" && staffId ? round2((finalTotal * staffCommissionRate) / 100) : 0;

        // Upsert customer scoped to tenant
        const custRes = await client.query<{ id: number; total_spent: number; loyalty_points: number }>(
          `INSERT INTO customers (tenant_id, name, email, phone, join_date, total_spent, last_visit, visits, loyalty_points, membership_tier)
           VALUES ($1, $2, $3, $4, CURRENT_DATE, 0, $5::date, 1, 0, 'Regular')
           ON CONFLICT (tenant_id, email) DO UPDATE SET
             name = EXCLUDED.name,
             phone = EXCLUDED.phone,
             last_visit = EXCLUDED.last_visit,
             visits = customers.visits + 1
           RETURNING id, total_spent::float8 AS total_spent, loyalty_points`,
          [tenantId, body.name, email, body.phone, body.date]
        );
        const customer = custRes.rows[0];

        let vehicleId: number | null = null;
        if (plateNumber) {
          const vehRes = await client.query<{ id: number }>(
            `INSERT INTO vehicles (tenant_id, customer_id, plate_number, brand_model, vehicle_type, color)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (customer_id, plate_number) DO UPDATE SET
               brand_model = COALESCE(NULLIF(EXCLUDED.brand_model, ''), vehicles.brand_model),
               vehicle_type = EXCLUDED.vehicle_type,
               color = COALESCE(NULLIF(EXCLUDED.color, ''), vehicles.color)
             RETURNING id`,
            [tenantId, customer.id, plateNumber, body.brandModel, body.vehicleType, body.color]
          );
          vehicleId = vehRes.rows[0].id;
        }

        const bookingCode = generateBookingCode();
        const invoiceNumber = generateInvoiceNumber(body.date);
        const addonsJson = JSON.stringify(addons);

        const apptRes = await client.query<{ id: number }>(
          `INSERT INTO appointments (
             tenant_id, branch_id, booking_code, invoice_number, source,
             customer_id, customer_name, customer_email, customer_phone,
             vehicle_id, plate_number, service_id, service_name, addons_json,
             promo_code, subtotal, discount_amount, tax_amount, price,
             staff_id, staff_name, commission_amount, idempotency_key,
             appointment_date, appointment_time, vehicle_type, notes,
             status, payment_status
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9,
             $10, $11, $12, $13, $14::jsonb,
             $15, $16, $17, $18, $19,
             $20, $21, $22, $23,
             $24::date, $25, $26, $27,
             $28, $29
           )
           RETURNING id`,
          [
            tenantId,
            branchId,
            bookingCode,
            invoiceNumber,
            source,
            customer.id,
            body.name,
            email,
            body.phone,
            vehicleId,
            plateNumber,
            service.id,
            service.name,
            addonsJson,
            appliedPromoCode,
            subtotal,
            discountAmount,
            taxAmount,
            finalTotal,
            staffId,
            staffName,
            commissionAmount,
            idempotencyKey,
            body.date,
            body.time,
            body.vehicleType,
            body.notes,
            initialStatus,
            initialPaymentStatus,
          ]
        );
        const appointmentId = apptRes.rows[0].id;

        await client.query(
          `INSERT INTO payments (tenant_id, appointment_id, amount, method, status, paid_at)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'paid' THEN NOW() ELSE NULL END)`,
          [tenantId, appointmentId, finalTotal, body.paymentMethod, initialPaymentStatus]
        );

        if (markPaid) {
          const nextSpent = round2(customer.total_spent + finalTotal);
          const earnedPoints = Math.max(0, Math.floor(finalTotal / 10));
          const nextTier = computeMembershipTier(nextSpent);
          await client.query(
            `UPDATE customers
             SET total_spent = $1, loyalty_points = loyalty_points + $2, membership_tier = $3
             WHERE id = $4`,
            [nextSpent, earnedPoints, nextTier, customer.id]
          );
        }

        const fullRes = await client.query(
          `SELECT a.id, a.booking_code AS "bookingCode", a.invoice_number AS "invoiceNumber",
             a.branch_id AS "branchId", b.name AS "branchName", a.source,
             a.customer_id AS "customerId", a.customer_name AS "customerName",
             a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
             a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
             a.addons_json AS addons, a.promo_code AS "promoCode",
             a.subtotal::float8 AS subtotal, a.discount_amount::float8 AS "discountAmount",
             a.tax_amount::float8 AS "taxAmount", a.price::float8 AS price,
             a.commission_amount::float8 AS "commissionAmount",
             a.staff_id AS "staffId", a.staff_name AS "staffName",
             TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
             a.appointment_time AS time, a.vehicle_type AS "vehicleType",
             a.notes, a.status, a.payment_status AS "paymentStatus",
             COALESCE(p.method, 'cash') AS "paymentMethod"
           FROM appointments a
           LEFT JOIN branches b ON b.id = a.branch_id
           LEFT JOIN payments p ON p.appointment_id = a.id
           WHERE a.id = $1`,
          [appointmentId]
        );

        await client.query("COMMIT");

        await recordAudit(db, {
          tenantId,
          actorId: auth?.user.id ?? null,
          actorEmail: auth?.user.email ?? email,
          action: source === "walk_in" ? "pos.order_created" : "appointment.booked",
          entityType: "appointment",
          entityId: appointmentId,
          ipAddress: ip,
          metadata: { bookingCode, finalTotal, promoCode: appliedPromoCode, markPaid },
        });

        return jsonResponse({ appointment: fullRes.rows[0] }, { status: 201 });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("POST /api/appointments error:", err);
      return jsonResponse({ error: "Failed to create appointment" }, { status: 500 });
    }
  }

  // Authenticated GET / PATCH
  const authRes = await requireSession(db, context);
  if (!authRes.ok) return authRes.response;
  const { auth } = authRes;

  if (req.method === "GET") {
    try {
      const url = new URL(req.url);
      const dateParam = url.searchParams.get("date");
      const date = dateParam && dateRe.test(dateParam) ? dateParam : null;
      const statusParam = url.searchParams.get("status");
      const validStatuses = ["pending", "confirmed", "in_progress", "completed", "cancelled"];
      const status = statusParam && validStatuses.includes(statusParam) ? statusParam : null;
      const branchId = parsePositiveInt(url.searchParams.get("branchId"));
      const qRaw = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
      const qPattern = qRaw ? `%${escapeLike(qRaw)}%` : null;
      const { page, limit, offset } = getPaginationParams(url, 20);

      const conditions: string[] = ["a.tenant_id = $1"];
      const values: unknown[] = [auth.tenant.id];

      if (date) {
        values.push(date);
        conditions.push(`a.appointment_date = $${values.length}::date`);
      }
      if (status) {
        values.push(status);
        conditions.push(`a.status = $${values.length}`);
      }
      if (branchId) {
        values.push(branchId);
        conditions.push(`a.branch_id = $${values.length}`);
      }
      if (qPattern) {
        values.push(qPattern);
        conditions.push(
          `(LOWER(a.customer_name) LIKE $${values.length} ESCAPE '\\' OR LOWER(a.plate_number) LIKE $${values.length} ESCAPE '\\' OR LOWER(a.booking_code) LIKE $${values.length} ESCAPE '\\' OR LOWER(a.invoice_number) LIKE $${values.length} ESCAPE '\\')`
        );
      }

      const whereSql = conditions.join(" AND ");
      const client = await db.pool.connect();
      try {
        const countRes = await client.query<{ total: number }>(
          `SELECT COUNT(*)::int AS total FROM appointments a WHERE ${whereSql}`,
          values
        );
        const total = countRes.rows[0]?.total ?? 0;

        const listValues = [...values, limit, offset];
        const rowsRes = await client.query(
          `SELECT a.id, a.booking_code AS "bookingCode", a.invoice_number AS "invoiceNumber",
             a.branch_id AS "branchId", b.name AS "branchName", a.source,
             a.customer_id AS "customerId", a.customer_name AS "customerName",
             a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
             a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
             a.addons_json AS addons, a.promo_code AS "promoCode",
             a.subtotal::float8 AS subtotal, a.discount_amount::float8 AS "discountAmount",
             a.tax_amount::float8 AS "taxAmount", a.price::float8 AS price,
             a.commission_amount::float8 AS "commissionAmount",
             a.staff_id AS "staffId", a.staff_name AS "staffName",
             TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
             a.appointment_time AS time, a.vehicle_type AS "vehicleType",
             a.notes, a.status, a.payment_status AS "paymentStatus",
             COALESCE(p.method, 'cash') AS "paymentMethod"
           FROM appointments a
           LEFT JOIN branches b ON b.id = a.branch_id
           LEFT JOIN payments p ON p.appointment_id = a.id
           WHERE ${whereSql}
           ORDER BY a.appointment_date DESC, a.appointment_time DESC, a.id DESC
           LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
          listValues
        );

        return jsonResponse({
          appointments: rowsRes.rows,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("GET /api/appointments error:", err);
      return jsonResponse({ error: "Failed to load appointments" }, { status: 500 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    const csrfErr = verifyCsrfOrigin(req);
    if (csrfErr) return csrfErr;

    const id = parsePositiveInt(idParam);
    if (!id) return jsonResponse({ error: "Invalid appointment ID" }, { status: 400 });

    const parsed = await parseJsonBody(req, patchAppointmentSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    // RBAC: washers may only update operational wash status (not payments or staff reassignment)
    if (auth.user.role === "washer") {
      if (body.paymentStatus !== undefined || body.paymentMethod !== undefined || body.staffId !== undefined) {
        return jsonResponse({ error: "Forbidden: washers can only update wash status" }, { status: 403 });
      }
      if (body.status === "cancelled") {
        return jsonResponse({ error: "Forbidden: washers cannot cancel bookings" }, { status: 403 });
      }
    }

    try {
      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        const prevRes = await client.query<{
          status: string;
          payment_status: string;
          customer_id: number | null;
          staff_id: number | null;
          staff_name: string;
          price: number;
          commission_amount: number;
        }>(
          `SELECT status, payment_status, customer_id, staff_id, staff_name, price::float8 AS price, commission_amount::float8 AS commission_amount
           FROM appointments
           WHERE id = $1 AND tenant_id = $2
           FOR UPDATE`,
          [id, auth.tenant.id]
        );
        const prev = prevRes.rows[0];
        if (!prev) {
          await client.query("ROLLBACK");
          return jsonResponse({ error: "Appointment not found" }, { status: 404 });
        }

        let nextStaffId = prev.staff_id;
        let nextStaffName = prev.staff_name;
        let commissionRate = 0;

        if (body.staffId !== undefined) {
          if (body.staffId === null) {
            nextStaffId = null;
            nextStaffName = "";
          } else {
            const stRes = await client.query<{ id: number; name: string; commission_rate: number }>(
              `SELECT id, name, commission_rate::float8 AS commission_rate
               FROM staff
               WHERE id = $1 AND tenant_id = $2`,
              [body.staffId, auth.tenant.id]
            );
            if (!stRes.rows[0]) {
              await client.query("ROLLBACK");
              return jsonResponse({ error: "Staff member not found" }, { status: 404 });
            }
            nextStaffId = stRes.rows[0].id;
            nextStaffName = stRes.rows[0].name;
            commissionRate = stRes.rows[0].commission_rate;
          }
        } else if (nextStaffId) {
          const stRes = await client.query<{ commission_rate: number }>(
            `SELECT commission_rate::float8 AS commission_rate FROM staff WHERE id = $1 AND tenant_id = $2`,
            [nextStaffId, auth.tenant.id]
          );
          commissionRate = stRes.rows[0]?.commission_rate ?? 0;
        }

        const nextStatus = body.status ?? prev.status;
        const canAutoPay = auth.user.role !== "washer";
        const nextPaymentStatus =
          body.paymentStatus ??
          (canAutoPay && nextStatus === "completed" && prev.payment_status === "unpaid" ? "paid" : prev.payment_status);

        const nextCommission =
          nextStatus === "completed" && nextStaffId ? round2((prev.price * commissionRate) / 100) : 0;

        await client.query(
          `UPDATE appointments
           SET status = $1, staff_id = $2, staff_name = $3, payment_status = $4, commission_amount = $5, updated_at = NOW()
           WHERE id = $6 AND tenant_id = $7`,
          [nextStatus, nextStaffId, nextStaffName, nextPaymentStatus, nextCommission, id, auth.tenant.id]
        );

        await client.query(
          `INSERT INTO payments (tenant_id, appointment_id, amount, method, status, paid_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'paid' THEN NOW() ELSE NULL END, NOW())
           ON CONFLICT (appointment_id) DO UPDATE SET
             method = COALESCE($6, payments.method),
             status = $5,
             paid_at = CASE WHEN $5 = 'paid' THEN COALESCE(payments.paid_at, NOW()) ELSE NULL END,
             updated_at = NOW()`,
          [auth.tenant.id, id, prev.price, body.paymentMethod ?? "cash", nextPaymentStatus, body.paymentMethod ?? null]
        );

        if (prev.customer_id && prev.payment_status !== nextPaymentStatus) {
          const custRes = await client.query<{ total_spent: number; loyalty_points: number }>(
            `SELECT total_spent::float8 AS total_spent, loyalty_points FROM customers WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
            [prev.customer_id, auth.tenant.id]
          );
          const cust = custRes.rows[0];
          if (cust) {
            const pointDelta = Math.max(0, Math.floor(prev.price / 10));
            let nextSpent = cust.total_spent;
            let nextPoints = cust.loyalty_points;
            if (prev.payment_status !== "paid" && nextPaymentStatus === "paid") {
              nextSpent = round2(nextSpent + prev.price);
              nextPoints += pointDelta;
            } else if (prev.payment_status === "paid" && nextPaymentStatus !== "paid") {
              nextSpent = round2(Math.max(0, nextSpent - prev.price));
              nextPoints = Math.max(0, nextPoints - pointDelta);
            }
            const nextTier = computeMembershipTier(nextSpent);
            await client.query(
              `UPDATE customers SET total_spent = $1, loyalty_points = $2, membership_tier = $3 WHERE id = $4 AND tenant_id = $5`,
              [nextSpent, nextPoints, nextTier, prev.customer_id, auth.tenant.id]
            );
          }
        }

        const updRes = await client.query(
          `SELECT a.id, a.booking_code AS "bookingCode", a.invoice_number AS "invoiceNumber",
             a.branch_id AS "branchId", b.name AS "branchName", a.source,
             a.customer_id AS "customerId", a.customer_name AS "customerName",
             a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
             a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
             a.addons_json AS addons, a.promo_code AS "promoCode",
             a.subtotal::float8 AS subtotal, a.discount_amount::float8 AS "discountAmount",
             a.tax_amount::float8 AS "taxAmount", a.price::float8 AS price,
             a.commission_amount::float8 AS "commissionAmount",
             a.staff_id AS "staffId", a.staff_name AS "staffName",
             TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
             a.appointment_time AS time, a.vehicle_type AS "vehicleType",
             a.notes, a.status, a.payment_status AS "paymentStatus",
             COALESCE(p.method, 'cash') AS "paymentMethod"
           FROM appointments a
           LEFT JOIN branches b ON b.id = a.branch_id
           LEFT JOIN payments p ON p.appointment_id = a.id
           WHERE a.id = $1 AND a.tenant_id = $2`,
          [id, auth.tenant.id]
        );

        await client.query("COMMIT");

        await recordAudit(db, {
          tenantId: auth.tenant.id,
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: "appointment.updated",
          entityType: "appointment",
          entityId: id,
          ipAddress: ip,
          metadata: { status: nextStatus, paymentStatus: nextPaymentStatus, staffId: nextStaffId, commissionAmount: nextCommission },
        });

        return jsonResponse({ appointment: updRes.rows[0] });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("PATCH /api/appointments error:", err);
      return jsonResponse({ error: "Failed to update appointment" }, { status: 500 });
    }
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/appointments", "/api/appointments/:id"],
  rateLimit: {
    windowLimit: 30,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
    action: "rate_limit",
  },
};
