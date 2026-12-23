import assert from "node:assert/strict";
import test from "node:test";
import { validateCheckoutInput, type CheckoutInput } from "./checkout-validation";

const validInput: CheckoutInput = {
  checkoutAttemptId: "3c829a4b-a4a9-4a82-905c-1e5c2645e021",
  firstName: "Ayu",
  lastName: "Putri",
  email: "ayu@example.com",
  phone: "+62 812 3456 7890",
  deliveryMethod: "PICKUP",
  deliveryDate: "2026-09-20",
  deliveryTime: "12:30",
  includePaperBag: false,
  selectedItemIds: ["09f3465c-e96d-4ee5-a35c-694acb637e6f"],
};

test("accepts a valid pickup checkout", () => {
  assert.equal(validateCheckoutInput(validInput), null);
});

test("rejects untrusted delivery methods at runtime", () => {
  const input = { ...validInput, deliveryMethod: "COURIER" as CheckoutInput["deliveryMethod"] };
  assert.equal(validateCheckoutInput(input), "Invalid delivery method.");
});

test("requires an address for Fiorisce delivery", () => {
  const input = { ...validInput, deliveryMethod: "FIORISCE_DELIVERY" as const };
  assert.equal(validateCheckoutInput(input), "Please enter a valid delivery address.");
});

test("allows Fiorisce delivery with an owned saved-address identifier", () => {
  const input = {
    ...validInput,
    deliveryMethod: "FIORISCE_DELIVERY" as const,
    addressId: "a5d1472f-31e9-4408-8197-32e59fcf66c1",
  };
  assert.equal(validateCheckoutInput(input), null);
});

test("rejects malformed checkout and cart identifiers", () => {
  assert.match(validateCheckoutInput({ ...validInput, checkoutAttemptId: "bad" }) ?? "", /attempt/);
  assert.match(validateCheckoutInput({ ...validInput, selectedItemIds: ["bad"] }) ?? "", /cart/);
});

test("rejects calendar rollover dates and oversized card messages", () => {
  assert.equal(
    validateCheckoutInput({ ...validInput, deliveryDate: "2026-02-30" }),
    "Please select a valid date."
  );
  assert.equal(
    validateCheckoutInput({ ...validInput, messageCard: "flower ".repeat(31) }),
    "Message card text must be 30 words or fewer."
  );
});
