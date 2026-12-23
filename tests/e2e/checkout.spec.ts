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
    headers: { Origin: "http://localhost:3000" },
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
  await expect(page.getByRole("combobox")).toBeEnabled();
  await page.getByRole("combobox").click();
  await expect(page.getByRole("option", { name: "PROCESSING", exact: true })).toBeVisible();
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
      await page.request.post("/api/admin/media/upload-url", {
        data: { purpose: "receipts", contentType: "image/png", size: 100 },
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
  expect((await request.post("/api/admin/media/upload-url", { data: {} })).status()).toBe(401);
  expect((await request.post("/api/admin/media/finalize", { data: {} })).status()).toBe(401);
  expect(
    (await request.get("/api/admin/receipts/00000000-0000-4000-8000-000000000001")).status()
  ).toBe(401);
});

test("guest cart preserves its image when media refresh fails", async ({ page }) => {
  await page.goto(`/shop/e2e-${normal}`);
  await page.locator("#add-to-cart-detail").click();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("guest_cart") ?? "[]").length))
    .toBe(1);
  await page.evaluate(() => {
    const items = JSON.parse(localStorage.getItem("guest_cart")!);
    items[0].product.images = [
      { imageUrl: "https://res.cloudinary.com/test/image/upload/bouquet.png", isPrimary: true },
    ];
    localStorage.setItem("guest_cart", JSON.stringify(items));
  });
  await page.route("**/cart", (route) =>
    route.request().headers()["next-action"] ? route.abort() : route.continue()
  );
  await page.goto("/cart");
  await expect(page.locator('img[alt="E2E bouquet"]')).toHaveAttribute(
    "src",
    /res\.cloudinary\.com/
  );
  await expect(page.getByText("E2E bouquet", { exact: true })).toBeVisible();
});

for (const purpose of ["products", "news"] as const) {
  test(`${purpose} form blocks save and variant changes during upload`, async ({ page }) => {
    const userId = await signup(page);
    await db.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
    await page.goto(`/admin/${purpose}/new`);
    if (purpose === "products") await page.getByRole("button", { name: "Add Size" }).click();
    await page.route("**/api/admin/media/upload-url", (route) =>
      route.fulfill({
        json: { uploadUrl: "https://upload.example.test/file", uploadId: randomUUID() },
      })
    );
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("https://upload.example.test/file", async (route) => {
      await pending;
      await route.fulfill({ status: purpose === "products" ? 200 : 500, body: "" });
    });
    await page.route("**/api/admin/media/finalize", (route) =>
      route.fulfill({ json: { url: "https://images.unsplash.com/upload-test.png" } })
    );
    try {
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles({
          name: "image.png",
          mimeType: "image/png",
          buffer: Buffer.from("test image"),
        });
      await expect(page.locator('button[type="submit"]')).toBeDisabled();
      if (purpose === "products") {
        await expect(page.getByRole("button", { name: "Add Size" })).toBeDisabled();
        await expect(page.getByRole("button", { name: "Remove" })).toBeDisabled();
      }
    } finally {
      release();
    }
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
    if (purpose === "products")
      await expect(page.locator("#variant-image-0")).toHaveValue(
        "https://images.unsplash.com/upload-test.png"
      );
    else await expect(page.locator("#imageUrl")).toHaveValue("");
  });
}
