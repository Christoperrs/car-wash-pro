# API Reference & RBAC Matrix

All API responses include strict HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Permissions-Policy`) and validate JSON payloads with **Zod** (64 KB body size cap).

---

## 1. RBAC Role Permissions Matrix

| Module / Capability | `owner` | `manager` | `cashier` | `washer` |
|---|:---:|:---:|:---:|:---:|
| Dashboard & Analytics | ✅ | ✅ | ✅ | ❌ |
| Walk-In POS Checkout | ✅ | ✅ | ✅ | ❌ |
| Appointments (View & Wash Status) | ✅ | ✅ | ✅ | ✅ *(status only, no cancel)* |
| Appointments (Assign Washer, Payments, Cancel) | ✅ | ✅ | ✅ | ❌ |
| Customers & Loyalty CRM | ✅ | ✅ | ✅ | ❌ |
| Services, Staff, Inventory, Promos, Expenses, P&L Reports | ✅ | ✅ | ❌ | ❌ |
| Branches & Business Settings | ✅ | ✅ | ❌ | ❌ |
| Audit Logs | ✅ | ✅ | ❌ | ❌ |
| Team & Role Management (`/api/team`) | ✅ | ❌ | ❌ | ❌ |
| Own Account Password Change | ✅ | ✅ | ✅ | ✅ |

---

## 2. Public Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Database connectivity & latency check |
| `GET` | `/api/services?tenant=&category=` | Cached active wash packages & add-ons |
| `GET` | `/api/branches?tenant=` | Cached active branches |
| `GET` | `/api/settings?tenant=` | Cached business profile, currency & tax rate |
| `GET` | `/api/availability?date=YYYY-MM-DD&branchId=&tenant=` | Real-time remaining bay slots |
| `POST` | `/api/promos/validate` | Server-side promo voucher preview |
| `POST` | `/api/appointments` | Online booking (supports `Idempotency-Key` header) |
| `GET` | `/api/track?code=PW-XXXXXXXX&verify=` | Masked booking status lookup |
| `POST` | `/api/payments/checkout` | Create Midtrans Snap or Sandbox payment URL |
| `GET` | `/api/payments/status?code=&verify=` | Real-time payment status check |
| `POST` | `/api/payments/sandbox-complete` | Complete HMAC-signed sandbox payment |
| `POST` | `/api/payments/webhook` | Midtrans SHA-512 verified webhook receiver |

---

## 3. Authentication & SaaS Onboarding

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/auth/register` | Self-service SaaS tenant + owner registration |
| `POST` | `/api/auth/login` | Session login (5-fail lockout, constant-time anti-enumeration) |
| `POST` | `/api/auth/logout` | Revokes current session in `user_sessions` and clears cookie |
| `GET` | `/api/auth/me` | Returns authenticated `{ user, tenant }` |

---

## 4. Authenticated ERP Endpoints

| Method | Path | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/api/dashboard` | `owner`, `manager`, `cashier` | Daily KPIs, low-stock count, net profit, weekly chart |
| `GET` | `/api/reports?range=week\|month\|year` | `owner`, `manager` | Complete P&L summary, revenue series, expense breakdown |
| `GET` | `/api/analytics` | `owner`, `manager`, `cashier` | Peak hours, vehicle distribution, payment methods |
| `GET` | `/api/predictions` | `owner`, `manager`, `cashier` | 7-day demand & revenue forecast |
| `GET / PATCH` | `/api/appointments`, `/api/appointments/:id` | All *(scoped)* | Paginated queue, washer assignment, status & payment updates |
| `GET / POST / PATCH` | `/api/customers`, `/api/customers/:id` | `owner`, `manager`, `cashier` | Paginated CRM, loyalty points & tiers |
| `POST / PATCH / DELETE` | `/api/services`, `/api/services/:id` | `owner`, `manager` | Manage packages & add-ons (auto-purges edge cache) |
| `GET / POST / PATCH / DELETE` | `/api/staff`, `/api/staff/:id` | `owner`, `manager` *(GET also `cashier`)* | Staff roster, commission rates & MTD earnings |
| `GET / POST / PATCH / DELETE` | `/api/inventory`, `/api/inventory/:id` | `owner`, `manager` *(GET also `cashier`)* | Consumables stock & low-stock thresholds |
| `GET / POST` | `/api/inventory/:id/movements` | `owner`, `manager` *(GET also `cashier`)* | Atomic stock-in/out/adjustment + optional auto-expense |
| `GET / POST / DELETE` | `/api/expenses`, `/api/expenses/:id` | `owner`, `manager` | Paginated operational expenses |
| `GET / POST / PATCH / DELETE` | `/api/promos`, `/api/promos/:id` | `owner`, `manager` *(GET also `cashier`)* | Promo voucher CRUD |
| `POST / PATCH / DELETE` | `/api/branches`, `/api/branches/:id` | `owner`, `manager` | Multi-branch CRUD (auto-purges edge cache) |
| `GET / POST / PATCH` | `/api/team`, `/api/team/:id` | `owner` | Manage team users & RBAC roles (revokes sessions on change) |
| `GET` | `/api/audit-logs` | `owner`, `manager` | Paginated security & ERP audit trail |
| `PATCH` | `/api/settings` | `owner`, `manager` *(password: all)* | Update business profile/tax/currency or change own password |
