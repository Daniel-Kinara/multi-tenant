# Slotwise

Multi-tenant appointment booking with deposit holds, provider operations, calendar sync, and reminders. The application uses Next.js App Router, TypeScript, Drizzle ORM, PostgreSQL RLS, Upstash Redis, Better Auth, Stripe Connect, Inngest, Resend, and optional Twilio/Google/Microsoft integrations.

## Local setup

1. Use Node.js 22.11 or newer and npm 10.9 or newer.
2. Copy `.env.example` to `.env.local` and fill in the database, Redis, and auth values.
3. Install packages with `npm ci --include=dev` for a lockfile-exact install.
4. Apply SQL migrations with `npm run db:migrate`.
5. Start the app with `npm run dev`.

`npm run db:seed` adds a development-only `demo` workspace. It is intentionally disabled when `NODE_ENV=production`.

## PostgreSQL roles and tenant isolation

The migration creates `appointment_app` as `NOLOGIN NOSUPERUSER NOBYPASSRLS`, enables and forces RLS on tenant tables, and grants that role to the migration connection user. Tenant queries use `SET LOCAL ROLE appointment_app` and a transaction-local `app.current_tenant_id`.

Better Auth's global `user`, `session`, `account`, and `verification` records also use forced RLS, with a server-role-only policy for `appointment_app`. These identity tables do not use a tenant context because signup and sign-in happen before a workspace is selected. Migration `0003_auth_identity_rls.sql` installs this policy and removes conflicting policies from those four tables.

Workspace and booking times use Kenya's `Africa/Nairobi` timezone across all counties. Migration `0004_kenya_timezone.sql` updates existing timezone metadata to match; appointment instants remain stored in UTC.

When runtime and migration credentials differ, grant the app role to the runtime database login as part of database provisioning:

```sql
GRANT appointment_app TO appointment_runtime;
```

Use a non-superuser runtime connection. A superuser or `BYPASSRLS` login bypasses the database isolation layer. `MIGRATION_DATABASE_URL` can point to an owner connection for migrations; `DATABASE_URL` should be the restricted runtime login.

## Integrations to configure

- **Auth and email:** `BETTER_AUTH_SECRET` must be a random secret with at least 32 characters. Set `BETTER_AUTH_URL`, `RESEND_API_KEY`, and `EMAIL_FROM` to enable verification, invitations, booking emails, and reminders. Email verification at signup is currently disabled; signup creates a session and continues to workspace setup without sending a confirmation email.
- **Database and Redis:** Set `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN`. Booking and auth rate limits fail closed if Redis is unavailable.
- **Proxy identity:** Configure the trusted hosting proxy to provide `x-real-ip` and prevent direct origin access. Rate limiting deliberately ignores caller-controlled `x-forwarded-for` values.
- **Stripe deposits:** Configure `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_PLATFORM_FEE_BPS` before accepting deposits. The fee is basis points; set `0` explicitly if the platform fee is zero. Configure `/api/webhooks/stripe` for `payment_intent.succeeded`. Workspace owners complete Stripe Express onboarding before deposits are enabled.
- **Stripe Connect status:** Configure `STRIPE_CONNECT_WEBHOOK_SECRET` for `/api/webhooks/stripe-connect` and the `account.updated` and `account.application.deauthorized` events.
- **Durable jobs:** Configure `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`, then register `/api/inngest`. The transactional outbox dispatches confirmation, cancellation, and reschedule events. Inngest schedules reminders, expires 10-minute payment holds, syncs calendars, and writes confirmed bookings to external calendars.
- **Calendar OAuth:** Register the callback URLs `https://{APP_DOMAIN}/api/integrations/calendar/google/callback` and `https://{APP_DOMAIN}/api/integrations/calendar/microsoft/callback`. Set the matching calendar client ID and secret values. `TOKEN_ENCRYPTION_KEY` must be a Base64 encoded 32-byte key. Never commit it.
- **SMS:** Set all three Twilio variables (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) to enable SMS reminders.
- **Legal and pricing:** Set `PLATFORM_LEGAL_NAME`, `LEGAL_JURISDICTION`, `SUPPORT_EMAIL`, `PRIVACY_EMAIL`, `SOLO_PRICE_MONTHLY_MINOR`, and `TEAM_PRICE_MONTHLY_MINOR` after confirming business details. Legal routes remain visibly marked as drafts until reviewed.

For local subdomain testing, use `APP_DOMAIN=localhost` and open `demo.localhost:3000`. Production requires wildcard DNS and TLS for tenant subdomains.

## Commands

```text
npm run dev          Start Next.js locally
npm run build        Build the production app
npm run start        Serve the production build
npm run typecheck    Run strict TypeScript checking
npm run lint         Run ESLint
npm run db:migrate   Apply versioned SQL migrations
npm run db:seed      Add demo data in non-production environments
```

The GitHub Actions workflow runs typecheck, lint, and build on pushes and pull requests. It uses `npm ci --include=dev` to install from the committed lockfile.

## Launch requirements and current boundaries

- The pricing page reads monthly amounts from environment variables, but recurring Stripe subscription checkout, subscription webhooks, and plan enforcement are not implemented. Booking deposits use Stripe Connect PaymentIntents.
- Tenant subdomains are supported. Custom-domain DNS verification and provider-side domain provisioning are not implemented; production custom domains also require certificate provisioning from the hosting platform.
- Google and Microsoft calendar OAuth, busy-time polling, and booking event writes are implemented. Zoom/Google Meet link creation and a calendar disconnect/revocation UI are not implemented.
- Password login with an 8-character minimum and optional Google/Microsoft sign-in are implemented. MFA and passkey enrollment are not configured.
- Privacy, terms, and DPA pages are clearly marked as drafts. Set the legal entity, jurisdiction, contact addresses, and final retention/deletion commitments, then have counsel review them before accepting real customers.
- Stripe, email, SMS, Redis, and Inngest features require valid provider credentials and webhook registrations. CI runs typecheck, lint, and build; it does not provision those services or exercise live payment providers.

## Booking lifecycle

Availability is generated from provider-local hours and date overrides, translated through IANA timezone rules into UTC instants, and filtered against calendar busy intervals and active bookings. Checkout revalidates the slot, obtains a short Redis lock, locks the staff row in a serializable transaction, inserts a 10-minute hold, and relies on a PostgreSQL GiST exclusion constraint over buffer-adjusted occupied ranges. Stripe PaymentIntents are created server-side; a signed Stripe webhook is the only path that marks paid bookings confirmed. Expired or late paid holds are refunded with Stripe idempotency keys.

Customer booking links contain an unpredictable HMAC-derived bearer token; only a SHA-256 hash is stored. Keep the link private. Dashboards check organization membership and role on the server, and database operations still run with a tenant RLS context.
