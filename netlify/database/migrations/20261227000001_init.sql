-- Initial schema for Car Wash Pro

CREATE TABLE IF NOT EXISTS services (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  duration TEXT NOT NULL,
  price NUMERIC(10, 2) NOT NULL,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  popular BOOLEAN NOT NULL DEFAULT FALSE,
  available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  join_date DATE NOT NULL DEFAULT CURRENT_DATE,
  total_spent NUMERIC(10, 2) NOT NULL DEFAULT 0,
  last_visit DATE,
  visits INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
  service_name TEXT NOT NULL,
  appointment_date DATE NOT NULL,
  appointment_time TEXT NOT NULL,
  vehicle_type TEXT NOT NULL DEFAULT 'sedan',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  price NUMERIC(10, 2) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Seed default services
INSERT INTO services (slug, name, description, duration, price, features, popular, available)
VALUES
  (
    'basic',
    'Basic Wash',
    'Exterior wash, wheel cleaning, and hand drying',
    '30 mins',
    29.99,
    '["Exterior wash", "Wheel cleaning", "Hand drying", "Window cleaning"]'::jsonb,
    FALSE,
    TRUE
  ),
  (
    'premium',
    'Premium Wash',
    'Basic wash plus interior vacuum and dashboard cleaning',
    '45 mins',
    49.99,
    '["Everything in Basic Wash", "Interior vacuum", "Dashboard cleaning", "Tire dressing", "Air freshener"]'::jsonb,
    TRUE,
    TRUE
  ),
  (
    'ultimate',
    'Ultimate Detail',
    'Complete interior and exterior detailing with wax',
    '3 hours',
    149.99,
    '["Everything in Premium Wash", "Clay bar treatment", "Wax application", "Leather conditioning", "Engine bay cleaning", "Paint protection"]'::jsonb,
    FALSE,
    TRUE
  )
ON CONFLICT (slug) DO NOTHING;

-- Seed default admin user (admin@example.com / admin123)
INSERT INTO admin_users (email, name, password_hash)
VALUES (
  'admin@example.com',
  'Admin',
  'prowash2026:66715a0145250d63ce40f11d0996084d8c12cb5fabb93a0b2634765b083380e269cf357f3b95ef7de69b1ae7072e1cb4e16463ae1fe8205fdaaff76d9737eb46'
)
ON CONFLICT (email) DO NOTHING;

-- Seed sample customers
INSERT INTO customers (name, email, phone, join_date, total_spent, last_visit, visits)
VALUES
  ('John Doe', 'john@example.com', '(555) 123-4567', '2024-01-15', 299.97, '2024-03-18', 5),
  ('Jane Smith', 'jane@example.com', '(555) 987-6543', '2024-02-01', 449.95, '2024-03-20', 3)
ON CONFLICT (email) DO NOTHING;

-- Seed sample appointments
INSERT INTO appointments (customer_id, customer_name, customer_email, customer_phone, service_id, service_name, appointment_date, appointment_time, vehicle_type, notes, status, price)
SELECT
  c.id, c.name, c.email, c.phone, s.id, s.name,
  CURRENT_DATE, '10:00', 'sedan', 'Please focus on wheels', 'pending', s.price
FROM customers c, services s
WHERE c.email = 'john@example.com' AND s.slug = 'premium'
  AND NOT EXISTS (SELECT 1 FROM appointments LIMIT 1);

INSERT INTO appointments (customer_id, customer_name, customer_email, customer_phone, service_id, service_name, appointment_date, appointment_time, vehicle_type, notes, status, price)
SELECT
  c.id, c.name, c.email, c.phone, s.id, s.name,
  CURRENT_DATE, '14:00', 'suv', '', 'completed', s.price
FROM customers c, services s
WHERE c.email = 'jane@example.com' AND s.slug = 'ultimate'
  AND (SELECT COUNT(*) FROM appointments) < 2;
