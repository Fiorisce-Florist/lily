import test from "node:test";
import assert from "node:assert/strict";
import {
  nextOrderState,
  nextPaymentState,
  canFulfill,
  providerPaymentStatus,
} from "./payment-state";
import { pickupTimeError } from "./pickup-time";
import { cartLineSchema } from "./contracts";
test("paid never regresses and late success wins", () => {
  for (const next of ["PENDING", "FAILED", "EXPIRED"] as const)
    assert.equal(nextPaymentState("PAID", next), "PAID");
  assert.equal(nextPaymentState("EXPIRED", "PAID"), "PAID");
  assert.equal(nextOrderState("CANCELLED", "PAID"), "PAID");
  assert.equal(nextOrderState("SHIPPED", "EXPIRED"), "SHIPPED");
  assert.equal(providerPaymentStatus("NEW_PROVIDER_STATUS"), null);
  assert.equal(canFulfill("PENDING", "PROCESSING"), false);
  assert.equal(canFulfill("PAID", "COMPLETED"), false);
  assert.equal(canFulfill("PAID", "PROCESSING"), true);
});
test("pickup rules use Jakarta instants regardless of the runtime timezone", () => {
  const now = new Date("2026-11-13T01:00:00Z"); // 08:00 WIB
  assert.equal(pickupTimeError("2026-11-13", "11:00", now), null);
  assert.equal(pickupTimeError("2026-11-13", "10:59", now), "minimum");
  assert.equal(pickupTimeError("2026-11-13", "20:01", now), "hours");
  assert.equal(pickupTimeError("2026-11-12", "20:00", new Date("2026-11-12T18:00:00Z")), "past");
});
test("cart input rejects fractional, malformed, and oversized quantities", () => {
  for (const quantity of [0, -1, 1.5, 11, "2", null, NaN])
    assert.equal(
      cartLineSchema.safeParse({ productId: "f7cf05ce-6d5f-46ee-bd7d-21c0135c0e50", quantity })
        .success,
      false
    );
});
