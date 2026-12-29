# Car Wash Pro — Multi-Tenant SaaS & ERP Platform

A full-stack, multi-tenant **Car Wash & Detailing SaaS / ERP** application built with **React, TypeScript, Tailwind CSS, Netlify Functions, and Netlify Database (PostgreSQL)**.

Designed for commercial multi-merchant deployment with **Role-Based Access Control (RBAC)**, **Walk-In POS**, **Automatic Online Payments (Midtrans Snap + Webhook)**, **Consumables Inventory**, **Profit & Loss (P&L) Finance**, **Loyalty CRM**, and **High-Traffic Security Hardening**.

---

## Key Features

### Public & Customer Experience
- **Landing, Facilities & Pricing (`/`, `/facilities`, `/prices`)**: Showcases wash packages and optional add-ons served from PostgreSQL with Netlify Durable Edge Caching.
- **Multi-Branch Online Booking (`/book`)**: Branch selection, package & add-ons multi-select, real-time bay slot availability (`/api/availability`), server-side promo voucher validation (`/api/promos/validate`), and idempotent booking (`Idempotency-Key` + `pg_advisory_xact_lock`).
- **Automatic Online Payment (`/pay/:bookingCode`)**: Supports **Midtrans Snap** (QRIS, Virtual Account, Credit Card, E-Wallet) with SHA-512 webhook verification, plus a built-in HMAC-signed Sandbox Simulator when live keys are not yet configured.
- **Privacy-Safe Wash Tracking (`/track`)**: Real-time wash progress (`pending` → `confirmed` → `in_progress` → `completed`) verified by unguessable Booking Code (`PW-XXXXXXXX`) + email/plate with masked PII.
- **SaaS Self-Service Onboarding (`/register`)**: New car wash businesses can sign up for a 14-day Pro trial with automatic tenant, branch, services, and starter inventory provisioning.

### SaaS / ERP Admin Console (`/admin`)
- **Executive Dashboard (`/admin`)**: Daily revenue, net profit today, monthly expenses, active wash queue, low-stock alerts, and weekly revenue chart.
- **Walk-In POS Checkout (`/admin/pos`)**: Fast counter checkout with add-ons, promo codes, washer assignment, immediate payment (`cash`, `qris`, `transfer`, `card`), and printable digital receipt.
- **Appointments & Queue (`/admin/appointments`)**: Searchable, paginated wash queue, operational status workflow, washer assignment, payment links, and printable invoices.
- **CRM & Loyalty (`/admin/customers`)**: Customer directory with automatic `total_spent`, `loyalty_points`, and membership tiers (`Regular`, `Silver`, `Gold`, `VIP`).
- **Staff & Commissions (`/admin/staff`)**: Branch assignment, commission rate (`%`), base salary, and month-to-date (MTD) completed jobs & earned commissions.
- **Inventory & Consumables (`/admin/inventory`)**: Stock tracking with low-stock alerts, atomic stock-in/out/adjustment ledger, and optional auto-recording of restock costs to Expenses.
- **Finance & P&L (`/admin/finance`, `/admin/reports`)**: Operational expenses CRUD, Profit & Loss statement (Gross Revenue − Expenses − Staff Commissions = Net Profit), and formula-safe CSV export.
- **Promo Vouchers (`/admin/promos`)**: Percentage or fixed discounts with min-spend, max-uses, and expiration dates.
- **Analytics & Demand Forecast (`/admin/analytics`, `/admin/predictions`)**: Peak hours, vehicle type distribution, payment method breakdown, and 7-day revenue projection.
- **Workspace Settings & RBAC (`/admin/settings`, `/admin/audit-logs`)**: Multi-branch management, team & role management (`owner`, `manager`, `cashier`, `washer`), strong password policy, and security/ERP audit trail.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite 5, Tailwind CSS 3, React Router 6, Recharts, Lucide Icons |
| Backend API | Netlify Functions (TypeScript `.mts`), Zod validation |
| Database | Netlify Database (PostgreSQL) with SQL migrations in `netlify/database/migrations/` |
| Payments | Midtrans Snap API + SHA-512 Webhook + HMAC Sandbox Simulator |
| Caching & Edge | Netlify Durable CDN Cache (`@netlify/cache` tag purging) + Netlify Rate Limiting |
| Testing | Vitest + `@netlify/database-dev` (in-memory PostgreSQL integration tests) |

---

## Project Structure

```text
car-wash-pro/
├── docs/
│   ├── ARCHITECTURE_AND_ERD.md      # Business processes, full ERD, indexing & caching
│   ├── API_REFERENCE.md             # REST API endpoints & RBAC permissions matrix
│   └── SECURITY_AND_DEPLOYMENT.md   # OWASP Top 10 hardening, Midtrans & Netlify setup
├── netlify/
│   ├── database/migrations/         # Sequential PostgreSQL migrations (auto-applied on deploy)
│   └── functions/                   # Serverless API endpoints + shared lib/
│       └── lib/                     # auth.mts, security.mts, payment-gateway.mts, audit.mts, tenant.mts
├── src/
│   ├── context/AuthContext.tsx      # Session, tenant metadata & RBAC helpers
│   ├── layouts/                     # PublicLayout & RBAC-aware AdminLayout
│   ├── lib/csv.ts                   # Formula-injection-safe CSV export
│   └── pages/                       # Public pages + lazy-loaded Admin ERP pages
├── tests/                           # Security unit tests & PostgreSQL migration/payment tests
├── netlify.toml                     # Build config, SPA redirects & HTTP security headers
└── vite.config.ts                   # Manual chunk splitting for optimal edge caching
```

---

## Local Development & Testing

### Prerequisites
- Node.js 20.12+ (recommended: Node 22)
- npm 10+

### Install & Verify
```bash
npm install
npm test        # Runs Vitest security tests & PostgreSQL migration/payment tests
npm run build   # Type-checks and builds production bundle into dist/
```

### Strict Functions Typecheck
```bash
npx tsc --noEmit --moduleResolution bundler --target ES2022 --module ESNext \
  --allowImportingTsExtensions --skipLibCheck --strict \
  netlify/functions/*.mts netlify/functions/lib/*.mts
```

### Run with Netlify Dev (Full Functions + Local Postgres)
```bash
npx netlify dev
```

---

## Deployment on Netlify

1. Connect this GitHub repository (`main` branch) to your Netlify site.
2. Configure **Environment Variables** in Netlify (*Project configuration > Environment variables*, scope: **Functions**):
   - `AUTH_SECRET` *(required, secret)*: Minimum 32-character random string for HMAC session signing.
   - `MIDTRANS_SERVER_KEY` *(optional, secret)*: Your Midtrans Server Key for live/sandbox Snap payments.
   - `MIDTRANS_IS_PRODUCTION` *(optional)*: `"false"` for Midtrans Sandbox, `"true"` for Production.
3. Ensure your Netlify team plan supports **Netlify Database** (Credit-based plans). Migrations in `netlify/database/migrations/` run automatically on deploy.
4. Set your Midtrans **Payment Notification URL** to `https://<your-site>.netlify.app/api/payments/webhook`.

---

## Documentation

- [Architecture, ERD & Flow Process](docs/ARCHITECTURE_AND_ERD.md)
- [API Reference & RBAC Matrix](docs/API_REFERENCE.md)
- [Security Hardening & Deployment Guide](docs/SECURITY_AND_DEPLOYMENT.md)
