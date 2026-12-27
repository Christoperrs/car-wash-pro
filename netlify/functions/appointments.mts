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
        notes?: string;
      };

      const name = body.name?.trim();
      const email = body.email?.trim().toLowerCase();
      const phone = body.phone?.trim();
      const date = body.date?.trim();
      const time = body.time?.trim();
      const vehicleType = body.vehicleType?.trim() || "sedan";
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

        // Upsert customer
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

        const apptRes = await client.query(
          `INSERT INTO appointments (
             customer_id, customer_name, customer_email, customer_phone,
             service_id, service_name, appointment_date, appointment_time,
             vehicle_type, notes, status, price
           ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, 'pending', $11)
           RETURNING id, customer_id AS "customerId", customer_name AS "customerName",
             customer_email AS "customerEmail", customer_phone AS "customerPhone",
             service_id AS "serviceId", service_name AS service,
             TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
             appointment_time AS time, vehicle_type AS "vehicleType",
             notes, status, price::float8 AS price`,
          [
            customerId,
            name,
            email,
            phone,
            service.id,
            service.name,
            date,
            time,
            vehicleType,
            notes,
            service.price,
          ]
        );

        await client.query("COMMIT");
        return Response.json({ appointment: apptRes.rows[0] }, { status: 201 });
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

  // Admin-only endpoints below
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
          SELECT id, customer_id AS "customerId", customer_name AS "customerName",
            customer_email AS "customerEmail", customer_phone AS "customerPhone",
            service_id AS "serviceId", service_name AS service,
            TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
            appointment_time AS time, vehicle_type AS "vehicleType",
            notes, status, price::float8 AS price
          FROM appointments
          WHERE appointment_date = ${date}::date AND status = ${status}
          ORDER BY appointment_date DESC, appointment_time ASC
        `;
      } else if (date) {
        rows = await db.sql`
          SELECT id, customer_id AS "customerId", customer_name AS "customerName",
            customer_email AS "customerEmail", customer_phone AS "customerPhone",
            service_id AS "serviceId", service_name AS service,
            TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
            appointment_time AS time, vehicle_type AS "vehicleType",
            notes, status, price::float8 AS price
          FROM appointments
          WHERE appointment_date = ${date}::date
          ORDER BY appointment_time ASC
        `;
      } else if (status && status !== "all") {
        rows = await db.sql`
          SELECT id, customer_id AS "customerId", customer_name AS "customerName",
            customer_email AS "customerEmail", customer_phone AS "customerPhone",
            service_id AS "serviceId", service_name AS service,
            TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
            appointment_time AS time, vehicle_type AS "vehicleType",
            notes, status, price::float8 AS price
          FROM appointments
          WHERE status = ${status}
          ORDER BY appointment_date DESC, appointment_time ASC
        `;
      } else {
        rows = await db.sql`
          SELECT id, customer_id AS "customerId", customer_name AS "customerName",
            customer_email AS "customerEmail", customer_phone AS "customerPhone",
            service_id AS "serviceId", service_name AS service,
            TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
            appointment_time AS time, vehicle_type AS "vehicleType",
            notes, status, price::float8 AS price
          FROM appointments
          ORDER BY appointment_date DESC, appointment_time ASC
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
      const body = (await req.json()) as { status?: string };
      if (!body.status || !["pending", "completed", "cancelled"].includes(body.status)) {
        return Response.json({ error: "Invalid status" }, { status: 400 });
      }

      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        const prevRes = await client.query<{ status: string; customer_id: number | null; price: number }>(
          `SELECT status, customer_id, price::float8 AS price FROM appointments WHERE id = $1`,
          [id]
        );
        const prev = prevRes.rows[0];
        if (!prev) {
          await client.query("ROLLBACK");
          return Response.json({ error: "Appointment not found" }, { status: 404 });
        }

        const updRes = await client.query(
          `UPDATE appointments SET status = $1 WHERE id = $2
           RETURNING id, customer_id AS "customerId", customer_name AS "customerName",
             customer_email AS "customerEmail", customer_phone AS "customerPhone",
             service_id AS "serviceId", service_name AS service,
             TO_CHAR(appointment_date, 'YYYY-MM-DD') AS date,
             appointment_time AS time, vehicle_type AS "vehicleType",
             notes, status, price::float8 AS price`,
          [body.status, id]
        );

        // Update customer's total_spent when transitioning to/from completed
        if (prev.customer_id) {
          if (prev.status !== "completed" && body.status === "completed") {
            await client.query(
              `UPDATE customers SET total_spent = total_spent + $1 WHERE id = $2`,
              [prev.price, prev.customer_id]
            );
          } else if (prev.status === "completed" && body.status !== "completed") {
            await client.query(
              `UPDATE customers SET total_spent = GREATEST(0, total_spent - $1) WHERE id = $2`,
              [prev.price, prev.customer_id]
            );
          }
        }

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
