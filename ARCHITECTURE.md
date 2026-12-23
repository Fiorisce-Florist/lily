# Fiorisce architecture

Fiorisce is a modular monolith built with Next.js App Router, PostgreSQL/Prisma, Better Auth, DOKU Checkout, Resend, and Mixpanel.

## Boundaries

- `src/app` owns routes and thin mutation adapters. Every protected action/API authorizes requests itself. Proxy redirects are navigation conveniences, not the authorization boundary.
- `src/server` contains server-only cart/checkout services, order queries and transitions, authorization guards, maintenance jobs, and distributed rate limits.
- `src/modules` contains feature UI, presentation state, and client hooks. UI imports safe DTO types and action adapters, never Prisma or runtime server services. Operational admin server components are explicit exceptions.
- `src/lib` contains shared pure rules and validators plus integration entry points. Database/payment/email integration modules are marked server-only. Pure validators and DTO types can be used by either runtime.
- Existing catalog/admin/profile adapters still contain some queries. Refactoring these into feature services is incremental; do not introduce a generic repository layer solely to wrap Prisma calls.

## Transaction rules

Cart mutations and checkout preparation lock the cart row. Selected cart lines are reserved by a persisted checkout attempt before any external payment request. Guest merges have an idempotency key. Money calculations use Decimal; provider invoices use whole IDR.

Provider calls happen outside database transactions. Checkout timeout and response/storage failures preserve the order as pending for reconciliation. An attempt never automatically dispatches another create request. Use the existing order to recover.

Webhook, reconciliation, and fulfillment use the same order-row lock and shared transition rules. Verified DOKU success wins over pending/expiry, including late success; fulfillment never regresses. Admins cannot confirm payment. Status history identifies system or admin changes.

Outbox insertion is atomic with the corresponding order transition. Workers use database leases, stable idempotency keys, and bounded retries. Reading orders never expires or mutates them.

## Data and cache

Order contact and address snapshots preserve checkout details independently of mutable profiles and diagnostic logs. DTOs expose only the data their consumers need. Input is validated at server boundaries with Zod; user and resource ownership are checked independently.

Catalog cache entries expire after five minutes. Database exceptions escape the cached function, so failures cannot become cached empty results. Product/category/tag mutations invalidate embedded catalog data. User-specific queries never share public catalog caches.

Orders and users use server pagination with URL state. Query indexes match expiration/reconciliation and user-history access patterns. Configure runtime database pools for the hosting connection budget.

## Operations and tests

See `docs/reliability-release.md` for the one-minute scheduler, secrets, logging/redaction, data retention, migration/rollback procedure, and recovery of UNKNOWN/NEEDS_REVIEW payments.

Unit tests cover pure rules. Integration tests use disposable PostgreSQL to exercise authentication, locks, idempotency, payment races, job leases, and shared limits. Playwright tests run the actual Next.js UI with a local DOKU fake. CI verifies migrations, lint, types, unit/integration tests, production build, and browser flows.

Read the installed Next.js guides before changing framework conventions. Preserve the Mixpanel event and identity contract in `AGENTS.md`.
