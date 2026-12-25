import { pathToFileURL } from "node:url";

export function checkProductionEnv(env) {
  const required = [
    "DATABASE_URL",
    "PRODUCTION_DATABASE_URL",
    "AUTH_SECRET",
    "NEXT_PUBLIC_APP_URL",
    "BETTER_AUTH_URL",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "DOKU_CLIENT_ID",
    "DOKU_SECRET_KEY",
    "RESEND_API_KEY",
    "RESEND_FROM_EMAIL",
    "ADMIN_EMAIL",
    "CRON_SECRET",
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_MEDIA_BUCKET",
    "R2_PRIVATE_BUCKET",
    "R2_PUBLIC_BASE_URL",
  ];
  const missing = required.filter((key) => !env[key]?.trim() || env[key].trim() === "[SENSITIVE]");
  if (missing.length) throw new Error(`Missing production variables: ${missing.join(", ")}`);
  for (const key of ["NEXT_PUBLIC_APP_URL", "BETTER_AUTH_URL", "R2_PUBLIC_BASE_URL"]) {
    let url;
    try {
      url = new URL(env[key]);
    } catch {
      throw new Error(`Invalid production ${key}`);
    }
    if (url.protocol !== "https:" || url.hostname === "localhost")
      throw new Error(`Invalid production ${key}`);
  }
  if (env.R2_MEDIA_BUCKET === env.R2_PRIVATE_BUCKET)
    throw new Error("R2 buckets must be separate.");
  if (env.E2E_TEST_MODE || env.DOKU_TEST_ORIGIN)
    throw new Error("Remove local test settings from production.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkProductionEnv(process.env);
  console.log("Production configuration is present.");
}
