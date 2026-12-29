import crypto from "node:crypto";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NetlifyDB } from "@netlify/database-dev";
import {
  mapMidtransPaymentType,
  mapMidtransStatus,
  settlePaymentTransaction,
  signSandboxToken,
  verifyMidtransSignature,
  verifySandboxToken,
} from "../netlify/functions/lib/payment-gateway.mts";

describe("Automatic Payment Gateway & Idempotent Settlement", () => {
  const db = new NetlifyDB({ logger: () => {} });
  let pool: pg.Pool;
  const migrationsDir = path.resolve(process.cwd(), "netlify/database/migrations");

  beforeAll(async () => {
    const connUrl = await db.start();
    await db.applyMigrations(migrationsDir);
    pool = new pg.Pool({ connectionString: connUrl });
  }, 30000);

  afterAll(async () => {
    await pool?.end();
    await db.stop();
  }, 15000);

  it("verifies Midtrans SHA-512 webhook signatures securely", () => {
    const serverKey = "SB-Mid-server-test-key-123";
    const orderId = "PW-ABCDEF12-999";
    const statusCode = "200";
    const grossAmount = "49.99";
    const validSig = crypto
      .createHash("sha512")
      .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
      .digest("hex");

    expect(
      verifyMidtransSignature({
        orderId,
        statusCode,
        grossAmount,
        serverKey,
        signatureKey: validSig,
      })
    ).toBe(true);

    expect(
      verifyMidtransSignature({
        orderId,
        statusCode,
        grossAmount: "1.00",
        serverKey,
        signatureKey: validSig,
      })
    ).toBe(false);
  });

  it("maps Midtrans statuses and payment channels accurately", () => {
    expect(mapMidtransStatus("settlement")).toBe("paid");
    expect(mapMidtransStatus("capture", "accept")).toBe("paid");
    expect(mapMidtransStatus("capture", "challenge")).toBe("pending");
    expect(mapMidtransStatus("expire")).toBe("expired");
    expect(mapMidtransStatus("cancel")).toBe("failed");
    expect(mapMidtransStatus("refund")).toBe("refunded");

    expect(mapMidtransPaymentType("qris")).toBe("qris");
    expect(mapMidtransPaymentType("bank_transfer")).toBe("transfer");
    expect(mapMidtransPaymentType("credit_card")).toBe("card");
  });

  it("signs and verifies sandbox checkout tokens", () => {
    const token = signSandboxToken("PW-12345678-ABC", 49.99);
    expect(verifySandboxToken(token, "PW-12345678-ABC", 49.99)).toBe(true);
    expect(verifySandboxToken(token, "PW-12345678-ABC", 1.0)).toBe(false);
    expect(verifySandboxToken("tampered", "PW-12345678-ABC", 49.99)).toBe(false);
  });

  it("creates payment_events table, indexes, and enforces non-negative constraints", async () => {
    const tables = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    expect(tables.rows.map((r) => r.table_name)).toContain("payment_events");

    await expect(
      pool.query(
        `UPDATE customers SET total_spent = -10 WHERE id = (SELECT id FROM customers LIMIT 1)`
      )
    ).rejects.toThrow();
  });

  it("settles payment atomically once and prevents double-crediting on duplicate webhooks", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const tenantRes = await client.query<{ id: number }>(
        `SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1`
      );
      const tenantId = tenantRes.rows[0].id;

      const custRes = await client.query<{ id: number }>(
        `INSERT INTO customers (tenant_id, name, email, phone, total_spent, loyalty_points, visits)
         VALUES ($1, 'Pay Tester', 'paytester@example.com', '08111222333', 0, 0, 1)
         RETURNING id`,
        [tenantId]
      );
      const customerId = custRes.rows[0].id;

      const svcRes = await client.query<{ id: number }>(
        `SELECT id FROM services WHERE tenant_id = $1 AND slug = 'premium' LIMIT 1`,
        [tenantId]
      );
      const serviceId = svcRes.rows[0].id;

      const apptRes = await client.query<{ id: number }>(
        `INSERT INTO appointments (
           tenant_id, booking_code, invoice_number, customer_id, customer_name, customer_email, customer_phone,
           service_id, service_name, appointment_date, appointment_time, subtotal, price, status, payment_status
         ) VALUES (
           $1, 'PW-TEST9988', 'INV-20261229-TEST9988', $2, 'Pay Tester', 'paytester@example.com', '08111222333',
           $3, 'Premium Wash', CURRENT_DATE, '11:00', 50.00, 50.00, 'pending', 'unpaid'
         ) RETURNING id`,
        [tenantId, customerId, serviceId]
      );
      const appointmentId = apptRes.rows[0].id;

      const orderId = "PW-TEST9988-ORD1";
      await client.query(
        `INSERT INTO payments (tenant_id, appointment_id, amount, method, status, gateway_provider, gateway_order_id)
         VALUES ($1, $2, 50.00, 'qris', 'pending', 'midtrans', $3)`,
        [tenantId, appointmentId, orderId]
      );

      // Reject underpayment
      const underpay = await settlePaymentTransaction(client, {
        gatewayOrderId: orderId,
        provider: "midtrans",
        eventKey: "evt-underpay",
        rawStatus: "settlement",
        nextStatus: "paid",
        method: "qris",
        paidAmount: 10.0,
        payload: {},
      });
      expect(underpay.ok).toBe(false);

      // First valid settlement
      const first = await settlePaymentTransaction(client, {
        gatewayOrderId: orderId,
        provider: "midtrans",
        eventKey: "evt-valid-1",
        rawStatus: "settlement",
        nextStatus: "paid",
        method: "qris",
        paidAmount: 50.0,
        payload: { order_id: orderId },
      });
      expect(first.ok).toBe(true);
      if (first.ok) expect(first.duplicate).toBe(false);

      // Duplicate webhook retry with same eventKey
      const dup = await settlePaymentTransaction(client, {
        gatewayOrderId: orderId,
        provider: "midtrans",
        eventKey: "evt-valid-1",
        rawStatus: "settlement",
        nextStatus: "paid",
        method: "qris",
        paidAmount: 50.0,
        payload: { order_id: orderId },
      });
      expect(dup.ok).toBe(true);
      if (dup.ok) expect(dup.duplicate).toBe(true);

      // Verify customer was credited ONCE (50.00 spent, 5 loyalty points) and appointment promoted to confirmed
      const custCheck = await client.query<{ total_spent: number; loyalty_points: number }>(
        `SELECT total_spent::float8 AS total_spent, loyalty_points FROM customers WHERE id = $1`,
        [customerId]
      );
      expect(custCheck.rows[0].total_spent).toBe(50);
      expect(custCheck.rows[0].loyalty_points).toBe(5);

      const apptCheck = await client.query<{ status: string; payment_status: string }>(
        `SELECT status, payment_status FROM appointments WHERE id = $1`,
        [appointmentId]
      );
      expect(apptCheck.rows[0].status).toBe("confirmed");
      expect(apptCheck.rows[0].payment_status).toBe("paid");

      await client.query("COMMIT");
    } finally {
      client.release();
    }
  });
});
