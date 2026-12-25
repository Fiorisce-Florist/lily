# CI and production deployment

GitHub Actions runs lint, types, unit tests, fresh/upgrade migration checks, integration tests, build and browser tests against PostgreSQL 17. Require pull requests and the `verify` check on main, with branches up to date before merge. CI uses a disposable database and needs no production credentials.

Vercel builds and deploys the connected `fiorisce-lily` project. Git deployments are enabled only for main. All production configuration stays in Vercel; GitHub no longer downloads production environment variables or deploys prebuilt output.

## Vercel setup before merging

1. Connect `Fiorisce-Florist/lily`, select main as the Production Branch, and use Node.js 22.
2. Set the Build Command to `npm run build:vercel` (also declared in vercel.json). Remove any dashboard override using the old build command. Enable automatic system environment variables so `VERCEL_ENV` is available.
3. Configure Vercel Production using `.env.example`. Add `PRODUCTION_DATABASE_URL`, the direct Neon connection to the same database/schema as the runtime `DATABASE_URL`. Keep credentials as Secret values; public configuration can use Config. Do not put production credentials in GitHub. Keep E2E_TEST_MODE and DOKU_TEST_ORIGIN absent.
4. In Deployment Checks, add GitHub's `verify` check as required. Keep automatic production domain assignment enabled. This holds promotion until verification passes for the deployed commit. Configure this before merging: without the check, a successful build can go live before CI finishes. See https://vercel.com/docs/deployment-checks.
5. Confirm database migration history, take a backup, and verify pending migrations against a disposable staging copy before the first production build. Resolve baseline differences explicitly.

The Production build validates process.env, rejecting missing values and `[SENSITIVE]` placeholders without printing values. It then runs `npm run db:deploy` with the direct connection only in that subprocess, followed by the existing `npm run build` with the original runtime connection. Validation or migration failure stops the build. Preview, Development and local builds do not run migrations. Git preview deployments remain disabled; enabling them later requires a separate preview database and environment configuration.

## First release and cleanup

Merge the PR only after the Vercel setup above is complete. Confirm the deployment uses the expected main SHA and waits for `verify` before assigning production domains. Manually smoke-test `/`, `/shop`, `/news`, admin login and private receipt access; verify uploads as described in `r2-migration.md`. There is no automatic post-deployment smoke test in GitHub.

After the first successful release, remove GitHub deployment-only secrets `VERCEL_TOKEN`, `PRODUCTION_DATABASE_URL`, and `VERCEL_AUTOMATION_BYPASS_SECRET`, environment variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`, and repository variable `PRODUCTION_DEPLOY_ENABLED`. They are unused by CI. Remove only entries dedicated to this project's old deployment workflow. Vercel tokens used elsewhere need not be revoked.

For cron-job.org, create a disabled GET job targeting the production `/api/internal/maintenance` URL, scheduled every minute in Asia/Jakarta. Set the custom `Authorization` header to `Bearer <CRON_SECRET>` matching Vercel Production. Configure a 60-second timeout and failure notifications. Store its API key locally as `CRON_JOB_API_KEY` for provisioning only. Enable the job after deployment, verify successful executions, and use the deployment protection bypass header if the production endpoint is protected. Keep request/response saving disabled. A request with no or incorrect bearer token must return 401.

## Failures and rollback

Failed CI holds promotion when Deployment Checks are configured. Failed validation, migrations or builds leave the previous production deployment serving. Fix configuration in Vercel and redeploy there; rerunning GitHub CI alone does not create a new Vercel deployment. Diagnose failed Prisma migrations before retrying; never reset the production database.

Migrations run during the build, potentially before GitHub verification finishes, and can remain applied even if build or promotion fails. Keep schema changes compatible with the application still serving. Roll back the application using Vercel's previous deployment after checking schema compatibility; schema rollback is separate. Pause Git deployments in Vercel to stop subsequent releases. Cloudinary-to-R2 asset URL migration is separate and never runs automatically during deployment.
