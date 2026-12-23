# Reliability release

This release makes DOKU the authority for payment confirmation. Admins advance paid orders through PROCESSING, SHIPPED and COMPLETED. Receipt upload and manual payment confirmation are removed. Historical paid orders and receipt records remain available.

## Configuration

- Set `AUTH_SECRET` to a persistent random secret of at least 32 characters. It signs auth sessions and anonymous concierge identifiers.
- Set `CRON_SECRET` to a separate random secret. Configure your scheduler to call `GET /api/internal/maintenance` every minute with `Authorization: Bearer <CRON_SECRET>`.
- Keep DOKU, Resend and PostgreSQL credentials configured as described in `.env.example`. The worker requires `ADMIN_EMAIL` and `RESEND_FROM_EMAIL`.
- The scheduler must support a one-minute interval. Daily scheduling is insufficient for payment reconciliation and notifications. Provisioning and enabling the scheduler is a deployment step.
- Set PostgreSQL `connection_limit` and `pool_timeout` in `DATABASE_URL` for the host's connection budget. Total application instances multiplied by pool size must leave capacity for migrations and other database users. Use a direct connection for migrations if the runtime uses a transaction pooler.
- `PRISMA_QUERY_LOG=true` enables query logging only outside production. Never enable provider payload logging.
- `E2E_TEST_MODE` and `DOKU_TEST_ORIGIN` are local test settings. The provider override only works outside production and only accepts the fixed local mock origin. Do not configure these in deployed environments.

## Deploy

1. Back up PostgreSQL and verify restore access. Review both new migrations against a staging copy.
2. Run `npm ci`, `npx prisma generate`, and `npm run db:deploy` using the deployment database connection. Avoid `prisma db push` in production.
3. Deploy the verified application build, then retire instances of the previous application. The additive columns and tables remain compatible for reading; the previous release does not enforce the new payment rules.
4. Enable the scheduler and make one authenticated maintenance request. An unauthenticated request must return 401. Confirm that repeated requests and overlapping invocations do not duplicate jobs.
5. Smoke-test sign-in, cart, DOKU sandbox checkout, signed webhook and admin fulfillment on staging. Real provider credentials are not required for automated tests, which use local fakes.

The schema-alignment migration covers fields previously present in Prisma but absent from the committed migration history. Its additive operations tolerate databases that already have those objects. The reliability migration backfills available order contact/address snapshots, separates known DOKU checkout URLs from receipt URLs, and removes old raw PII/token payloads from diagnostic logs. Missing historical contact fields are left empty rather than invented.

For rollback, stop the scheduler and roll back the application build only after evaluating the old payment behavior. Keep the new schema and migration records. Do not drop tables/columns or restore an old database over newer orders. Roll forward for transaction-related defects whenever possible.

## Payment recovery

Checkout preparation persists an attempt and reserves selected cart lines before contacting DOKU. Repeating an attempt never dispatches another provider request. Reloading checkout resumes the authenticated user's existing order.

A timeout or malformed response becomes UNKNOWN. The worker checks DOKU using the invoice number after at least 60 seconds. It never infers payment failure from a network error, 404, or local age alone. A failed individual payment channel leaves Checkout pending. Only verified provider success/expiry changes payment state, and a paid status never regresses.

An unresolved attempt becomes NEEDS_REVIEW after 24 hours. Inspect it in Admin → Payment Logs, check the invoice in DOKU, and schedule another status check. This action never marks an order paid. Do not create a replacement checkout for reserved items until the original provider outcome is resolved. A confirmed late success after cancellation restores the paid state and writes a review reason in status history.

Maintenance also checks historical pending payments. New orders contain immutable customer/address snapshots; operational screens and notification jobs no longer depend on checkout logs for contact details.

## Notifications and monitoring

Notification jobs are inserted with the order transaction and have a unique per-order key. Workers claim jobs atomically with a 60-second lease and use the same Resend idempotency key on every retry. They retry at most eight times within 23 hours, staying inside Resend's 24-hour idempotency window. Failed jobs appear in Payment Logs. Expired retry windows require checking provider delivery records before a manual resend outside this application.

Watch structured events `checkout_failed`, `reconciliation_failed`, and `job_failed`, the maintenance response counts/duration, pending job age, and NEEDS_REVIEW attempts. Alert operationally when the scheduler stops running for more than five minutes or these backlogs increase. Scheduler invocation and alert configuration are external deployment responsibilities.

Checkout diagnostic logs and completed jobs are cleaned after 30 days. Payment event deduplication records retain their request IDs and sanitized status metadata so old retries cannot reapply an event. Order snapshots and business status history are retained.

## Verify locally

Use a disposable PostgreSQL database whose name ends in `_test`. Set `TEST_DATABASE_URL` explicitly; tests do not discover production credentials.

```text
npm run lint
npm run typecheck
npm test
npm run test:migrations
npm run test:integration
npm run build
npm run test:e2e
```

Apply migrations to the integration database first with `DATABASE_URL` pointing to it and `npm run db:deploy`. Migration verification creates and deletes its own disposable databases; its database user needs CREATEDB permission. Browser tests use installed Chrome on Windows and Playwright Chromium in CI (`npx playwright install --with-deps chromium`). Do not run Next dev and a production build against the same `.next` directory simultaneously.
