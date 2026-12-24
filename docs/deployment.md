# CI and production deployment

Pull requests to main require the `verify` check. It uses PostgreSQL 17 in GitHub Actions for lint, types, unit tests, fresh/upgrade migration checks, integration tests, build and browser tests. The production job runs only on main after verification, when the repository variable `PRODUCTION_DEPLOY_ENABLED` equals `true`. Initially leave this variable absent or set it to `false`. `vercel.json` disables automatic Git deployments so the existing production deployment keeps serving while configuration is prepared.

## GitHub setup

Require pull requests and the `verify` status check for main, with branches up to date before merge. Use merge commits to preserve the integration history. Create a GitHub environment named `production` restricted to main. Add these secrets to that environment:

- `VERCEL_TOKEN`, scoped to the existing Vercel team/project.
- `PRODUCTION_DATABASE_URL`, the direct PostgreSQL connection used for Prisma migrations. It must reference the same database/schema as the Vercel Production runtime connection; use the direct Neon endpoint for migrations.
- `VERCEL_AUTOMATION_BYPASS_SECRET` when deployment protection is enabled, so smoke tests can access the staged URL.

Add environment variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` from the local `.vercel/project.json`. Set `PRODUCTION_DEPLOY_ENABLED` as a repository variable, because it is evaluated before the deployment environment is loaded.

## First release

Before enabling deployments, confirm automatic Git deployments are disabled for `fiorisce-lily`. Confirm the deployed database migration history matches the committed history, take a backup, and verify the new migrations against a staging copy. Resolve baseline differences explicitly before the first release. Configure the Production environment in Vercel using `.env.example`, including R2 and a scheduler calling `/api/internal/maintenance` every minute with the CRON_SECRET bearer token. Verify R2 upload and private receipt access as described in `r2-migration.md`. Keep E2E_TEST_MODE and DOKU_TEST_ORIGIN absent from Production.

Once ready, set the repository variable `PRODUCTION_DEPLOY_ENABLED=true` and run the Verify workflow manually on main. Future merges trigger deployment automatically. The job checks that its SHA is still main, downloads the Vercel Production settings, checks required configuration, applies Prisma migrations, builds using production settings, creates a staged production deployment, and smoke-tests home/shop/news before promotion. Only one production deployment job runs at a time. Configure Node.js 22 in Vercel to match CI.

For cron-job.org, create a disabled GET job targeting the production `/api/internal/maintenance` URL, scheduled every minute in Asia/Jakarta. Set the custom `Authorization` header to `Bearer <CRON_SECRET>` matching Vercel Production. Configure a 60-second timeout and failure notifications. Store its API key locally as `CRON_JOB_API_KEY` for provisioning only. Enable the job after deployment, verify successful executions, and use the deployment protection bypass header if the production endpoint is protected. Keep request/response saving disabled. A request with no or incorrect bearer token must return 401.

## Failures and rollback

CI failures block deployment. Staged smoke failures leave production domains on the previous build. A newer main commit prevents an older job from promoting. If configuration is missing, fill the Vercel variables or GitHub secrets and rerun the workflow on main. Failed Prisma migrations require diagnosis and explicit recovery before retrying; do not reset the production database.

Migrations run before the production build and can therefore remain applied if build/deploy fails. Keep schema changes compatible with the prior application. Roll back the application using Vercel's previous deployment after checking schema compatibility. Disable `PRODUCTION_DEPLOY_ENABLED` to pause subsequent deployments. Cloudinary-to-R2 asset migration is a separate operation and is never run by this workflow.
