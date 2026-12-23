import assert from "node:assert/strict";
import test from "node:test";
import {
  createDokuDigest,
  createDokuSignature,
  verifyDokuSignature,
  DokuPaymentProvider,
} from "./doku";
import { createHmac } from "node:crypto";

test("verifies a correctly signed DOKU payload and safely rejects malformed signatures", () => {
  const previousClientId = process.env.DOKU_CLIENT_ID;
  const previousSecret = process.env.DOKU_SECRET_KEY;
  process.env.DOKU_CLIENT_ID = "BRN-TEST-1";
  process.env.DOKU_SECRET_KEY = "test-secret";

  const body = JSON.stringify({ order: { invoice_number: "FIO-1", amount: 100000 } });
  const requestId = "request-1";
  const requestTimestamp = "2026-09-15T10:00:00Z";
  const requestTarget = "/api/payments/doku/notification";
  const signature = createDokuSignature({
    clientId: process.env.DOKU_CLIENT_ID,
    requestId,
    requestTimestamp,
    requestTarget,
    digest: createDokuDigest(body),
    secretKey: process.env.DOKU_SECRET_KEY,
  });

  assert.equal(
    verifyDokuSignature({
      body,
      clientId: process.env.DOKU_CLIENT_ID,
      requestId,
      requestTimestamp,
      requestTarget,
      signature,
    }),
    true
  );
  assert.equal(
    verifyDokuSignature({
      body,
      clientId: process.env.DOKU_CLIENT_ID,
      requestId,
      requestTimestamp,
      requestTarget,
      signature: "short",
    }),
    false
  );

  if (previousClientId === undefined) delete process.env.DOKU_CLIENT_ID;
  else process.env.DOKU_CLIENT_ID = previousClientId;
  if (previousSecret === undefined) delete process.env.DOKU_SECRET_KEY;
  else process.env.DOKU_SECRET_KEY = previousSecret;
});

test("status inquiry signs GET without a digest, validates the invoice and preserves an unknown result", async (t) => {
  const client = process.env.DOKU_CLIENT_ID,
    secret = process.env.DOKU_SECRET_KEY;
  process.env.DOKU_CLIENT_ID = "status-test";
  process.env.DOKU_SECRET_KEY = "status-secret";
  try {
    let missing = false;
    t.mock.method(globalThis, "fetch", async (url: unknown, options: RequestInit) => {
      assert.equal(new URL(String(url)).pathname, "/orders/v1/status/FIO-STATUS");
      const headers = new Headers(options.headers);
      const components = `Client-Id:status-test\nRequest-Id:${headers.get("Request-Id")}\nRequest-Timestamp:${headers.get("Request-Timestamp")}\nRequest-Target:/orders/v1/status/FIO-STATUS`;
      assert.equal(
        headers.get("Signature"),
        `HMACSHA256=${createHmac("sha256", "status-secret").update(components).digest("base64")}`
      );
      assert.ok(options.signal);
      if (missing) return new Response("{}", { status: 404 });
      return Response.json({
        order: { invoice_number: "FIO-STATUS", amount: "100000" },
        transaction: { status: "SUCCESS" },
        channel: { id: "QRIS" },
      });
    });
    const provider = new DokuPaymentProvider();
    assert.deepEqual(await provider.getStatus("FIO-STATUS"), {
      status: "SUCCESS",
      amount: 100000,
      method: "DOKU.qris",
      paidAt: undefined,
    });
    missing = true;
    assert.equal(await provider.getStatus("FIO-STATUS"), null);
  } finally {
    if (client === undefined) delete process.env.DOKU_CLIENT_ID;
    else process.env.DOKU_CLIENT_ID = client;
    if (secret === undefined) delete process.env.DOKU_SECRET_KEY;
    else process.env.DOKU_SECRET_KEY = secret;
  }
});
