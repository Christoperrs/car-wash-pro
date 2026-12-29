import crypto from "node:crypto";
import { getAuthSecret } from "./auth.mts";
import { computeMembershipTier } from "./security.mts";

export interface PgPoolClient {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount?: number | null }>;
}

export type GatewayPaymentStatus = "unpaid" | "pending" | "paid" | "failed" | "expired" | "refunded";
export type PaymentMethod = "cash" | "qris" | "transfer" | "card";

export function verifyMidtransSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  serverKey: string;
  signatureKey: string;
}): boolean {
  if (!params.serverKey || !params.signatureKey) return false;
  const raw = `${params.orderId}${params.statusCode}${params.grossAmount}${params.serverKey}`;
  const expectedHex = crypto.createHash("sha512").update(raw).digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const receivedBuf = Buffer.from(params.signatureKey.toLowerCase(), "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string
): GatewayPaymentStatus {
  const status = transactionStatus.toLowerCase();
  if (status === "capture") {
    return fraudStatus?.toLowerCase() === "challenge" ? "pending" : "paid";
  }
  if (status === "settlement") return "paid";
  if (status === "pending") return "pending";
  if (status === "deny" || status === "cancel") return "failed";
  if (status === "expire") return "expired";
  if (status === "refund" || status === "partial_refund") return "refunded";
  return "pending";
}

export function mapMidtransPaymentType(paymentType?: string): PaymentMethod {
  const pt = (paymentType || "").toLowerCase();
  if (pt.includes("card")) return "card";
  if (pt.includes("bank") || pt.includes("va") || pt === "echannel" || pt === "permata") return "transfer";
  if (pt.includes("qris") || pt.includes("gopay") || pt.includes("shopeepay") || pt.includes("dana")) return "qris";
  return "qris";
}

export function signSandboxToken(orderId: string, amount: number): string {
  const payload = `${orderId}:${amount.toFixed(2)}`;
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(payload).digest("base64url");
  return sig;
}

export function verifySandboxToken(token: string, orderId: string, amount: number): boolean {
  if (!token) return false;
  try {
    const expected = signSandboxToken(orderId, amount);
    const a = Buffer.from(token, "utf8");
    const b = Buffer.from(expected, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export async function settlePaymentTransaction(
  client: PgPoolClient,
  params: {
    gatewayOrderId: string;
    provider: string;
    eventKey: string;
    rawStatus: string;
    nextStatus: GatewayPaymentStatus;
    method: PaymentMethod;
    paidAmount: number;
    payload: Record<string, unknown>;
  }
): Promise<{
  ok: true;
  duplicate: boolean;
  tenantId: number;
  appointmentId: number;
  bookingCode: string;
  paymentStatus: GatewayPaymentStatus;
} | { ok: false; statusCode: number; error: string }> {
  const payRes = await client.query<{
    id: number;
    tenant_id: number;
    appointment_id: number;
    amount: number;
    status: GatewayPaymentStatus;
  }>(
    `SELECT id, tenant_id, appointment_id, amount::float8 AS amount, status
     FROM payments
     WHERE gateway_order_id = $1
     FOR UPDATE`,
    [params.gatewayOrderId]
  );

  const payment = payRes.rows[0];
  if (!payment) {
    return { ok: false, statusCode: 404, error: "Payment order not found" };
  }

  const apptRes = await client.query<{
    id: number;
    booking_code: string;
    customer_id: number | null;
    status: string;
    payment_status: string;
    price: number;
  }>(
    `SELECT id, booking_code, customer_id, status, payment_status, price::float8 AS price
     FROM appointments
     WHERE id = $1 AND tenant_id = $2
     FOR UPDATE`,
    [payment.appointment_id, payment.tenant_id]
  );

  const appt = apptRes.rows[0];
  if (!appt) {
    return { ok: false, statusCode: 404, error: "Appointment not found" };
  }

  // Deduplicate identical gateway webhook events
  const evtRes = await client.query(
    `INSERT INTO payment_events (tenant_id, payment_id, provider, event_key, raw_status, amount, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     ON CONFLICT (event_key) DO NOTHING
     RETURNING id`,
    [
      payment.tenant_id,
      payment.id,
      params.provider,
      params.eventKey,
      params.rawStatus,
      params.paidAmount,
      JSON.stringify(params.payload),
    ]
  );

  if (evtRes.rows.length === 0) {
    return {
      ok: true,
      duplicate: true,
      tenantId: payment.tenant_id,
      appointmentId: appt.id,
      bookingCode: appt.booking_code,
      paymentStatus: payment.status,
    };
  }

  // Prevent underpayment spoofing
  if (params.nextStatus === "paid" && params.paidAmount + 0.01 < payment.amount) {
    return {
      ok: false,
      statusCode: 400,
      error: `Paid amount (${params.paidAmount}) is less than required (${payment.amount})`,
    };
  }

  // Prevent reverting an already-paid order back to pending/unpaid
  if (payment.status === "paid" && (params.nextStatus === "pending" || params.nextStatus === "unpaid")) {
    return {
      ok: true,
      duplicate: true,
      tenantId: payment.tenant_id,
      appointmentId: appt.id,
      bookingCode: appt.booking_code,
      paymentStatus: payment.status,
    };
  }

  await client.query(
    `UPDATE payments
     SET status = $1,
         method = $2,
         paid_at = CASE WHEN $1 = 'paid' THEN COALESCE(paid_at, NOW()) ELSE paid_at END,
         updated_at = NOW()
     WHERE id = $3`,
    [params.nextStatus, params.method, payment.id]
  );

  const apptPaymentStatus =
    params.nextStatus === "paid" ? "paid" : params.nextStatus === "refunded" ? "refunded" : "unpaid";

  const nextApptStatus =
    params.nextStatus === "paid" && appt.status === "pending" ? "confirmed" : appt.status;

  await client.query(
    `UPDATE appointments
     SET payment_status = $1,
         status = $2,
         updated_at = NOW()
     WHERE id = $3`,
    [apptPaymentStatus, nextApptStatus, appt.id]
  );

  // Update customer spend & loyalty points strictly once on state transition
  if (appt.customer_id && payment.status !== params.nextStatus) {
    const wasPaid = payment.status === "paid";
    const nowPaid = params.nextStatus === "paid";

    if (!wasPaid && nowPaid) {
      const custRes = await client.query<{ total_spent: number }>(
        `SELECT total_spent::float8 AS total_spent FROM customers WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
        [appt.customer_id, payment.tenant_id]
      );
      if (custRes.rows[0]) {
        const nextSpent = round2(custRes.rows[0].total_spent + appt.price);
        const earnedPoints = Math.max(0, Math.floor(appt.price / 10));
        const nextTier = computeMembershipTier(nextSpent);
        await client.query(
          `UPDATE customers
           SET total_spent = $1, loyalty_points = loyalty_points + $2, membership_tier = $3
           WHERE id = $4`,
          [nextSpent, earnedPoints, nextTier, appt.customer_id]
        );
      }
    } else if (wasPaid && params.nextStatus === "refunded") {
      const custRes = await client.query<{ total_spent: number; loyalty_points: number }>(
        `SELECT total_spent::float8 AS total_spent, loyalty_points FROM customers WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
        [appt.customer_id, payment.tenant_id]
      );
      if (custRes.rows[0]) {
        const nextSpent = round2(Math.max(0, custRes.rows[0].total_spent - appt.price));
        const deductPoints = Math.max(0, Math.floor(appt.price / 10));
        const nextPoints = Math.max(0, custRes.rows[0].loyalty_points - deductPoints);
        const nextTier = computeMembershipTier(nextSpent);
        await client.query(
          `UPDATE customers
           SET total_spent = $1, loyalty_points = $2, membership_tier = $3
           WHERE id = $4`,
          [nextSpent, nextPoints, nextTier, appt.customer_id]
        );
      }
    }
  }

  return {
    ok: true,
    duplicate: false,
    tenantId: payment.tenant_id,
    appointmentId: appt.id,
    bookingCode: appt.booking_code,
    paymentStatus: params.nextStatus,
  };
}
