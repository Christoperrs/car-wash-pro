import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { getAdminSession } from "./lib/auth.mts";

const db = getDatabase();

export default async (req: Request, context: Context) => {
  const idParam = context.params.id;

  // Public POST: book a new appointment (also available to admin)
  if (req.method === "POST") {
    try {
      const body = (await req.json()) as {
        service?: string;
        serviceId?: number;
        date?: string;
        time?: string;
        name?: string;
        email?: string;
        phone?: string;
        vehicleType?: string;
        plateNumber?: string;
        brandModel?: string;
        color?: string;
        notes?: string;
      };

      const name = body.name?.trim();
      const email = body.email?.trim().toLowerCase();
      const phone = body.phone?.trim();
      const date = body.date?.trim();
      const time = body.time?.trim();
      const vehicleType = body.vehicleType?.trim() || "sedan";
      const plateNumber = (body.plateNumber?.trim() || "").toUpperCase();
      const brandModel = body.brandModel?.trim() || "";
      const color = body.color?.trim() || "";
      const notes = body.notes?.trim() || "";

      if (!name || !email || !phone || !date || !time || (!body.service && !body.serviceId)) {
        return Response.json({ error: "Missing required booking fields" }, { status: 400 });
      }

      const serviceRows = body.serviceId
        ? await db.sql<{ id: number; name: string; price: number }>`
            SELECT id, name, price::float8 AS price FROM services WHERE id = ${body.serviceId} LIMIT 1
          `
        : await db.sql<{ id: number; name: string; price: number }>`
            SELECT id, name, price::float8 AS price FROM services WHERE slug = ${body.service!} OR LOWER(name) = LOWER(${body.service!}) LIMIT 1
          `;

      const service = serviceRows[0];
      if (!service) {
        return Response.json({ error: "Selected service not found" }, { status: 404 });
      }

      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");

        const custRes = await client.query<{ id: number }>(
          `INSERT INTO customers (name, email, phone, join_date, total_spent, last_visit, visits)
           VALUES ($1, $2, $3, CURRENT_DATE, 0, $4::date, 1)
           ON CONFLICT (email) DO UPDATE SET
             name = EXCLUDED.name,
             phone = EXCLUDED.phone,
             last_visit = EXCLUDED.last_visit,
             visits = customers.visits + 1
           RETURNING id`,
          [name, email, phone, date]
        );
        const customerId = custRes.rows[0].id;

        let vehicleId: number | null = null;
        if (plateNumber) {
          const vehRes = await client.query<{ id: number }>(
            `INSERT INTO vehicles (customer_id, plate_number, brand_model, vehicle_type, color)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (customer_id, plate_number) DO UPDATE SET
               brand_model = COALESCE(NULLIF(EXCLUDED.brand_model, ''), vehicles.brand_model),
               vehicle_type = EXCLUDED.vehicle_type,
               color = COALESCE(NULLIF(EXCLUDED.color, ''), vehicles.color)
             RETURNING id`,
            [customerId, plateNumber, brandModel, vehicleType, color]
          );
          vehicleId = vehRes.rows[0].id;
        }

        const apptRes = await client.query<{ id: number }>(
          `INSERT INTO appointments (
             customer_id, customer_name, customer_email, customer_phone,
             vehicle_id, plate_number, service_id, service_name,
             appointment_date, appointment_time, vehicle_type, notes,
             status, payment_status, price
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $12, 'pending', 'unpaid', $13)
           RETURNING id`,
          [
            customerId,
            name,
            email,
            phone,
            vehicleId,
            plateNumber,
            service.id,
            service.name,
            date,
            time,
            vehicleType,
            notes,
            service.price,
          ]
        );
        const appointmentId = apptRes.rows[0].id;

        await client.query(
          `INSERT INTO payments (appointment_id, amount, method, status)
           VALUES ($1, $2, 'cash', 'unpaid')`,
          [appointmentId, service.price]
        );

        const fullRes = await client.query(
          `SELECT a.id, a.customer_id AS "customerId", a.customer_name AS "customerName",
             a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
             a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
             a.staff_id AS "staffId", a.staff_name AS "staffName",
             TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
             a.appointment_time AS time, a.vehicle_type AS "vehicleType",
             a.notes, a.status, a.payment_status AS "paymentStatus", a.price::float8 AS price
           FROM appointments a WHERE a.id = $1`,
          [appointmentId]
        );

        await client.query("COMMIT");
        return Response.json({ appointment: fullRes.rows[0] }, { status: 201 });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("POST /api/appointments error:", err);
      return Response.json({ error: "Failed to create appointment" }, { status: 500 });
    }
  }

  const session = getAdminSession(context);
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (req.method === "GET") {
    try {
      const url = new URL(req.url);
      const date = url.searchParams.get("date");
      const status = url.searchParams.get("status");

      let rows;
      if (date && status && status !== "all") {
        rows = await db.sql`
          SELECT a.id, a.customer_id AS "customerId", a.customer_name AS "customerName",
            a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
            a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
            a.staff_id AS "staffId", a.staff_name AS "staffName",
            TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
            a.appointment_time AS time, a.vehicle_type AS "vehicleType",
            a.notes, a.status, a.payment_status AS "paymentStatus",
            COALESCE(p.method, 'cash') AS "paymentMethod",
            a.price::float8 AS price
          FROM appointments a
          LEFT JOIN payments p ON p.appointment_id = a.id
          WHERE a.appointment_date = ${date}::date AND a.status = ${status}
          ORDER BY a.appointment_date DESC, a.appointment_time ASC
        `;
      } else if (date) {
        rows = await db.sql`
          SELECT a.id, a.customer_id AS "customerId", a.customer_name AS "customerName",
            a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
            a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
            a.staff_id AS "staffId", a.staff_name AS "staffName",
            TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
            a.appointment_time AS time, a.vehicle_type AS "vehicleType",
            a.notes, a.status, a.payment_status AS "paymentStatus",
            COALESCE(p.method, 'cash') AS "paymentMethod",
            a.price::float8 AS price
          FROM appointments a
          LEFT JOIN payments p ON p.appointment_id = a.id
          WHERE a.appointment_date = ${date}::date
          ORDER BY a.appointment_time ASC
        `;
      } else if (status && status !== "all") {
        rows = await db.sql`
          SELECT a.id, a.customer_id AS "customerId", a.customer_name AS "customerName",
            a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
            a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
            a.staff_id AS "staffId", a.staff_name AS "staffName",
            TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
            a.appointment_time AS time, a.vehicle_type AS "vehicleType",
            a.notes, a.status, a.payment_status AS "paymentStatus",
            COALESCE(p.method, 'cash') AS "paymentMethod",
            a.price::float8 AS price
          FROM appointments a
          LEFT JOIN payments p ON p.appointment_id = a.id
          WHERE a.status = ${status}
          ORDER BY a.appointment_date DESC, a.appointment_time ASC
        `;
      } else {
        rows = await db.sql`
          SELECT a.id, a.customer_id AS "customerId", a.customer_name AS "customerName",
            a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
            a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
            a.staff_id AS "staffId", a.staff_name AS "staffName",
            TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
            a.appointment_time AS time, a.vehicle_type AS "vehicleType",
            a.notes, a.status, a.payment_status AS "paymentStatus",
            COALESCE(p.method, 'cash') AS "paymentMethod",
            a.price::float8 AS price
          FROM appointments a
          LEFT JOIN payments p ON p.appointment_id = a.id
          ORDER BY a.appointment_date DESC, a.appointment_time ASC
        `;
      }
      return Response.json({ appointments: rows });
    } catch (err) {
      console.error("GET /api/appointments error:", err);
      return Response.json({ error: "Failed to load appointments" }, { status: 500 });
    }
  }

  if (req.method === "PATCH" && idParam) {
    try {
      const id = Number(idParam);
      const body = (await req.json()) as {
        status?: string;
        staffId?: number | null;
        paymentStatus?: string;
        paymentMethod?: string;
      };

      const validStatuses = ["pending", "confirmed", "in_progress", "completed", "cancelled"];
      if (body.status && !validStatuses.includes(body.status)) {
        return Response.json({ error: "Invalid status" }, { status: 400 });
      }

      const validPaymentStatuses = ["unpaid", "paid", "refunded"];
      if (body.paymentStatus && !validPaymentStatuses.includes(body.paymentStatus)) {
        return Response.json({ error: "Invalid payment status" }, { status: 400 });
      }

      const validMethods = ["cash", "qris", "transfer", "card"];
      if (body.paymentMethod && !validMethods.includes(body.paymentMethod)) {
        return Response.json({ error: "Invalid payment method" }, { status: 400 });
      }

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
        }>(
          `SELECT status, payment_status, customer_id, staff_id, staff_name, price::float8 AS price
           FROM appointments WHERE id = $1`,
          [id]
        );
        const prev = prevRes.rows[0];
        if (!prev) {
          await client.query("ROLLBACK");
          return Response.json({ error: "Appointment not found" }, { status: 404 });
        }

        let nextStaffId = prev.staff_id;
        let nextStaffName = prev.staff_name;
        if (body.staffId !== undefined) {
          if (body.staffId === null) {
            nextStaffId = null;
            nextStaffName = "";
          } else {
            const stRes = await client.query<{ id: number; name: string }>(
              `SELECT id, name FROM staff WHERE id = $1`,
              [body.staffId]
            );
            if (stRes.rows[0]) {
              nextStaffId = stRes.rows[0].id;
              nextStaffName = stRes.rows[0].name;
            }
          }
        }

        const nextStatus = body.status ?? prev.status;
        const nextPaymentStatus =
          body.paymentStatus ?? (nextStatus === "completed" && prev.payment_status === "unpaid" ? "paid" : prev.payment_status);

        await client.query(
          `UPDATE appointments
           SET status = $1, staff_id = $2, staff_name = $3, payment_status = $4
           WHERE id = $5`,
          [nextStatus, nextStaffId, nextStaffName, nextPaymentStatus, id]
        );

        await client.query(
          `INSERT INTO payments (appointment_id, amount, method, status, paid_at)
           VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'paid' THEN NOW() ELSE NULL END)
           ON CONFLICT (appointment_id) DO UPDATE SET
             method = COALESCE($5, payments.method),
             status = $4,
             paid_at = CASE WHEN $4 = 'paid' THEN COALESCE(payments.paid_at, NOW()) ELSE NULL END`,
          [
            id,
            prev.price,
            body.paymentMethod ?? "cash",
            nextPaymentStatus,
            body.paymentMethod ?? null,
          ]
        );

        if (prev.customer_id) {
          if (prev.payment_status !== "paid" && nextPaymentStatus === "paid") {
            await client.query(
              `UPDATE customers SET total_spent = total_spent + $1 WHERE id = $2`,
              [prev.price, prev.customer_id]
            );
          } else if (prev.payment_status === "paid" && nextPaymentStatus !== "paid") {
            await client.query(
              `UPDATE customers SET total_spent = GREATEST(0, total_spent - $1) WHERE id = $2`,
              [prev.price, prev.customer_id]
            );
          }
        }

        const updRes = await client.query(
          `SELECT a.id, a.customer_id AS "customerId", a.customer_name AS "customerName",
             a.customer_email AS "customerEmail", a.customer_phone AS "customerPhone",
             a.plate_number AS "plateNumber", a.service_id AS "serviceId", a.service_name AS service,
             a.staff_id AS "staffId", a.staff_name AS "staffName",
             TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
             a.appointment_time AS time, a.vehicle_type AS "vehicleType",
             a.notes, a.status, a.payment_status AS "paymentStatus",
             COALESCE(p.method, 'cash') AS "paymentMethod",
             a.price::float8 AS price
           FROM appointments a
           LEFT JOIN payments p ON p.appointment_id = a.id
           WHERE a.id = $1`,
          [id]
        );

        await client.query("COMMIT");
        return Response.json({ appointment: updRes.rows[0] });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("PATCH /api/appointments error:", err);
      return Response.json({ error: "Failed to update appointment" }, { status: 500 });
    }
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/appointments", "/api/appointments/:id"],
};
