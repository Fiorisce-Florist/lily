import assert from "node:assert/strict";
import test from "node:test";
import { signMediaUpload } from "../server/media/upload";
import { MAX_MEDIA_BYTES } from "./media-upload";

test("media signing validates purpose, type and byte count before accessing R2", async () => {
  for (const input of [
    { purpose: "receipts", contentType: "image/png", size: 1 },
    { purpose: "products", contentType: "image/svg+xml", size: 1 },
    { purpose: "news", contentType: "image/png", size: MAX_MEDIA_BYTES + 1 },
  ])
    await assert.rejects(signMediaUpload("admin-test", input));
});

test("media presign limits access to an individual private staging upload", async () => {
  const env = {
    R2_ACCOUNT_ID: "test-account",
    R2_ACCESS_KEY_ID: "test-key",
    R2_SECRET_ACCESS_KEY: "test-secret",
    R2_MEDIA_BUCKET: "test-media",
    R2_PRIVATE_BUCKET: "test-private",
    R2_PUBLIC_BASE_URL: "https://media.example.com",
  };
  const original = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  try {
    const result = await signMediaUpload("admin-test", {
      purpose: "products",
      contentType: "image/png",
      size: 100,
    });
    const url = new URL(result.uploadUrl);
    assert.equal(url.hostname, "test-account.r2.cloudflarestorage.com");
    assert.equal(url.pathname, `/test-private/pending/admin-test/products/${result.uploadId}.png`);
    assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
    const headers = url.searchParams.get("X-Amz-SignedHeaders")?.split(";") ?? [];
    assert.ok(headers.includes("content-type"));
    assert.ok(headers.includes("content-length"));
    assert.ok(headers.includes("if-none-match"));
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
