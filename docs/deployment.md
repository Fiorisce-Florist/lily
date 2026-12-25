# CI and production deployment

GitHub Actions separates verification into six named jobs. Lint, Typecheck and Unit Tests run in parallel. All three must pass before Database Tests (fresh/upgrade migrations and integration tests), followed by Build (production build and isolated Sharp trace verification), followed by E2E (Playwright using next dev and mock DOKU). Heavy jobs stop at the first failed stage to save runner time. Typecheck generates Next.js route types without needing a build.

Each check installs dependencies independently with npm caching. Database Tests, Build and E2E each use an isolated PostgreSQL 17 service; no .next artifacts are shared. Failed E2E runs retain browser traces and reports for seven days. Production credentials are only available to the deployment job.

Require pull requests and the `verify` check on main, with branches up to date before merge. The lightweight `verify` job always evaluates all six results and fails if any is failed, canceled or skipped; it is green only when all checks succeeded. CI uses disposable databases and needs no production credentials.

After `verify` succeeds on main, the `deploy` job requests a production build through the Vercel API, pinned to the verified commit SHA. Vercel installs, migrates, builds and deploys using the existing project's settings and Production environment. GitHub never downloads application environment variables or uploads prebuilt output. Automatic Git deployments are disabled in vercel.json so a merge cannot start a build before CI finishes.

## Setup before enabling production deployment

1. Confirm the Vercel project serving the production domain is connected to `Fiorisce-Florist/lily`. Use its actual project and team IDs; do not create a replacement project. Select main as Production Branch and Node.js 22.
2. Use `npm run build:vercel` as Build Command, matching vercel.json. Enable automatic system environment variables so `VERCEL_ENV` is available.
3. Configure Vercel Production using `.env.example`. `DATABASE_URL` is used for both runtime and Prisma migrations; no `PRODUCTION_DATABASE_URL` is required. Verify the connection supports migrations against a disposable staging copy before enabling production. Keep E2E_TEST_MODE and DOKU_TEST_ORIGIN absent.
4. In GitHub's `production` environment, keep secret `VERCEL_TOKEN` and variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`. The token must access that project/team. No database, R2 or other application credentials are needed in GitHub. Remove obsolete deployment-only `PRODUCTION_DATABASE_URL` and `VERCEL_AUTOMATION_BYPASS_SECRET` entries if unused elsewhere.
5. Keep repository variable `PRODUCTION_DEPLOY_ENABLED` unset or `false` while configuring. Confirm migration history, take a backup, and test pending migrations against a disposable staging copy. Set it to `true` only when ready, then run Verify on the latest main commit or merge the next PR.

The Production build validates process.env without printing values, runs `npm run db:deploy` with `DATABASE_URL`, then `npm run build`. Validation or migration failure stops the build. Preview, Development and local builds do not migrate.

## Release verification

PRs only run verification. On main, `deploy` depends on `verify`; failed CI creates no deployment. Before submitting to Vercel, the job checks that the SHA still matches main and that the project is linked to this repository. Stale commits are skipped. Production jobs are serialized with cancellation disabled, so a newer workflow does not interrupt an active migration. A commit arriving after submission is handled by a later verified deployment.

The job waits up to 30 minutes for Vercel to report READY and production promotion/domain assignment, then checks the deployed SHA. API errors, deployment failures, mismatched SHAs and timeouts fail the job. A timeout does not cancel the remote deployment: inspect Vercel before retrying. Deployment Checks can remain as an additional promotion gate; they are not what enforces build ordering.

Confirm build start follows successful verification for the same SHA. Manually smoke-test `/`, `/shop`, `/news`, admin login and private receipt access; verify uploads as described in `r2-migration.md`. Asset URL cutover remains a separate operation.

For cron-job.org, create a disabled GET job targeting the production `/api/internal/maintenance` URL, scheduled every minute in Asia/Jakarta. Set the custom `Authorization` header to `Bearer <CRON_SECRET>` matching Vercel Production. Configure a 60-second timeout and failure notifications. Store its API key locally as `CRON_JOB_API_KEY` for provisioning only. Enable the job after deployment, verify successful executions, and use the deployment protection bypass header if the production endpoint is protected. Keep request/response saving disabled. A request with no or incorrect bearer token must return 401.

## Failures and rollback

Failed CI prevents deployment submission. Failed validation, migrations or builds leave the previous production deployment serving. Diagnose failed Prisma migrations before retrying; never reset the production database. Retry through Verify on current main so verification remains a prerequisite.

Migrations can remain applied even if build or promotion fails. Keep schema changes compatible with the application still serving. Roll back the application using Vercel's previous deployment after checking schema compatibility; schema rollback is separate. Set `PRODUCTION_DEPLOY_ENABLED=false` to stop subsequent workflow deployments; this does not cancel builds already submitted to Vercel. Manual Vercel deployments bypass the CI gate and are reserved for deliberate recovery.
