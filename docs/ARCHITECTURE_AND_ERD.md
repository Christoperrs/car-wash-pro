# Architecture, ERD & Business Flow Processes

## 1. Multi-Tenant SaaS / ERP Data Model (ERD)

All tenant-owned tables are isolated via `tenant_id` (`tenants.id`) and indexed for high-traffic queries.

```mermaid
erDiagram
    TENANTS ||--o{ BRANCHES : operates
    TENANTS ||--o{ ADMIN_USERS : employs
    TENANTS ||--o{ USER_SESSIONS : tracks
    TENANTS ||--o{ SERVICES : offers
    TENANTS ||--o{ CUSTOMERS : serves
    TENANTS ||--o{ STAFF : hires
    TENANTS ||--o{ PROMOS : runs
    TENANTS ||--o{ INVENTORY_ITEMS : stocks
    TENANTS ||--o{ EXPENSES : incurs
    TENANTS ||--o{ AUDIT_LOGS : records
    TENANTS ||--|| BUSINESS_SETTINGS : configures

    BRANCHES ||--o{ STAFF : assigns
    BRANCHES ||--o{ APPOINTMENTS : hosts
    BRANCHES ||--o{ INVENTORY_ITEMS : stores
    BRANCHES ||--o{ EXPENSES : logs

    ADMIN_USERS ||--o{ USER_SESSIONS : holds
    ADMIN_USERS ||--o{ AUDIT_LOGS : triggers
    ADMIN_USERS ||--o{ INVENTORY_MOVEMENTS : records
    ADMIN_USERS ||--o{ EXPENSES : records

    CUSTOMERS ||--o{ VEHICLES : owns
    CUSTOMERS ||--o{ APPOINTMENTS : books
    VEHICLES ||--o{ APPOINTMENTS : serviced_in
    SERVICES ||--o{ APPOINTMENTS : selected_for
    STAFF ||--o{ APPOINTMENTS : assigned_to
    APPOINTMENTS ||--o| PAYMENTS : settled_by
    PAYMENTS ||--o{ PAYMENT_EVENTS : deduplicates
    INVENTORY_ITEMS ||--o{ INVENTORY_MOVEMENTS : has_ledger

    TENANTS {
        int id PK
        string slug UK
        string name
        string plan
        string status
        string currency
        decimal tax_rate
        timestamp trial_ends_at
    }

    BRANCHES {
        int id PK
        int tenant_id FK
        string code
        string name
        string open_time
        string close_time
        int max_bays_per_slot
        boolean active
    }

    ADMIN_USERS {
        int id PK
        int tenant_id FK
        string email UK
        string name
        string role
        boolean active
        boolean must_change_password
        int failed_login_attempts
        timestamp locked_until
    }

    USER_SESSIONS {
        int id PK
        string jti UK
        int user_id FK
        int tenant_id FK
        timestamp expires_at
        timestamp revoked_at
    }

    APPOINTMENTS {
        int id PK
        int tenant_id FK
        int branch_id FK
        string booking_code UK
        string invoice_number UK
        string source
        int customer_id FK
        int vehicle_id FK
        int service_id FK
        int staff_id FK
        jsonb addons_json
        string promo_code
        decimal subtotal
        decimal discount_amount
        decimal tax_amount
        decimal price
        decimal commission_amount
        string idempotency_key
        date appointment_date
        string appointment_time
        string status
        string payment_status
    }

    PAYMENTS {
        int id PK
        int tenant_id FK
        int appointment_id FK
        decimal amount
        string method
        string status
        string gateway_provider
        string gateway_order_id UK
        string checkout_url
        timestamp paid_at
    }

    PAYMENT_EVENTS {
        int id PK
        int tenant_id FK
        int payment_id FK
        string provider
        string event_key UK
        string raw_status
        decimal amount
        timestamp processed_at
    }
```

---

## 2. End-to-End Business Process Flows

### A. SaaS Onboarding, Booking, POS & Finance
```mermaid
flowchart TD
    R["Owner Registers (/register)"] --> P["Provision Tenant, MAIN Branch, Settings, Services & Inventory"]
    P --> ADM["Admin ERP Workspace (/admin)"]
    C["Customer Books (/book)"] --> S1["Select Branch, Package, Add-ons & Date"]
    S1 --> S2["Check Bay Availability & Validate Promo Server-Side"]
    S2 --> S3["POST /api/appointments + Idempotency-Key + Advisory Lock"]
    S3 --> PAY["Pay Online via Midtrans / Sandbox (/pay/:bookingCode)"]
    PAY --> WH["Idempotent Webhook Settlement (payment_events + FOR UPDATE)"]
    WH --> T["Track Live Wash Progress (/track)"]
    W["Walk-In POS (/admin/pos)"] --> FIN["Settle Payment, Credit Loyalty Points & Staff Commission"]
    WH --> FIN
    INV["Inventory Restock (/admin/inventory)"] -->|"Optional auto-expense"| EXP["Operational Expenses (/admin/finance)"]
    FIN --> PNL["P&L Reports (/admin/reports)"]
    EXP --> PNL
```

### B. Security & High-Traffic Request Pipeline
```mermaid
flowchart LR
    REQ["HTTP Request"] --> RL["Netlify Edge Rate Limit"]
    RL --> CSRF["CSRF Origin Check (Mutations)"]
    CSRF --> AUTH["Fail-Closed HMAC + DB Session + RBAC"]
    AUTH --> ZOD["Zod Schema + 64KB Body Cap"]
    ZOD --> TX["PostgreSQL Transaction + tenant_id + Advisory Lock"]
    TX --> AUD["Audit Log Recording"]
    AUD --> RES["Security Headers / Durable CDN Cache"]
```

---

## 3. High-Traffic Database & Caching Architecture

1. **Composite & Partial B-Tree Indexes**
   - `idx_appointments_tenant_date_status`: `(tenant_id, appointment_date, status)` for queue filtering.
   - `idx_appointments_tenant_branch_slot`: `(tenant_id, branch_id, appointment_date, appointment_time) WHERE status <> 'cancelled'` for fast slot availability checks.
   - `idx_appointments_tenant_idempotency`: `UNIQUE (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
   - `idx_payments_tenant_gateway_order`: `(tenant_id, gateway_order_id) WHERE gateway_order_id IS NOT NULL`.
   - Additional tenant-scoped indexes on `customers`, `payments`, `payment_events`, `inventory_items`, `inventory_movements`, `expenses`, `audit_logs`, and active `user_sessions`.
2. **Concurrency Guarantees**
   - `pg_advisory_xact_lock` serializes concurrent `Idempotency-Key` retries and bay-slot reservations (`slot:<tenantId>:<branchId>:<date>:<time>`).
   - `FOR UPDATE` row locking prevents lost updates on `customers.total_spent`, `customers.loyalty_points`, `promos.used_count`, and `inventory_items.stock`.
   - `payment_events (event_key UNIQUE)` guarantees idempotent webhook processing.
3. **Netlify Durable Edge Caching**
   - Public `GET /api/services`, `GET /api/branches`, and `GET /api/settings` serve cached responses with `Netlify-CDN-Cache-Control: public, durable, s-maxage=60, stale-while-revalidate=300` and `Netlify-Cache-Tag` per tenant.
   - Admin mutations call `purgeCache({ tags })` automatically to invalidate stale edge entries.
