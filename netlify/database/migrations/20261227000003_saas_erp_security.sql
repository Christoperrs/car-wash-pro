-- Multi-Tenant SaaS, Full ERP (Branches, POS Add-ons, Promos, Inventory, Finance/Expenses, Loyalty, Audit Logs),
-- High-Traffic Indexing & Cybersecurity Hardening Migration

-- 1. Tenants (SaaS workspaces)
CREATE TABLE IF NOT EXISTS tenants (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'pro' CHECK (plan IN ('starter', 'pro', 'enterprise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('trial', 'active', 'suspended')),
  currency TEXT NOT NULL DEFAULT 'USD',
  tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  trial_ends_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

INSERT INTO tenants (slug, name, plan, status, currency, tax_rate)
VALUES ('prowash', 'ProWash Car Wash & Detailing', 'pro', 'active', 'USD', 0)
ON CONFLICT (slug) DO NOTHING;

-- 2. Branches (Multi-branch operations)
CREATE TABLE IF NOT EXISTS branches (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  open_time TEXT NOT NULL DEFAULT '08:00',
  close_time TEXT NOT NULL DEFAULT '18:00',
  max_bays_per_slot INTEGER NOT NULL DEFAULT 3 CHECK (max_bays_per_slot >= 1 AND max_bays_per_slot <= 50),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, code)
);

INSERT INTO branches (tenant_id, code, name, address, phone, open_time, close_time, max_bays_per_slot, active)
SELECT t.id, 'MAIN', 'Main Branch', '123 Wash Street, City, State 12345', '(555) 123-4567', '08:00', '18:00', 3, TRUE
FROM tenants t
WHERE t.slug = 'prowash'
  AND NOT EXISTS (SELECT 1 FROM branches b WHERE b.tenant_id = t.id AND b.code = 'MAIN');

-- 3. Alter & Backfill existing tables for Multi-Tenancy, RBAC, Security & ERP

-- 3a. admin_users
ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'owner',
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;

UPDATE admin_users
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)
WHERE tenant_id IS NULL;

UPDATE admin_users
SET must_change_password = TRUE
WHERE LOWER(email) = 'admin@example.com';

ALTER TABLE admin_users ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE admin_users DROP CONSTRAINT IF EXISTS admin_users_role_check;
ALTER TABLE admin_users
  ADD CONSTRAINT admin_users_role_check
  CHECK (role IN ('owner', 'manager', 'cashier', 'washer'));

-- 3b. services
ALTER TABLE services
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'package';

UPDATE services
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)
WHERE tenant_id IS NULL;

ALTER TABLE services ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE services DROP CONSTRAINT IF EXISTS services_slug_key;
ALTER TABLE services DROP CONSTRAINT IF EXISTS services_tenant_slug_key;
ALTER TABLE services ADD CONSTRAINT services_tenant_slug_key UNIQUE (tenant_id, slug);
ALTER TABLE services DROP CONSTRAINT IF EXISTS services_category_check;
ALTER TABLE services
  ADD CONSTRAINT services_category_check
  CHECK (category IN ('package', 'addon'));

-- Seed 6 add-ons for default tenant
INSERT INTO services (tenant_id, slug, category, name, description, duration, price, features, popular, available)
SELECT t.id, v.slug, 'addon', v.name, v.description, v.duration, v.price, '[]'::jsonb, FALSE, TRUE
FROM tenants t
CROSS JOIN (
  VALUES
    ('clay-bar', 'Clay Bar Treatment', 'Deep contaminant removal for smooth paintwork', '30 mins', 39.99),
    ('paint-protection', 'Paint Protection', 'Hydrophobic ceramic sealant layer', '45 mins', 79.99),
    ('interior-deep-clean', 'Interior Deep Clean', 'Steam sanitization for seats and carpets', '60 mins', 59.99),
    ('engine-bay', 'Engine Bay Cleaning', 'Safe degreasing and dressing of engine bay', '30 mins', 49.99),
    ('headlight-restoration', 'Headlight Restoration', 'Clarity polish and UV seal for oxidized lenses', '30 mins', 44.99),
    ('pet-hair-removal', 'Pet Hair Removal', 'Specialized extraction for upholstery and trunk', '30 mins', 29.99)
) AS v(slug, name, description, duration, price)
WHERE t.slug = 'prowash'
ON CONFLICT (tenant_id, slug) DO NOTHING;

-- 3c. customers
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS loyalty_points INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS membership_tier TEXT NOT NULL DEFAULT 'Regular';

UPDATE customers
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)
WHERE tenant_id IS NULL;

ALTER TABLE customers ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_email_key;
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_tenant_email_key;
ALTER TABLE customers ADD CONSTRAINT customers_tenant_email_key UNIQUE (tenant_id, email);
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_membership_tier_check;
ALTER TABLE customers
  ADD CONSTRAINT customers_membership_tier_check
  CHECK (membership_tier IN ('Regular', 'Silver', 'Gold', 'VIP'));

-- 3d. vehicles
ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE;

UPDATE vehicles v
SET tenant_id = c.tenant_id
FROM customers c
WHERE v.customer_id = c.id AND v.tenant_id IS NULL;

UPDATE vehicles
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)
WHERE tenant_id IS NULL;

ALTER TABLE vehicles ALTER COLUMN tenant_id SET NOT NULL;

-- 3e. staff
ALTER TABLE staff
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
  ADD COLUMN IF NOT EXISTS base_salary NUMERIC(12, 2) NOT NULL DEFAULT 0;

UPDATE staff
SET
  tenant_id = COALESCE(tenant_id, (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)),
  branch_id = COALESCE(branch_id, (
    SELECT b.id FROM branches b
    JOIN tenants t ON t.id = b.tenant_id
    WHERE t.slug = 'prowash' AND b.code = 'MAIN'
    LIMIT 1
  ))
WHERE tenant_id IS NULL OR branch_id IS NULL;

ALTER TABLE staff ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_commission_rate_check;
ALTER TABLE staff
  ADD CONSTRAINT staff_commission_rate_check
  CHECK (commission_rate >= 0 AND commission_rate <= 100);
ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_base_salary_check;
ALTER TABLE staff
  ADD CONSTRAINT staff_base_salary_check
  CHECK (base_salary >= 0);

-- 3f. business_settings
ALTER TABLE business_settings
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;

UPDATE business_settings
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)
WHERE tenant_id IS NULL;

ALTER TABLE business_settings ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE business_settings DROP CONSTRAINT IF EXISTS business_settings_tenant_id_key;
ALTER TABLE business_settings ADD CONSTRAINT business_settings_tenant_id_key UNIQUE (tenant_id);

-- 3g. appointments
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS booking_code TEXT,
  ADD COLUMN IF NOT EXISTS invoice_number TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'online',
  ADD COLUMN IF NOT EXISTS addons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS promo_code TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

UPDATE appointments
SET
  tenant_id = COALESCE(tenant_id, (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)),
  branch_id = COALESCE(branch_id, (
    SELECT b.id FROM branches b
    JOIN tenants t ON t.id = b.tenant_id
    WHERE t.slug = 'prowash' AND b.code = 'MAIN'
    LIMIT 1
  )),
  subtotal = CASE WHEN subtotal = 0 THEN price ELSE subtotal END,
  booking_code = COALESCE(booking_code, 'PW-' || UPPER(LPAD(TO_HEX(id * 2654435), 8, '0'))),
  invoice_number = COALESCE(
    invoice_number,
    'INV-' || TO_CHAR(COALESCE(appointment_date, CURRENT_DATE), 'YYYYMMDD') || '-' || LPAD(id::TEXT, 4, '0')
  )
WHERE tenant_id IS NULL OR branch_id IS NULL OR booking_code IS NULL OR invoice_number IS NULL OR subtotal = 0;

ALTER TABLE appointments ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE appointments ALTER COLUMN booking_code SET NOT NULL;
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_booking_code_key;
ALTER TABLE appointments ADD CONSTRAINT appointments_booking_code_key UNIQUE (booking_code);
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_invoice_number_key;
ALTER TABLE appointments ADD CONSTRAINT appointments_invoice_number_key UNIQUE (invoice_number);
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_source_check;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_source_check
  CHECK (source IN ('online', 'walk_in'));

-- 3h. payments
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE;

UPDATE payments p
SET tenant_id = a.tenant_id
FROM appointments a
WHERE p.appointment_id = a.id AND p.tenant_id IS NULL;

UPDATE payments
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'prowash' LIMIT 1)
WHERE tenant_id IS NULL;

ALTER TABLE payments ALTER COLUMN tenant_id SET NOT NULL;

-- 4. New Security & ERP Tables

-- 4a. Revocable database-backed sessions
CREATE TABLE IF NOT EXISTS user_sessions (
  id SERIAL PRIMARY KEY,
  jti TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMP NOT NULL,
  revoked_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 4b. Promo vouchers
CREATE TABLE IF NOT EXISTS promos (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0),
  min_spend NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (min_spend >= 0),
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at DATE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, code)
);

INSERT INTO promos (tenant_id, code, description, discount_type, discount_value, min_spend, max_uses, active)
SELECT t.id, 'WELCOME10', '10% welcome discount for online & walk-in orders', 'percent', 10, 20, 500, TRUE
FROM tenants t
WHERE t.slug = 'prowash'
ON CONFLICT (tenant_id, code) DO NOTHING;

-- 4c. Inventory consumables
CREATE TABLE IF NOT EXISTS inventory_items (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Chemical',
  unit TEXT NOT NULL DEFAULT 'bottle',
  stock NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock NUMERIC(12, 2) NOT NULL DEFAULT 5 CHECK (min_stock >= 0),
  unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, sku)
);

INSERT INTO inventory_items (tenant_id, branch_id, sku, name, category, unit, stock, min_stock, unit_cost)
SELECT t.id, b.id, v.sku, v.name, v.category, v.unit, v.stock, v.min_stock, v.unit_cost
FROM tenants t
LEFT JOIN branches b ON b.tenant_id = t.id AND b.code = 'MAIN'
CROSS JOIN (
  VALUES
    ('CHM-SHAMP-01', 'pH-Neutral Snow Foam Shampoo', 'Chemical', 'liter', 25, 10, 6.50),
    ('CHM-WAX-01', 'Carnauba Spray Wax', 'Chemical', 'bottle', 14, 6, 12.00),
    ('SUP-MF-01', 'Premium Microfiber Towel', 'Supplies', 'pcs', 40, 15, 2.25),
    ('CHM-TIRE-01', 'Silicone Tire Dressing', 'Chemical', 'liter', 4, 8, 9.75)
) AS v(sku, name, category, unit, stock, min_stock, unit_cost)
WHERE t.slug = 'prowash'
ON CONFLICT (tenant_id, sku) DO NOTHING;

-- 4d. Inventory movements ledger
CREATE TABLE IF NOT EXISTS inventory_movements (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out', 'adjustment')),
  quantity NUMERIC(12, 2) NOT NULL,
  unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  actor_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 4e. Operational expenses
CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('supplies', 'utilities', 'rent', 'payroll', 'maintenance', 'marketing', 'other')),
  description TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  actor_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

INSERT INTO expenses (tenant_id, branch_id, category, description, amount, expense_date)
SELECT t.id, b.id, v.category, v.description, v.amount, CURRENT_DATE
FROM tenants t
LEFT JOIN branches b ON b.tenant_id = t.id AND b.code = 'MAIN'
CROSS JOIN (
  VALUES
    ('utilities', 'Monthly water recycling & electricity bill', 180.00),
    ('supplies', 'Bulk snow foam shampoo restock', 95.00)
) AS v(category, description, amount)
WHERE t.slug = 'prowash'
  AND NOT EXISTS (SELECT 1 FROM expenses e WHERE e.tenant_id = t.id);

-- 4f. Security & ERP audit logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  actor_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL DEFAULT 'anonymous',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 5. High-Traffic Composite & Partial B-Tree Indexes
CREATE INDEX IF NOT EXISTS idx_appointments_tenant_date_status
  ON appointments (tenant_id, appointment_date, status);

CREATE INDEX IF NOT EXISTS idx_appointments_tenant_branch_slot
  ON appointments (tenant_id, branch_id, appointment_date, appointment_time)
  WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_appointments_tenant_created_desc
  ON appointments (tenant_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_tenant_idempotency
  ON appointments (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_tenant_name
  ON customers (tenant_id, name);

CREATE INDEX IF NOT EXISTS idx_customers_tenant_join_date
  ON customers (tenant_id, join_date DESC);

CREATE INDEX IF NOT EXISTS idx_payments_tenant_status_paid
  ON payments (tenant_id, status, paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_items_tenant_stock
  ON inventory_items (tenant_id, stock, min_stock);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_tenant_item
  ON inventory_movements (tenant_id, item_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_expenses_tenant_date
  ON expenses (tenant_id, expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_created
  ON audit_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
  ON user_sessions (user_id, expires_at)
  WHERE revoked_at IS NULL;
