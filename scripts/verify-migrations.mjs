import { PrismaClient } from "@prisma/client";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const base = process.env.TEST_DATABASE_URL;
if (!base || !new URL(base).pathname.endsWith("_test"))
  throw new Error("Disposable TEST_DATABASE_URL ending in _test required.");
const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const adminUrl = new URL(base);
adminUrl.pathname = "/postgres";
const admin = new PrismaClient({ datasourceUrl: adminUrl.toString() });
function cli(args, url) {
  const p = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", ...args], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "inherit",
  });
  if (p.status !== 0) throw new Error(`Prisma ${args[0]} failed`);
}
for (const kind of ["fresh", "upgrade"]) {
  const name = `fiorisce_${kind}_${suffix}_test`,
    url = new URL(base);
  url.pathname = `/${name}`;
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    if (kind === "upgrade") {
      cli(
        ["db", "push", "--schema", "tests/fixtures/previous-schema.prisma", "--skip-generate"],
        url.toString()
      );
      const migrations = (await readdir("prisma/migrations")).filter(
        (n) => /^2026/.test(n) && n < "20261112000000_schema_alignment"
      );
      for (const migration of migrations)
        cli(["migrate", "resolve", "--applied", migration], url.toString());
      // Fixture uses only columns present before this release.
      await db.$executeRawUnsafe(
        `INSERT INTO users (id,name,email,phone,role,created_at,updated_at) VALUES ('migration-user','Migration Customer','migration@example.com','081234567890','CUSTOMER',NOW(),NOW())`
      );
      await db.$executeRawUnsafe(
        `INSERT INTO orders (id,user_id,order_number,subtotal,shipping_cost,total_amount,status,delivery_method,include_paper_bag,created_at,updated_at) VALUES ('migration-order','migration-user','FIO-MIGRATION',100000,0,100000,'PAID','PICKUP',false,NOW(),NOW())`
      );
      await db.$executeRawUnsafe(
        `INSERT INTO payments (id,order_id,payment_method,amount,status,receipt_url,created_at,updated_at) VALUES ('migration-payment','migration-order','DOKU.qris',100000,'PAID','https://sandbox.doku.com/checkout/example',NOW(),NOW())`
      );
      await db.$executeRawUnsafe(
        `INSERT INTO orders (id,user_id,order_number,subtotal,shipping_cost,total_amount,status,delivery_method,include_paper_bag,created_at,updated_at) VALUES ('migration-pending','migration-user','FIO-PENDING',100000,0,100000,'PENDING','PICKUP',false,NOW(),NOW())`
      );
      await db.$executeRawUnsafe(
        `INSERT INTO payments (id,order_id,payment_method,amount,status,created_at,updated_at) VALUES ('migration-pending-payment','migration-pending','DOKU.qris',100000,'PENDING',NOW(),NOW())`
      );
      await db.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS cart_items_cart_product_standard_key ON cart_items(cart_id,product_id) WHERE variant_id IS NULL`
      );
    }
    cli(["migrate", "deploy"], url.toString());
    if (kind === "upgrade") {
      const order = await db.order.findUniqueOrThrow({
        where: { id: "migration-order" },
        include: { payment: true },
      });
      if (
        order.status !== "PAID" ||
        order.payment?.checkoutUrl !== "https://sandbox.doku.com/checkout/example" ||
        order.payment.receiptUrl !== null
      )
        throw new Error("Historical payment backfill failed.");
      const attempt = await db.checkoutAttempt.findUniqueOrThrow({
        where: { orderId: "migration-pending" },
      });
      if (attempt.status !== "UNKNOWN") throw new Error("Legacy pending reconciliation missing.");
    }
    const sql = await readFile(
      "prisma/migrations/20261113000000_reliability/migration.sql",
      "utf8"
    );
    if (sql.charCodeAt(0) === 0xfeff) throw new Error("Migration must be UTF-8 without BOM.");
    console.log(`${kind} migration verified`);
  } finally {
    await db.$disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
  }
}
await admin.$disconnect();
