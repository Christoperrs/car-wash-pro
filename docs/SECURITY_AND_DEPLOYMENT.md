# Security Hardening & Production Deployment Guide

## 1. Cybersecurity Controls Implemented

| Control | Implementation |
|---|---|
| **Fail-Closed Auth Secret** | `AUTH_SECRET` (>= 32 chars) is mandatory in `production`, `deploy-preview`, and `branch-deploy` contexts; throws `AuthConfigError` if missing or weak. |
| **Revocable Sessions** | Sessions are stored in `user_sessions` (`jti`, `expires_at`, `revoked_at`) alongside HMAC-SHA256 signed `HttpOnly`, `SameSite=Lax`, `Secure` cookies (24h TTL). Deactivating a user, changing their role, or changing password revokes sessions immediately. |
| **Brute-Force & Enumeration Defense** | Login locks accounts for 15 minutes after 5 failed attempts and executes a constant-time dummy `scrypt` check for unknown emails. |
| **Strong Password Policy** | Minimum 10 characters with uppercase, lowercase, and numeric digits enforced on tenant registration, team creation, and password changes. |
| **CSRF Protection** | All mutating endpoints (`POST`, `PATCH`, `DELETE`) verify `Origin` / `Referer` against the request `Host`. |
| **Input Validation & SQL Safety** | Every endpoint enforces a 64 KB body cap + Zod schema validation, parameterized PostgreSQL queries, and `LIKE` wildcard escaping (`\`, `%`, `_`). |
| **Anti-IDOR & PII Masking** | Public `/api/track` and `/api/payments/status` require an unguessable 8-hex `booking_code` (`PW-XXXXXXXX`) plus email/plate verification, and mask customer names & license plates. |
| **Payment Integrity** | Midtrans webhooks verify `SHA-512` `signature_key` using `crypto.timingSafeEqual`, reject underpayments, and deduplicate retries via `payment_events (event_key UNIQUE)`. |
| **HTTP & CSV Hardening** | `netlify.toml` sets `CSP`, `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. CSV exports neutralize formula prefixes (`=`, `+`, `-`, `@`). |
| **Edge Rate Limiting** | Netlify Function `rateLimit` rules protect auth, booking, tracking, availability, promo validation, and payment endpoints. |

---

## 2. Required Netlify Environment Variables

Configure these in **Netlify Dashboard → Project configuration → Environment variables** with scope set to **Functions**:

| Variable | Required | Secret? | Description |
|---|---|---|---|
| `AUTH_SECRET` | **Yes** | **Yes** | Random secret string, minimum 32 characters (e.g., `openssl rand -hex 32`). |
| `MIDTRANS_SERVER_KEY` | For live payments | **Yes** | Server Key from your Midtrans dashboard. If omitted, `/api/payments/checkout` uses the built-in HMAC-signed Sandbox Simulator. |
| `MIDTRANS_IS_PRODUCTION` | Optional | No | `"true"` for Midtrans Production, `"false"` (default) for Midtrans Sandbox. |
| `ALLOW_PAYMENT_SIMULATOR` | Optional | No | Set `"false"` in production if you want checkout to return `503` whenever `MIDTRANS_SERVER_KEY` is unset. |

---

## 3. Midtrans Webhook Setup

1. Log in to your Midtrans Dashboard (Sandbox or Production).
2. Go to **Settings → Configuration → Payment Notification URL**.
3. Set **Payment Notification URL** to:
   ```text
   https://<your-site-domain>/api/payments/webhook
   ```
4. Midtrans will send signed `POST` notifications on `settlement`, `capture`, `pending`, `expire`, `cancel`, `deny`, and `refund`.

---

## 4. Production Deployment Checklist

- [ ] Set `AUTH_SECRET` (>= 32 random chars, marked secret, scope **Functions**) in Netlify.
- [ ] Verify your Netlify team plan supports **Netlify Database** (Credit-based plans).
- [ ] Deploy from Git (`main` branch) so all 4 SQL migrations in `netlify/database/migrations/` run automatically.
- [ ] Sign in to `/admin/login` and immediately change any default seed password in **Settings → Security**.
- [ ] Verify `GET /api/health` returns `{ "status": "ok", "db": "connected" }`.
- [ ] Configure `MIDTRANS_SERVER_KEY` and Midtrans Notification URL for live automatic payments.
