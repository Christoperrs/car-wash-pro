-- Automatic Payment Gateway (Midtrans / Sandbox) + Database Integrity & Concurrency Hardening

-- 1. Extend payments table for payment gateway tracking
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS gateway_provider TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS gateway_order_id TEXT,
  ADD COLUMN IF NOT EXISTS checkout_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS snap_token TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_gateway_order_id_key;
ALTER TABLE payments ADD CONSTRAINT payments_gateway_order_id_key UNIQUE (gateway_order_id);

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN ('unpaid', 'pending', 'paid', 'failed', 'expired', 'refunded'));

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_amount_check;
ALTER TABLE payments ADD CONSTRAINT payments_amount_check CHECK (amount >= 0);

-- 2. Webhook event deduplication table (prevents double-crediting on gateway retries)
CREATE TABLE IF NOT EXISTS payment_events (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  event_key TEXT NOT NULL UNIQUE,
  raw_status TEXT NOT NULL,
  amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 3. Strengthen data integrity constraints on appointments & customers
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_amounts_check;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_amounts_check
  CHECK (price >= 0 AND subtotal >= 0 AND discount_amount >= 0 AND tax_amount >= 0 AND commission_amount >= 0);

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_non_negative_check;
ALTER TABLE customers
  ADD CONSTRAINT customers_non_negative_check
  CHECK (total_spent >= 0 AND loyalty_points >= 0 AND visits >= 0);

ALTER TABLE promos DROP CONSTRAINT IF EXISTS promos_used_count_check;
ALTER TABLE promos ADD CONSTRAINT promos_used_count_check CHECK (used_count >= 0);

-- 4. High-traffic indexes for payment lookups & webhook deduplication
CREATE INDEX IF NOT EXISTS idx_payments_tenant_gateway_order
  ON payments (tenant_id, gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_events_payment_id
  ON payment_events (payment_id, processed_at DESC);
