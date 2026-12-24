# Cloudinary to R2 migration

## Provisioning

Create `fiorisce-media` (public catalog media) and `fiorisce-private` (private receipts and staging). Use separate buckets for development. Connect an HTTPS custom domain to the public production bucket; use r2.dev only for development. Never enable a public URL for the private bucket. Create a bucket-scoped R2 object read/write token covering both buckets. Populate the R2 variables in `.env` and the deployment environment using `.env.example`; never commit tokens. Configure a lifecycle rule deleting only the `pending/` prefix in the private bucket after one day. Allow PUT from the actual admin site and local development origins in private bucket CORS, with `Content-Type` and `If-None-Match` request headers. No browser access is necessary for receipts.

## Bridge deployment

Deploy with R2 configured and both R2 and Cloudinary image hosts allowed. The product, variant and news forms now upload to R2; verify them before changing production URLs. Confirm the admin-only receipt endpoint denies guests and customers. Existing Cloudinary images continue to render. Keep the previous Cloudinary signing endpoint during the bridge release; it is not used by the updated forms.

## Data migration

Use a database backup and an explicit `.env` pointing at the intended database and R2 account. Run the following commands from the repository root.

```text
npm run media:migrate -- dry-run
npm run media:migrate -- copy
npm run media:migrate -- verify
npm run media:migrate -- apply
npm run media:migrate -- dry-run
```

The dry run reads counts only. Copy preserves original bytes and deduplicates catalog URLs, verifies SHA-256 against R2, and archives receipts privately. Keep `.r2-migration/manifest.json` secure, outside version control, backed up for rollback; it contains original receipt links. The apply operation checks original values before changing a row. Rerun copy and apply for any concurrently updated Cloudinary references. Never proceed with unresolved errors. Verify the public URLs through the custom domain, the catalog and product detail, cart and news pages, and all admin receipt downloads. Allow the five-minute product cache to refresh and redeploy to invalidate stale deployment caches as needed.

## Final cutover and rollback

After verifying zero remaining Cloudinary references and observing 14 days of successful operation, remove `res.cloudinary.com` from the Next.js allowlist, the legacy signing route and Cloudinary packages and environment variables. Retain a secure backup of all source assets and the manifest until the owner explicitly approves deleting the Cloudinary originals. The bridge deployment supports both old and new URLs. To restore original database URLs, use `npm run media:migrate -- rollback`; only rows still pointing at their migrated destination are changed. Roll back to the bridge deployment if the final cleanup has already been deployed.

Each manifest is bound to the database host/name/schema, R2 account, buckets and public domain. Use a separate manifest per environment. Legacy array-only manifests must be regenerated with copy before apply. Run one migration process per manifest. A .lock file blocks overlapping runs and is removed on completion or error. After a forced termination, confirm the process has stopped before removing its stale .lock file. Manifest write failures stop the copy operation immediately.

Reviewed missing receipts can be recorded in `<manifest-path>.exceptions.json` (override with `R2_MIGRATION_EXCEPTIONS`). This file uses the manifest's `version`, `target`, and `entries` envelope. Each entry must contain `table: "payment"`, the payment UUID as `id`, the exact original Cloudinary URL as `oldUrl`, and `reason: "source_not_found"`. Keep it alongside the private manifest, outside version control. Copy, verify, apply and the remaining-reference check exempt only the exact reviewed reference. Dry-run reports `retainedExceptions` separately. A changed URL or any other missing asset still blocks apply. Rollback restores matching migrated entries and never edits the excluded receipt.
