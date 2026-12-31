# Project structure

The route groups below describe the planned application shape across all eight phases. Phase 1 creates the shared runtime and security foundation; feature routes are added with their phase so every route ships with its data-access and authorization rules.

```text
.
├── .github/
│   └── workflows/
│       └── ci.yml
├── docs/
│   └── project-structure.md
├── drizzle/
│   ├── migrations/
│   └── seed.ts
├── src/
│   ├── app/
│   │   ├── (marketing)/
│   │   │   ├── page.tsx                         # /
│   │   │   ├── pricing/page.tsx                 # /pricing
│   │   │   ├── features/page.tsx                # /features
│   │   │   ├── security/page.tsx                # /security
│   │   │   └── legal/
│   │   │       ├── privacy/page.tsx             # /legal/privacy
│   │   │       └── terms/page.tsx               # /legal/terms
│   │   ├── (auth)/
│   │   │   ├── login/page.tsx                   # /login
│   │   │   ├── signup/page.tsx                  # /signup
│   │   │   └── onboarding/page.tsx              # /onboarding
│   │   ├── (tenant)/
│   │   │   └── tenant/[tenantSlug]/             # Internal target for tenant-host rewrites
│   │   │       ├── page.tsx                     # {tenant}.yourapp.com/
│   │   │       ├── book/[serviceSlug]/page.tsx
│   │   │       ├── book/[serviceSlug]/checkout/page.tsx
│   │   │       └── booking/[bookingReference]/page.tsx
│   │   ├── (dashboard)/
│   │   │   └── dashboard/[tenantSlug]/
│   │   │       ├── page.tsx                     # /dashboard/{tenantSlug}
│   │   │       ├── calendar/page.tsx
│   │   │       ├── bookings/page.tsx
│   │   │       ├── services/page.tsx
│   │   │       ├── availability/page.tsx
│   │   │       ├── integrations/page.tsx
│   │   │       ├── team/page.tsx
│   │   │       ├── payouts/page.tsx
│   │   │       └── settings/page.tsx
│   │   ├── api/
│   │   │   ├── health/route.ts
│   │   │   ├── auth/[...all]/route.ts
│   │   │   ├── tenants/[tenantSlug]/availability/route.ts
│   │   │   ├── tenants/[tenantSlug]/bookings/route.ts
│   │   │   ├── payments/stripe/webhook/route.ts
│   │   │   └── integrations/calendar/webhook/route.ts
│   │   ├── layout.tsx
│   │   └── globals.css
│   ├── components/
│   │   ├── ui/                                   # Accessible shared primitives
│   │   ├── forms/
│   │   └── navigation/
│   ├── db/
│   │   ├── schema/
│   │   └── rls.ts
│   ├── jobs/                                     # Durable Inngest workflows
│   ├── lib/
│   │   ├── env.ts
│   │   ├── routing-env.ts                       # Edge-safe routing config; no service secrets
│   │   ├── logger.ts
│   │   ├── db.ts
│   │   ├── redis.ts
│   │   ├── auth/
│   │   ├── data-access/                          # Tenant-scoped, authorization-aware queries
│   │   ├── availability/                         # IANA timezone and slot calculations
│   │   ├── bookings/                             # Holds and transactional booking operations
│   │   ├── payments/
│   │   ├── integrations/
│   │   └── validation/                           # Shared Zod schemas
│   └── middleware.ts
├── .env.example
├── .eslintrc.json
├── next.config.ts
├── package.json
└── tsconfig.json
```

The sandbox has no npm registry access, so `package-lock.json` could not be resolved here. The first local `npm install` will create it; commit that file, then change CI's install command to `npm ci` and enable npm caching.

## Request and tenant boundary

`src/middleware.ts` accepts the platform domain and one validated tenant label, strips caller-supplied tenant headers, then rewrites a tenant host to `/tenant/{tenantSlug}/...`. That slug is only a routing hint. The tenant data-access layer must resolve it to an active organization, check the signed-in member's role for dashboard operations, and set the transaction-local tenant ID used by PostgreSQL RLS. Middleware does not perform database lookups and is not the authorization boundary.

`src/app/(tenant)/tenant/[tenantSlug]` is an internal route path. Direct requests to that path on the platform domain are rejected so callers cannot choose a tenant by adding a path segment.

## Phase ownership

- Phase 1: repository config, environment validation, security headers, host parsing, structured logging, and dependency readiness.
- Phase 2: Drizzle schema, migration SQL, PostgreSQL exclusion constraints, indexes, and RLS policies.
- Phase 3: authentication, tenant provisioning, active-tenant resolution, and RBAC/data-access guards.
- Phases 4–8: availability, transactional booking and payment, storefront, dashboard, calendar integrations, reminders, and deployment automation.
