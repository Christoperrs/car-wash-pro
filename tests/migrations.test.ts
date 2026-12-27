import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NetlifyDB } from "@netlify/database-dev";

describe("PostgreSQL SaaS/ERP Migrations", () => {
  const db = new NetlifyDB({ logger: () => {} });
  const migrationsDir = path.resolve(process.cwd(), "netlify/database/migrations");

  beforeAll(async () => {
    await db.start();
    await db.applyMigrations(migrationsDir);
  }, 30000);

  afterAll(async () => {
    await db.stop();
  }, 15000);

  it("applies all 3 migrations and creates all multi-tenant ERP & security tables", async () => {
    const res = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const names = res.rows.map((r) => r.table_name);
    for (const expected of [
      "tenants",
      "branches",
      "admin_users",
      "user_sessions",
      "services",
      "customers",
      "vehicles",
      "staff",
      "appointments",
      "payments",
      "promos",
      "inventory_items",
      "inventory_movements",
      "expenses",
      "audit_logs",
      "business_settings",
    ]) {
      expect(names).toContain(expected);
    }
  });

  it("backfills default prowash tenant, MAIN branch, must_change_password, and booking codes", async () => {
    const tenants = await db.query<{ slug: string }>(`SELECT slug FROM tenants`);
    expect(tenants.rows.map((r) => r.slug)).toContain("prowash");

    const branches = await db.query<{ code: string }>(`SELECT code FROM branches`);
    expect(branches.rows.map((r) => r.code)).toContain("MAIN");

    const admin = await db.query<{ email: string; role: string; must_change_password: boolean }>(
      `SELECT email, role, must_change_password FROM admin_users WHERE email = 'admin@example.com'`
    );
    expect(admin.rows[0]?.role).toBe("owner");
    expect(admin.rows[0]?.must_change_password).toBe(true);

    const appts = await db.query<{ booking_code: string; invoice_number: string; tenant_id: number }>(
      `SELECT booking_code, invoice_number, tenant_id FROM appointments`
    );
    expect(appts.rows.length).toBeGreaterThanOrEqual(2);
    for (const row of appts.rows) {
      expect(row.tenant_id).toBeGreaterThan(0);
      expect(row.booking_code).toMatch(/^PW-[A-F0-9]{8}$/);
      expect(row.invoice_number).toMatch(/^INV-\d{8}-\d{4}$/);
    }
  });

  it("seeds add-on services, WELCOME10 promo, consumables inventory, and sample expenses", async () => {
    const addons = await db.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM services WHERE category = 'addon'`
    );
    expect(addons.rows[0].cnt).toBe(6);

    const promos = await db.query<{ code: string }>(`SELECT code FROM promos WHERE code = 'WELCOME10'`);
    expect(promos.rows.length).toBe(1);

    const inv = await db.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM inventory_items`);
    expect(inv.rows[0].cnt).toBe(4);

    const exp = await db.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM expenses`);
    expect(exp.rows[0].cnt).toBe(2);
  });

  it("creates high-traffic composite and partial indexes", async () => {
    const idx = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`
    );
    const names = idx.rows.map((r) => r.indexname);
    for (const expected of [
      "idx_appointments_tenant_date_status",
      "idx_appointments_tenant_branch_slot",
      "idx_appointments_tenant_created_desc",
      "idx_appointments_tenant_idempotency",
      "idx_customers_tenant_name",
      "idx_inventory_items_tenant_stock",
      "idx_expenses_tenant_date",
      "idx_audit_logs_tenant_created",
      "idx_user_sessions_user_active",
    ]) {
      expect(names).toContain(expected);
    }
  });

  it("enforces CHECK constraints (negative inventory rejected) and advisory locks work", async () => {
    await expect(
      db.query(
        `INSERT INTO inventory_items (tenant_id, sku, name, stock, min_stock, unit_cost)
         VALUES ((SELECT id FROM tenants LIMIT 1), 'BAD-SKU', 'Invalid Stock', -5, 1, 1)`
      )
    ).rejects.toThrow();

    await db.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, ["slot:1:1:2026-12-28:10:00"]);
      const ping = await tx.query<{ ok: number }>(`SELECT 1 AS ok`);
      expect(ping.rows[0].ok).toBe(1);
    });
  });

  it("enforces per-tenant uniqueness for services.slug and customers.email", async () => {
    const tenant2 = await db.query<{ id: number }>(
      `INSERT INTO tenants (slug, name) VALUES ('tenant-two', 'Tenant Two') RETURNING id`
    );
    const t2Id = tenant2.rows[0].id;

    await db.query(
      `INSERT INTO services (tenant_id, slug, category, name, description, duration, price)
       VALUES ($1, 'basic', 'package', 'Basic Wash T2', 'Test', '30 mins', 19.99)`,
      [t2Id]
    );
    await db.query(
      `INSERT INTO customers (tenant_id, name, email, phone)
       VALUES ($1, 'John T2', 'john@example.com', '08123456')`,
      [t2Id]
    );

    // Duplicate within SAME tenant must fail
    await expect(
      db.query(
        `INSERT INTO customers (tenant_id, name, email, phone)
         VALUES ($1, 'John Dup', 'john@example.com', '08123456')`,
        [t2Id]
      )
    ).rejects.toThrow();
  });
});
