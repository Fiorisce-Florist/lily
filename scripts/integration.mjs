import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test"))
  throw new Error("TEST_DATABASE_URL must point to a disposable database ending in _test.");
const name = `fiorisce_integration_${randomUUID().replaceAll("-", "").slice(0, 12)}_test`;
const adminUrl = new URL(url);
adminUrl.pathname = "/postgres";
const dbUrl = new URL(url);
dbUrl.pathname = `/${name}`;
const admin = new PrismaClient({ datasourceUrl: adminUrl.toString() });
let status = 1;
try {
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  const env = {
    ...process.env,
    DATABASE_URL: dbUrl.toString(),
    AUTH_SECRET: "integration-only-secret-at-least-32-characters",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  };
  const migrate = spawnSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { stdio: "inherit", env }
  );
  if (migrate.status !== 0) throw new Error("Integration migration failed");
  const result = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "--test",
      "src/server/reliability.integration.test.ts",
    ],
    { stdio: "inherit", env }
  );
  status = result.status ?? 1;
} finally {
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.$disconnect();
}
process.exit(status);
