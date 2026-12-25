import assert from "node:assert/strict";
import { test } from "node:test";
import { buildVercel } from "./build-vercel.mjs";
import { checkProductionEnv } from "./check-production-env.mjs";

function productionEnv() {
  const env = Object.fromEntries(
    [
      "AUTH_SECRET",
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
    ].map((key) => [key, "test-value"])
  );
  return {
    ...env,
    VERCEL_ENV: "production",
    DATABASE_URL: "postgresql://runtime/db",
    PRODUCTION_DATABASE_URL: "postgresql://direct/db",
    NEXT_PUBLIC_APP_URL: "https://example.com",
    BETTER_AUTH_URL: "https://example.com",
    R2_PUBLIC_BASE_URL: "https://assets.example.com",
    R2_MEDIA_BUCKET: "media",
    R2_PRIVATE_BUCKET: "private",
  };
}

test("production migrates using the direct connection, then builds using the runtime connection", () => {
  const env = productionEnv();
  const calls = [];
  buildVercel(env, (script, childEnv) => calls.push([script, childEnv.DATABASE_URL]));
  assert.deepEqual(calls, [
    ["db:deploy", env.PRODUCTION_DATABASE_URL],
    ["build", env.DATABASE_URL],
  ]);
  assert.equal(env.DATABASE_URL, "postgresql://runtime/db");
});

test("preview and local builds never migrate or require production configuration", () => {
  for (const VERCEL_ENV of [undefined, "preview", "development"]) {
    const calls = [];
    buildVercel({ VERCEL_ENV }, (script) => calls.push(script));
    assert.deepEqual(calls, ["build"]);
  }
});

test("invalid configuration stops before migrations without exposing values", () => {
  for (const [key, value] of [
    ["AUTH_SECRET", "[SENSITIVE]"],
    ["PRODUCTION_DATABASE_URL", ""],
    ["NEXT_PUBLIC_APP_URL", "private-invalid-value"],
    ["R2_PUBLIC_BASE_URL", "http://example.com"],
  ]) {
    const env = { ...productionEnv(), [key]: value };
    assert.throws(
      () => buildVercel(env, () => assert.fail("must not run")),
      (error) => {
        assert.ok(error.message.includes(key));
        if (value) assert.ok(!error.message.includes(value));
        return true;
      }
    );
  }
});

test("failed migrations stop before building", () => {
  const calls = [];
  assert.throws(
    () =>
      buildVercel(productionEnv(), (script) => {
        calls.push(script);
        throw new Error("migration failed");
      }),
    /migration failed/
  );
  assert.deepEqual(calls, ["db:deploy"]);
});

test("production rejects shared buckets and local test overrides", () => {
  const env = productionEnv();
  assert.throws(
    () => checkProductionEnv({ ...env, R2_PRIVATE_BUCKET: env.R2_MEDIA_BUCKET }),
    /separate/
  );
  assert.throws(() => checkProductionEnv({ ...env, E2E_TEST_MODE: "true" }), /test settings/);
});
