# Project structure

```text
.
├── .github/workflows/ci.yml
├── docs/project-structure.md
├── drizzle/migrations/0001_core.sql
├── scripts/{migrate,seed}.ts
├── src/
│   ├── app/
│   │   ├── (marketing)/{page,pricing,features,security}/
│   │   ├── (marketing)/legal/{privacy,terms,dpa}/page.tsx
│   │   ├── (auth)/{login,signup,onboarding,invite}/
│   │   ├── tenant/[tenantSlug]/
│   │   │   ├── page.tsx
│   │   │   ├── book/[serviceSlug]/{page,checkout/page}.tsx
│   │   │   └── booking/[reference]/page.tsx
│   │   ├── dashboard/page.tsx
│   │   ├── dashboard/[tenantSlug]/{page,layout}.tsx
│   │   ├── dashboard/[tenantSlug]/{calendar,bookings,services,availability,integrations,team,payouts,settings}/page.tsx
│   │   ├── api/auth/[...all]/route.ts
│   │   ├── api/health/route.ts
│   │   ├── api/inngest/route.ts
│   │   ├── api/tenants/[tenantSlug]/{availability,bookings}/route.ts
│   │   ├── api/tenants/[tenantSlug]/bookings/[reference]/{route,ics/route}.ts
│   │   ├── api/integrations/calendar/[provider]/{start,callback}/route.ts
│   │   └── api/webhooks/{stripe,stripe-connect}/route.ts
│   ├── components/{auth,booking,dashboard,marketing}/
│   ├── db/schema.ts
│   ├── lib/availability/engine.ts
│   ├── lib/{auth,booking-expiry,calendar-crypto,calendar-oauth,calendar-sync,dashboard-actions,db,env,inngest,logger,outbox,payment-ledger,payments,rate-limit,redis,routing-env,tenancy,tenant-db}.ts
│   ├── lib/validation/tenant.ts
│   └── middleware.ts
├── .env.example
├── drizzle.config.ts
├── next.config.ts
├── package.json
└── tsconfig.json
```

The middleware rewrites `{tenant}.{APP_DOMAIN}/...` to the internal `src/app/tenant/[tenantSlug]/...` route. The subdomain is only a routing hint. API handlers resolve the active tenant from PostgreSQL, and tenant transactions set `app.current_tenant_id` before accessing tenant data. RLS remains the database boundary.

`src/lib/tenant-db.ts` is the tenant query entry point used by application routes and actions. Public API responses use no-store caching when they include availability or booking data. Calendar OAuth access and refresh tokens are encrypted with AES-256-GCM before storage.
