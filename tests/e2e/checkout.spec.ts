import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { createHmac, createHash } from "node:crypto";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const db = new PrismaClient();
const category = randomUUID(),
  normal = randomUUID(),
  uncertain = randomUUID();
const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
test.beforeAll(async () => {
  await db.category.create({ data: { id: category, name: "E2E", slug: `e2e-${category}` } });
  await db.product.createMany({
    data: [
      {
        id: normal,
        categoryId: category,
        name: "E2E bouquet",
        slug: `e2e-${normal}`,
        price: 100000,
      },
      {
        id: uncertain,
        categoryId: category,
        name: "Uncertain bouquet",
        slug: `e2e-${uncertain}`,
        price: 100000,
      },
    ],
  });
  await db.pickupAvailability.upsert({
    where: { date: new Date(`${date}T00:00:00Z`) },
    create: { date: new Date(`${date}T00:00:00Z`), isOpen: true },
    update: { isOpen: true },
  });
});
test.afterAll(async () => {
  await db.$disconnect();
});
test.beforeEach(async ({ page }) => {
  await page.route("**/api/analytics/mixpanel/**", (route) =>
    route.fulfill({ body: "1", contentType: "text/plain" })
  );
});
async function signup(page: Page) {
  const email = `${randomUUID()}@example.com`;
  const response = await page.request.post("/api/auth/sign-up/email", {
    data: { name: "E2E Customer", email, password: "e2e-password-1234", role: "ADMIN" },
  });
  expect(response.ok()).toBeTruthy();
  const { user } = await response.json();
  await db.user.update({ where: { id: user.id }, data: { phone: "081234567890" } });
  return user.id as string;
}
async function fillCheckout(page: Page) {
  await page.goto("/checkout");
  await expect(page.locator("#firstName")).toHaveValue("E2E");
  await page.getByRole("button", { name: "Pick a date" }).click();
  const day = page.locator(`[data-day="${date}"]:not([data-outside]) button`);
  if ((await day.count()) === 0) await page.getByRole("button", { name: /next month/i }).click();
  await day.click();
  await page.getByTestId("checkout-time").click();
  await page.getByRole("option", { name: "12:00", exact: true }).click();
  await page.getByRole("button", { name: "Place Order & Pay", exact: true }).first().click();
  await page.getByRole("checkbox", { name: /I have read and agree/ }).check();
  await page.getByRole("button", { name: "Confirm & Pay" }).click();
}
test("guest cart merges on login; checkout redirects; DOKU confirms; admin fulfills", async ({
  page,
}) => {
  await page.goto(`/shop/e2e-${normal}`);
  await page.locator("#add-to-cart-detail").click();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("guest_cart") ?? "[]").length))
    .toBe(1);
  const userId = await signup(page);
  await page.reload();
  await expect.poll(async () => db.cartItem.count({ where: { cart: { userId } } })).toBe(1);
  await page.route("https://sandbox.doku.com/mock/**", (route) =>
    route.fulfill({ body: "<h1>Mock DOKU checkout</h1>", contentType: "text/html" })
  );
  await fillCheckout(page);
  await expect(page).toHaveURL(/sandbox\.doku\.com\/mock\//);
  const order = await db.order.findFirstOrThrow({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  const body = JSON.stringify({
    order: { invoice_number: order.orderNumber, amount: Number(order.totalAmount) },
    transaction: { status: "SUCCESS" },
    channel: { id: "QRIS" },
  });
  const requestId = randomUUID(),
    timestamp = new Date().toISOString();
  const digest = createHash("sha256").update(body).digest("base64");
  const signature =
    "HMACSHA256=" +
    createHmac("sha256", "e2e-secret")
      .update(
        `Client-Id:e2e-client\nRequest-Id:${requestId}\nRequest-Timestamp:${timestamp}\nRequest-Target:/api/payments/doku/notification\nDigest:${digest}`
      )
      .digest("base64");
  const notify = await page.request.post("http://localhost:3000/api/payments/doku/notification", {
    data: body,
    headers: {
      "Content-Type": "application/json",
      "Client-Id": "e2e-client",
      "Request-Id": requestId,
      "Request-Timestamp": timestamp,
      Signature: signature,
    },
  });
  expect(notify.ok()).toBeTruthy();
  await db.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
  await page.goto(`/admin/orders/${order.id}`);
  await page.getByRole("combobox").click();
  await expect(page.getByRole("option", { name: "PAID", exact: true })).toHaveCount(0);
  await page.getByRole("option", { name: "PROCESSING", exact: true }).click();
  await expect
    .poll(async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status)
    .toBe("PROCESSING");
});
test("unknown result survives refresh and blocks duplicate checkout", async ({ page }) => {
  const userId = await signup(page);
  await page.request.post("/api/cart", { data: { productId: uncertain, quantity: 1 } });
  await fillCheckout(page);
  await expect(page).toHaveURL(/\/orders\/FIO-/);
  const order = await db.order.findFirstOrThrow({ where: { userId }, include: { attempt: true } });
  await page.evaluate(
    (id) => sessionStorage.setItem("fiorisce_checkout_attempt", id),
    order.attempt!.id
  );
  await page.goto("/checkout");
  await expect(page).toHaveURL(new RegExp(`/orders/${order.orderNumber}$`));
  await expect(
    page.getByRole("status").filter({ hasText: "Payment status is being checked" })
  ).toBeVisible();
  await expect(page.getByText("Upload Receipt", { exact: true })).toHaveCount(0);
  expect(await db.order.count({ where: { userId } })).toBe(1);
  expect(
    (
      await page.request.post("/api/cloudinary/sign", {
        data: {
          paramsToSign: { folder: "fiorisce/receipts", timestamp: Math.floor(Date.now() / 1000) },
        },
      })
    ).status()
  ).toBe(403);
});
test("public endpoints reject unsigned payment, maintenance and receipt uploads", async ({
  request,
}) => {
  expect((await request.get("/api/internal/maintenance")).status()).toBe(401);
  expect((await request.post("/api/payments/doku/notification", { data: {} })).status()).toBe(401);
  expect((await request.post("/api/cart", { data: {} })).status()).toBe(401);
});
