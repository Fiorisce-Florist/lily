import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { requireAdmin } from "@/server/auth";
import { addCartLine, readCart, mergeCart, changeCartLine } from "@/server/cart/service";
import { checkout } from "@/server/orders/checkout";
import { applyPayment, fulfillOrder } from "@/server/orders/transitions";
import { claimJob, processNotification } from "@/server/jobs/worker";
import { consumeRateLimit } from "@/server/rate-limit";
import { listOrdersForUser } from "@/server/orders/queries";
import { getJakartaDateKey, addDaysToDateKey, dateKeyToDate } from "@/lib/pickup-availability";
import type { PaymentProvider } from "@/lib/payments/types";
import { PaymentConfigurationError } from "@/lib/payments/types";

const userId = randomUUID(),
  otherId = randomUUID(),
  productId = randomUUID(),
  categoryId = randomUUID();
const date = addDaysToDateKey(getJakartaDateKey(), 2);
const input = () => ({
  checkoutAttemptId: randomUUID(),
  firstName: "Test",
  lastName: "Customer",
  email: "checkout@example.com",
  phone: "081234567890",
  deliveryMethod: "PICKUP",
  deliveryDate: date,
  deliveryTime: "12:00",
  includePaperBag: false,
});
const provider: PaymentProvider = {
  method: "DOKU",
  getStatus: async () => null,
  createCheckout: async () => ({
    provider: "DOKU",
    transactionId: randomUUID(),
    checkoutUrl: "https://sandbox.doku.com/mock",
    raw: {},
  }),
};
before(async () => {
  if (!process.env.DATABASE_URL?.includes("_test"))
    throw new Error("Disposable test database required");
  await prisma.user.createMany({
    data: [
      { id: userId, name: "Test" },
      { id: otherId, name: "Other" },
    ],
  });
  await prisma.category.create({
    data: { id: categoryId, name: "Test", slug: `test-${categoryId}` },
  });
  await prisma.product.create({
    data: {
      id: productId,
      categoryId,
      name: "Test bouquet",
      slug: `test-${productId}`,
      price: 100000,
    },
  });
  await prisma.pickupAvailability.upsert({
    where: { date: dateKeyToDate(date) },
    create: { date: dateKeyToDate(date), isOpen: true },
    update: { isOpen: true },
  });
});
after(async () => {
  await prisma.$disconnect();
});
test("auth refuses client role escalation and checks current DB role", async () => {
  const email = `${randomUUID()}@example.com`;
  const response = await auth.handler(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({
        name: "Role test",
        email,
        password: "test-password-strong",
        role: "ADMIN",
      }),
    })
  );
  assert.equal(response.status, 200);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  assert.equal(user.role, "CUSTOMER");
  const token = await prisma.session.findFirstOrThrow({ where: { userId: user.id } });
  // Better Auth's API provides a correctly signed session cookie.
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  assert.ok(token.token);
  const requestHeaders = new Headers({ cookie });
  await assert.rejects(() => requireAdmin(requestHeaders));
  const update = await auth.handler(
    new Request("http://localhost:3000/api/auth/update-user", {
      method: "POST",
      headers: { cookie, "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ role: "ADMIN" }),
    })
  );
  assert.ok(update.status >= 400);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).role, "CUSTOMER");
  await prisma.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
  await requireAdmin(requestHeaders);
  await prisma.user.update({ where: { id: user.id }, data: { role: "CUSTOMER" } });
  await assert.rejects(() => requireAdmin(requestHeaders));
});
test("parallel cart adds are serialized; merge retries and ownership are safe", async () => {
  await Promise.all(
    Array.from({ length: 6 }, () => addCartLine(userId, { productId, quantity: 1 }))
  );
  let cart = await readCart(userId);
  assert.equal(cart?.items.length, 1);
  assert.equal(cart.items[0].quantity, 6);
  const merge = { mergeId: randomUUID(), items: [{ productId, quantity: 1 }] };
  await Promise.all([mergeCart(userId, merge), mergeCart(userId, merge)]);
  cart = await readCart(userId);
  assert.equal(cart?.items[0].quantity, 7);
  await assert.rejects(() => changeCartLine(otherId, cart!.items[0].id, 2));
});
test("same checkout attempt creates one order and never dispatches twice", async () => {
  const payload = input();
  let calls = 0;
  const p = {
    ...provider,
    createCheckout: async () => {
      calls++;
      return provider.createCheckout({
        orderNumber: "unused",
        amount: 1,
        customer: {
          id: userId,
          firstName: "Test",
          lastName: "Customer",
          email: "test@example.com",
          phone: "08123456789",
        },
        lineItems: [],
        successUrl: "",
        notificationUrl: "",
      });
    },
  };
  const results = await Promise.all([checkout(userId, payload, p), checkout(userId, payload, p)]);
  assert.equal(calls, 1);
  assert.equal(new Set(results.map((r) => r.orderNumber)).size, 1);
  assert.equal(
    await prisma.order.count({ where: { checkoutAttemptId: payload.checkoutAttemptId } }),
    1
  );
  const changed = await checkout(userId, { ...payload, firstName: "Different" }, p);
  assert.equal(changed.errorCode, "INVALID_REQUEST");
});
test("unknown provider result reserves lines and blocks a second attempt", async () => {
  await addCartLine(otherId, { productId, quantity: 1 });
  const payload = input();
  const failed = await checkout(otherId, payload, {
    ...provider,
    createCheckout: async () => {
      throw new Error("response lost after creation");
    },
  });
  assert.equal(failed.errorCode, "CHECKOUT_IN_PROGRESS");
  assert.ok(failed.orderNumber);
  const order = await prisma.order.findUniqueOrThrow({
    where: { orderNumber: failed.orderNumber! },
    include: { payment: true },
  });
  assert.equal(order.status, "PENDING");
  assert.equal(order.payment?.status, "PENDING");
  const second = await checkout(otherId, input(), provider);
  assert.equal(second.errorCode, "CHECKOUT_IN_PROGRESS");
  await assert.rejects(async () =>
    changeCartLine(otherId, (await readCart(otherId))!.items[0].id, 2)
  );
});
test("concurrent SUCCESS and EXPIRED plus duplicate events preserve payment", async () => {
  const order = await prisma.order.findFirstOrThrow({
    where: { userId },
    include: { payment: true },
  });
  const event = {
    orderNumber: order.orderNumber,
    amount: Number(order.totalAmount),
    method: "DOKU.qris",
    source: "DOKU_WEBHOOK" as const,
  };
  const success = { ...event, status: "SUCCESS", requestId: randomUUID() };
  await Promise.all([
    applyPayment(success),
    applyPayment({ ...event, status: "EXPIRED", requestId: randomUUID() }),
    applyPayment(success),
  ]);
  assert.equal(
    (await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id } })).status,
    "PAID"
  );
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status, "PAID");
  assert.equal(
    await prisma.paymentLog.count({ where: { providerRequestId: success.requestId } }),
    1
  );
  assert.ok((await fulfillOrder(order.id, "COMPLETED", userId)).error);
  assert.equal((await fulfillOrder(order.id, "PROCESSING", userId)).error, null);
  await applyPayment({ ...event, status: "EXPIRED", requestId: randomUUID() });
  assert.equal(
    (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "PROCESSING"
  );
  await assert.rejects(() =>
    applyPayment({ ...event, amount: 1, status: "SUCCESS", requestId: randomUUID() })
  );
});
test("leases do not overlap and notification retries retain idempotency key", async () => {
  const claims = await Promise.all([claimJob(), claimJob()]);
  assert.equal(claims.filter(Boolean).length, 1);
  const claimed = claims.find(Boolean)!;
  await prisma.backgroundJob.update({
    where: { id: claimed.id },
    data: { lockedUntil: new Date(0) },
  });
  const reclaimed = await claimJob();
  assert.equal(reclaimed?.id, claimed.id);
  assert.notEqual(reclaimed?.token, claimed.token);
  await prisma.backgroundJob.update({
    where: { id: claimed.id },
    data: { status: "PENDING", runAt: new Date(0), lockedUntil: null },
  });
  let key = "";
  await processNotification(async (_data, id) => {
    key = id;
    throw new Error("provider unavailable");
  });
  await prisma.backgroundJob.update({ where: { id: claimed.id }, data: { runAt: new Date(0) } });
  await processNotification(async (_data, id) => {
    assert.equal(id, key);
  });
  assert.equal(
    (await prisma.backgroundJob.findUniqueOrThrow({ where: { id: claimed.id } })).status,
    "DONE"
  );
});
test("distributed rate limits are atomic across concurrent requests", async () => {
  const actor = randomUUID();
  const results = await Promise.all(Array.from({ length: 15 }, () => consumeRateLimit(actor)));
  assert.equal(results.filter(Boolean).length, 12);
});
test("provider success with local persistence failure remains pending, then recovers on webhook", async () => {
  const id = randomUUID();
  await prisma.user.create({ data: { id, name: "Persistence test" } });
  await addCartLine(id, { productId, quantity: 1 });
  const result = await checkout(id, input(), {
    ...provider,
    createCheckout: async () => ({
      provider: "DOKU",
      transactionId: "persist-failed",
      checkoutUrl: `https://sandbox.doku.com/${"a".repeat(600)}`,
      raw: {},
    }),
  });
  assert.equal(result.errorCode, "CHECKOUT_IN_PROGRESS");
  const order = await prisma.order.findUniqueOrThrow({
    where: { orderNumber: result.orderNumber! },
    include: { payment: true, attempt: true },
  });
  assert.equal(order.attempt?.status, "UNKNOWN");
  assert.equal(order.payment?.status, "PENDING");
  await applyPayment({
    orderNumber: order.orderNumber,
    amount: Number(order.totalAmount),
    requestId: randomUUID(),
    status: "SUCCESS",
    method: "DOKU.qris",
    source: "DOKU_WEBHOOK",
  });
  assert.equal(await prisma.cartItem.count({ where: { cart: { userId: id } } }), 0);
  assert.equal(
    (await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id } })).status,
    "PAID"
  );
});
test("late success restores cancelled orders and unknown events cannot reset them", async () => {
  const id = randomUUID();
  await prisma.user.create({ data: { id, name: "Late payment" } });
  await addCartLine(id, { productId, quantity: 1 });
  const result = await checkout(id, input(), provider);
  const order = await prisma.order.findUniqueOrThrow({
    where: { orderNumber: result.orderNumber! },
  });
  const event = {
    orderNumber: order.orderNumber,
    amount: Number(order.totalAmount),
    method: "DOKU.qris",
    source: "DOKU_RECONCILIATION" as const,
  };
  await applyPayment({ ...event, requestId: randomUUID(), status: "EXPIRED" });
  assert.equal(
    (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "CANCELLED"
  );
  await applyPayment({ ...event, requestId: randomUUID(), status: "SUCCESS" });
  await applyPayment({ ...event, requestId: randomUUID(), status: "UNRECOGNIZED" });
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status, "PAID");
  assert.equal(
    await prisma.orderStatusHistory.count({
      where: { orderId: order.id, reason: { contains: "Late payment" } },
    }),
    1
  );
});
test("configuration failures before dispatch release the reservation", async () => {
  const id = randomUUID();
  await prisma.user.create({ data: { id, name: "Configuration test" } });
  await addCartLine(id, { productId, quantity: 1 });
  const result = await checkout(id, input(), {
    ...provider,
    createCheckout: async () => {
      throw new PaymentConfigurationError("Missing credentials");
    },
  });
  assert.equal(result.errorCode, "PAYMENT_INITIALIZATION_FAILED");
  const order = await prisma.order.findUniqueOrThrow({
    where: { orderNumber: result.orderNumber! },
    include: { attempt: true },
  });
  assert.equal(order.status, "CANCELLED");
  assert.equal(order.attempt?.status, "FAILED");
  assert.equal((await readCart(id))?.items[0].reserved, false);
});
test("history filters apply before pagination and do not include another customer's orders", async () => {
  const id = randomUUID();
  await prisma.user.create({ data: { id, name: "Pagination test" } });
  await prisma.order.createMany({
    data: Array.from({ length: 23 }, (_, n) => ({
      userId: id,
      orderNumber: `FIO-${randomUUID().replaceAll("-", "").toUpperCase()}`,
      subtotal: 1,
      shippingCost: 0,
      totalAmount: 1,
      status: n < 21 ? ("COMPLETED" as const) : ("PENDING" as const),
    })),
  });
  const first = await listOrdersForUser(id, 1, "completed"),
    second = await listOrdersForUser(id, 2, "completed"),
    active = await listOrdersForUser(id, 1, "active");
  assert.equal(first.totalCount, 21);
  assert.equal(first.orders.length, 20);
  assert.equal(second.orders.length, 1);
  assert.equal(active.totalCount, 2);
  assert.equal(new Set([...first.orders, ...second.orders].map((o) => o.id)).size, 21);
});
