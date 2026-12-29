import crypto from "node:crypto";
import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { z } from "zod";
import { recordAudit } from "./lib/audit.mts";
import { getOptionalSession } from "./lib/auth.mts";
import {
  mapMidtransPaymentType,
  mapMidtransStatus,
  settlePaymentTransaction,
  signSandboxToken,
  verifyMidtransSignature,
  verifySandboxToken,
} from "./lib/payment-gateway.mts";
import {
  getClientIp,
  getEnv,
  jsonResponse,
  maskName,
  maskPlate,
  parseJsonBody,
  verifyCsrfOrigin,
} from "./lib/security.mts";

const db = getDatabase();

const checkoutSchema = z.object({
  bookingCode: z.string().trim().toUpperCase().regex(/^PW-[A-F0-9]{8}$/),
  verify: z.string().trim().min(3).max(200).optional().default(""),
});

const sandboxCompleteSchema = z.object({
  bookingCode: z.string().trim().toUpperCase().regex(/^PW-[A-F0-9]{8}$/),
  orderId: z.string().trim().min(4).max(100),
  token: z.string().trim().min(10).max(200),
  method: z.enum(["qris", "transfer", "card"]).optional().default("qris"),
});

const midtransWebhookSchema = z.object({
  order_id: z.string().min(1).max(100),
  status_code: z.string().min(1).max(20),
  gross_amount: z.string().min(1).max(40),
  signature_key: z.string().min(32).max(256),
  transaction_status: z.string().min(1).max(40),
  fraud_status: z.string().optional(),
  payment_type: z.string().optional(),
  transaction_id: z.string().optional(),
});

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const ip = getClientIp(req, context.ip);

  // 1. Midtrans Automatic Webhook (Server-to-Server, verified by SHA-512 signature_key)
  if (url.pathname.endsWith("/payments/webhook")) {
    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, { status: 405 });
    }
    const serverKey = getEnv("MIDTRANS_SERVER_KEY");
    if (!serverKey) {
      return jsonResponse({ error: "Payment gateway webhook key is not configured" }, { status: 503 });
    }

    const parsed = await parseJsonBody(req, midtransWebhookSchema);
    if (!parsed.ok) return parsed.response;
    const w = parsed.data;

    const validSig = verifyMidtransSignature({
      orderId: w.order_id,
      statusCode: w.status_code,
      grossAmount: w.gross_amount,
      serverKey,
      signatureKey: w.signature_key,
    });
    if (!validSig) {
      return jsonResponse({ error: "Invalid webhook signature" }, { status: 403 });
    }

    const nextStatus = mapMidtransStatus(w.transaction_status, w.fraud_status);
    const method = mapMidtransPaymentType(w.payment_type);
    const paidAmount = Number(w.gross_amount);
    const eventKey = `midtrans:${w.transaction_id || w.order_id}:${w.transaction_status}:${w.status_code}`;

    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      const settled = await settlePaymentTransaction(client, {
        gatewayOrderId: w.order_id,
        provider: "midtrans",
        eventKey,
        rawStatus: w.transaction_status,
        nextStatus,
        method,
        paidAmount: Number.isFinite(paidAmount) ? paidAmount : 0,
        payload: w,
      });

      if (!settled.ok) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: settled.error }, { status: settled.statusCode });
      }
      await client.query("COMMIT");

      if (!settled.duplicate) {
        await recordAudit(db, {
          tenantId: settled.tenantId,
          actorEmail: "midtrans-webhook",
          action: `payment.${settled.paymentStatus}`,
          entityType: "appointment",
          entityId: settled.appointmentId,
          ipAddress: ip,
          metadata: { orderId: w.order_id, method, rawStatus: w.transaction_status },
        });
      }

      return jsonResponse({ ok: true, duplicate: settled.duplicate, status: settled.paymentStatus });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Webhook settlement error:", err);
      return jsonResponse({ error: "Webhook processing failed" }, { status: 500 });
    } finally {
      client.release();
    }
  }

  // 2. Public Payment Status Check (bookingCode + verify OR authenticated staff)
  if (url.pathname.endsWith("/payments/status")) {
    if (req.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, { status: 405 });
    }
    const code = url.searchParams.get("code")?.trim().toUpperCase() || "";
    const verify = url.searchParams.get("verify")?.trim().toLowerCase() || "";
    if (!/^PW-[A-F0-9]{8}$/.test(code)) {
      return jsonResponse({ error: "Valid Booking Code (PW-XXXXXXXX) is required" }, { status: 400 });
    }

    const auth = await getOptionalSession(db, context);
    const rows = await db.sql<{
      bookingCode: string;
      invoiceNumber: string;
      customerName: string;
      plateNumber: string;
      service: string;
      date: string;
      time: string;
      price: number;
      appointmentStatus: string;
      paymentStatus: string;
      gatewayProvider: string;
      gatewayOrderId: string | null;
      checkoutUrl: string;
      paymentMethod: string;
      tenantId: number;
      customerEmail: string;
    }>`
      SELECT
        a.booking_code AS "bookingCode",
        COALESCE(a.invoice_number, '') AS "invoiceNumber",
        a.customer_name AS "customerName",
        a.plate_number AS "plateNumber",
        a.service_name AS service,
        TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS date,
        a.appointment_time AS time,
        a.price::float8 AS price,
        a.status AS "appointmentStatus",
        a.payment_status AS "paymentStatus",
        COALESCE(p.gateway_provider, 'manual') AS "gatewayProvider",
        p.gateway_order_id AS "gatewayOrderId",
        COALESCE(p.checkout_url, '') AS "checkoutUrl",
        COALESCE(p.method, 'cash') AS "paymentMethod",
        a.tenant_id AS "tenantId",
        a.customer_email AS "customerEmail"
      FROM appointments a
      LEFT JOIN payments p ON p.appointment_id = a.id
      WHERE a.booking_code = ${code}
      LIMIT 1
    `;

    const row = rows[0];
    if (!row) {
      return jsonResponse({ error: "Booking not found" }, { status: 404 });
    }

    const staffAuthorized = Boolean(auth && auth.tenant.id === row.tenantId);
    const verifyMatches =
      verify.length >= 3 &&
      (row.customerEmail.toLowerCase() === verify || row.plateNumber.toLowerCase() === verify);

    if (!staffAuthorized && !verifyMatches) {
      return jsonResponse({ error: "Verification required (email or plate number)" }, { status: 403 });
    }

    return jsonResponse({
      booking: {
        bookingCode: row.bookingCode,
        invoiceNumber: row.invoiceNumber,
        customerName: staffAuthorized ? row.customerName : maskName(row.customerName),
        plateNumber: staffAuthorized ? row.plateNumber : maskPlate(row.plateNumber),
        service: row.service,
        date: row.date,
        time: row.time,
        price: row.price,
        appointmentStatus: row.appointmentStatus,
        paymentStatus: row.paymentStatus,
        gatewayProvider: row.gatewayProvider,
        gatewayOrderId: row.gatewayOrderId,
        checkoutUrl: row.checkoutUrl,
        paymentMethod: row.paymentMethod,
      },
    });
  }

  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  // 3. Create / Retrieve Automatic Payment Checkout Session
  if (url.pathname.endsWith("/payments/checkout")) {
    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, { status: 405 });
    }
    const parsed = await parseJsonBody(req, checkoutSchema);
    if (!parsed.ok) return parsed.response;
    const { bookingCode, verify } = parsed.data;

    const auth = await getOptionalSession(db, context);
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      const apptRes = await client.query<{
        id: number;
        tenant_id: number;
        booking_code: string;
        customer_name: string;
        customer_email: string;
        customer_phone: string;
        plate_number: string;
        service_name: string;
        status: string;
        payment_status: string;
        price: number;
        currency: string;
      }>(
        `SELECT a.id, a.tenant_id, a.booking_code, a.customer_name, a.customer_email, a.customer_phone,
           a.plate_number, a.service_name, a.status, a.payment_status, a.price::float8 AS price, t.currency
         FROM appointments a
         JOIN tenants t ON t.id = a.tenant_id
         WHERE a.booking_code = $1
         FOR UPDATE`,
        [bookingCode]
      );
      const appt = apptRes.rows[0];
      if (!appt) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: "Booking not found" }, { status: 404 });
      }

      const staffAuthorized = Boolean(auth && auth.tenant.id === appt.tenant_id);
      const verifyLower = (verify ?? "").toLowerCase();
      const verifyMatches =
        verifyLower.length >= 3 &&
        (appt.customer_email.toLowerCase() === verifyLower || appt.plate_number.toLowerCase() === verifyLower);

      if (!staffAuthorized && !verifyMatches) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: "Verification failed for checkout" }, { status: 403 });
      }

      if (appt.status === "cancelled") {
        await client.query("ROLLBACK");
        return jsonResponse({ error: "Cannot pay for a cancelled booking" }, { status: 400 });
      }

      if (appt.payment_status === "paid") {
        await client.query("ROLLBACK");
        return jsonResponse({ error: "This booking is already paid" }, { status: 409 });
      }

      const payRes = await client.query<{
        id: number;
        gateway_order_id: string | null;
        checkout_url: string;
        gateway_provider: string;
        status: string;
      }>(
        `SELECT id, gateway_order_id, checkout_url, gateway_provider, status
         FROM payments WHERE appointment_id = $1 FOR UPDATE`,
        [appt.id]
      );
      const existingPay = payRes.rows[0];

      // Reuse active checkout session if already generated
      if (existingPay?.gateway_order_id && existingPay.checkout_url && existingPay.status === "pending") {
        await client.query("COMMIT");
        return jsonResponse({
          provider: existingPay.gateway_provider,
          orderId: existingPay.gateway_order_id,
          checkoutUrl: existingPay.checkout_url,
          amount: appt.price,
        });
      }

      const orderId = `${appt.booking_code}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const serverKey = getEnv("MIDTRANS_SERVER_KEY");
      const isProdGateway = getEnv("MIDTRANS_IS_PRODUCTION") === "true";

      let provider = "sandbox";
      let checkoutUrl = "";
      let snapToken = "";

      if (serverKey) {
        provider = "midtrans";
        const snapBase = isProdGateway
          ? "https://app.midtrans.com/snap/v1/transactions"
          : "https://app.sandbox.midtrans.com/snap/v1/transactions";

        const grossAmount = appt.currency === "IDR" ? Math.round(appt.price) : Math.round(appt.price * 100) / 100;
        const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;

        const snapRes = await fetch(snapBase, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({
            transaction_details: {
              order_id: orderId,
              gross_amount: grossAmount,
            },
            item_details: [
              {
                id: String(appt.id),
                price: grossAmount,
                quantity: 1,
                name: appt.service_name.slice(0, 50),
              },
            ],
            customer_details: {
              first_name: appt.customer_name.slice(0, 50),
              email: appt.customer_email,
              phone: appt.customer_phone,
            },
          }),
        });

        if (!snapRes.ok) {
          const errText = await snapRes.text();
          console.error("Midtrans Snap API error:", snapRes.status, errText);
          await client.query("ROLLBACK");
          return jsonResponse({ error: "Payment gateway rejected checkout creation" }, { status: 502 });
        }

        const snapJson = (await snapRes.json()) as { token?: string; redirect_url?: string };
        snapToken = snapJson.token || "";
        checkoutUrl = snapJson.redirect_url || "";
      } else {
        // Built-in HMAC-signed Sandbox Checkout Simulator when MIDTRANS_SERVER_KEY is not configured
        const ctx = getEnv("CONTEXT");
        const allowSim = getEnv("ALLOW_PAYMENT_SIMULATOR") !== "false" || ctx !== "production";
        if (!allowSim) {
          await client.query("ROLLBACK");
          return jsonResponse({ error: "Payment gateway is not configured" }, { status: 503 });
        }
        const simToken = signSandboxToken(orderId, appt.price);
        checkoutUrl = `/pay/${encodeURIComponent(appt.booking_code)}?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(simToken)}`;
      }

      await client.query(
        `INSERT INTO payments (tenant_id, appointment_id, amount, method, status, gateway_provider, gateway_order_id, checkout_url, snap_token, expires_at, updated_at)
         VALUES ($1, $2, $3, 'qris', 'pending', $4, $5, $6, $7, NOW() + INTERVAL '24 hours', NOW())
         ON CONFLICT (appointment_id) DO UPDATE SET
           status = 'pending',
           gateway_provider = $4,
           gateway_order_id = $5,
           checkout_url = $6,
           snap_token = $7,
           expires_at = NOW() + INTERVAL '24 hours',
           updated_at = NOW()`,
        [appt.tenant_id, appt.id, appt.price, provider, orderId, checkoutUrl, snapToken]
      );

      await client.query("COMMIT");

      await recordAudit(db, {
        tenantId: appt.tenant_id,
        actorId: auth?.user.id ?? null,
        actorEmail: auth?.user.email ?? appt.customer_email,
        action: "payment.checkout_created",
        entityType: "appointment",
        entityId: appt.id,
        ipAddress: ip,
        metadata: { provider, orderId, amount: appt.price },
      });

      return jsonResponse({
        provider,
        orderId,
        checkoutUrl,
        snapToken,
        amount: appt.price,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("POST /api/payments/checkout error:", err);
      return jsonResponse({ error: "Failed to initialize payment checkout" }, { status: 500 });
    } finally {
      client.release();
    }
  }

  // 4. Sandbox Automatic Payment Completion (requires HMAC token from /api/payments/checkout)
  if (url.pathname.endsWith("/payments/sandbox-complete")) {
    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, { status: 405 });
    }
    if (getEnv("MIDTRANS_SERVER_KEY")) {
      return jsonResponse({ error: "Sandbox simulator is disabled when live gateway key is active" }, { status: 403 });
    }

    const parsed = await parseJsonBody(req, sandboxCompleteSchema);
    if (!parsed.ok) return parsed.response;
    const { bookingCode, orderId, token, method } = parsed.data;

    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      const payRes = await client.query<{ amount: number; booking_code: string }>(
        `SELECT p.amount::float8 AS amount, a.booking_code
         FROM payments p
         JOIN appointments a ON a.id = p.appointment_id
         WHERE p.gateway_order_id = $1 AND a.booking_code = $2
         LIMIT 1`,
        [orderId, bookingCode]
      );
      const row = payRes.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: "Payment order not found" }, { status: 404 });
      }

      if (!verifySandboxToken(token, orderId, row.amount)) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: "Invalid sandbox payment token" }, { status: 403 });
      }

      const settled = await settlePaymentTransaction(client, {
        gatewayOrderId: orderId,
        provider: "sandbox",
        eventKey: `sandbox:${orderId}:settlement`,
        rawStatus: "settlement",
        nextStatus: "paid",
        method: method ?? "qris",
        paidAmount: row.amount,
        payload: { bookingCode, orderId, method, mode: "sandbox" },
      });

      if (!settled.ok) {
        await client.query("ROLLBACK");
        return jsonResponse({ error: settled.error }, { status: settled.statusCode });
      }

      await client.query("COMMIT");

      if (!settled.duplicate) {
        await recordAudit(db, {
          tenantId: settled.tenantId,
          actorEmail: "sandbox-gateway",
          action: "payment.paid",
          entityType: "appointment",
          entityId: settled.appointmentId,
          ipAddress: ip,
          metadata: { orderId, method, provider: "sandbox" },
        });
      }

      return jsonResponse({
        ok: true,
        duplicate: settled.duplicate,
        bookingCode: settled.bookingCode,
        paymentStatus: settled.paymentStatus,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Sandbox complete error:", err);
      return jsonResponse({ error: "Failed to complete sandbox payment" }, { status: 500 });
    } finally {
      client.release();
    }
  }

  return jsonResponse({ error: "Not found" }, { status: 404 });
};

export const config: Config = {
  path: [
    "/api/payments/checkout",
    "/api/payments/webhook",
    "/api/payments/status",
    "/api/payments/sandbox-complete",
  ],
  rateLimit: {
    windowLimit: 40,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
    action: "rate_limit",
  },
};
