import assert from "node:assert/strict";
import test from "node:test";
import { getSafeCallbackUrl } from "./safe-callback-url";

test("preserves internal checkout paths and query parameters", () => {
  assert.equal(getSafeCallbackUrl("/checkout?items=one,two"), "/checkout?items=one,two");
});

test("rejects protocol-relative and external redirects", () => {
  assert.equal(getSafeCallbackUrl("//evil.example/path"), "/");
  assert.equal(getSafeCallbackUrl("https://evil.example/path"), "/");
});
