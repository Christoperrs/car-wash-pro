-- Complete ERD migration: vehicles, staff, payments, business_settings, and extended appointment workflow

CREATE TABLE IF NOT EXISTS vehicles (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  plate_number TEXT NOT NULL,
  brand_model TEXT NOT NULL DEFAULT '',
  vehicle_type TEXT NOT NULL DEFAULT 'sedan',
  color TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE (customer_id, plate_number)
);

CREATE TABLE IF NOT EXISTS staff (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'Washer',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_settings (
  id SERIAL PRIMARY KEY,
  business_name TEXT NOT NULL DEFAULT 'ProWash Car Wash & Detailing',
  address TEXT NOT NULL DEFAULT '123 Wash Street, City, State 12345',
  phone TEXT NOT NULL DEFAULT '(555) 123-4567',
  open_time TEXT NOT NULL DEFAULT '08:00',
  close_time TEXT NOT NULL DEFAULT '18:00',
  max_bays_per_slot INTEGER NOT NULL DEFAULT 3,
  updated_at TIMESTAMP DEFAULT NOW()
);

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS plate_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS staff_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid';

-- Expand appointment status workflow: pending -> confirmed -> in_progress -> completed | cancelled
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_status_check
  CHECK (status IN ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled'));

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  amount NUMERIC(10, 2) NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'qris', 'transfer', 'card')),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid', 'refunded')),
  paid_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Seed default business settings
INSERT INTO business_settings (business_name, address, phone, open_time, close_time, max_bays_per_slot)
SELECT 'ProWash Car Wash & Detailing', '123 Wash Street, City, State 12345', '(555) 123-4567', '08:00', '18:00', 3
WHERE NOT EXISTS (SELECT 1 FROM business_settings);

-- Seed sample staff
INSERT INTO staff (name, phone, role, active)
SELECT 'Budi Santoso', '(555) 201-1122', 'Lead Detailer', TRUE
WHERE NOT EXISTS (SELECT 1 FROM staff);

INSERT INTO staff (name, phone, role, active)
SELECT 'Andi Wijaya', '(555) 201-3344', 'Washer', TRUE
WHERE (SELECT COUNT(*) FROM staff) < 2;

-- Ensure existing appointments have payment records
INSERT INTO payments (appointment_id, amount, method, status, paid_at)
SELECT id, price, 'cash', CASE WHEN status = 'completed' THEN 'paid' ELSE 'unpaid' END,
       CASE WHEN status = 'completed' THEN NOW() ELSE NULL END
FROM appointments
ON CONFLICT (appointment_id) DO NOTHING;

UPDATE appointments SET payment_status = 'paid' WHERE status = 'completed' AND payment_status = 'unpaid';
