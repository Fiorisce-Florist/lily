import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  migrationTarget,
  readManifest,
  writeManifest,
  withManifestLock,
  readReceiptExceptions,
  isReceiptException,
} from "../../scripts/lib/r2-manifest";

test("manifest validates database and bucket identity without retaining credentials", async () => {
  const directory = await mkdtemp(join(tmpdir(), "r2-manifest-"));
  const path = join(directory, "manifest.json");
  const target = migrationTarget({
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://user:password@localhost/catalog?schema=public",
    R2_ACCOUNT_ID: "account",
    R2_MEDIA_BUCKET: "media",
    R2_PRIVATE_BUCKET: "private",
    R2_PUBLIC_BASE_URL: "https://media.example.com",
  });
  try {
    await withManifestLock(path, () => writeManifest(path, target, [{ id: "test" }]));
    assert.deepEqual(await readManifest(path, target), [{ id: "test" }]);
    assert.ok(!(await readFile(path, "utf8")).includes("password"));
    await assert.rejects(
      readManifest(path, { ...target, database: "other" }),
      /different environment/
    );
    await assert.rejects(
      readManifest(path, { ...target, privateBucket: "other" }),
      /different environment/
    );
    await assert.rejects(writeManifest(join(directory, "missing", "manifest.json"), target, []));
    assert.deepEqual(await readManifest(path, target), [{ id: "test" }]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("receipt exceptions only accept the reviewed payment and exact source URL", async () => {
  const directory = await mkdtemp(join(tmpdir(), "r2-exception-"));
  const path = join(directory, "exceptions.json");
  const target = migrationTarget({
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://localhost/test",
    R2_PUBLIC_BASE_URL: "https://media.example.com",
  });
  const receipt = {
    table: "payment" as const,
    id: "cc41535c-742c-4817-9db9-f08dd8c0830a",
    oldUrl: "https://res.cloudinary.com/test/image/upload/missing.webp",
    reason: "source_not_found" as const,
  };
  try {
    await writeManifest(path, target, [receipt]);
    const exceptions = await readReceiptExceptions(path, target);
    assert.equal(isReceiptException(receipt, exceptions), true);
    assert.equal(isReceiptException({ ...receipt, id: "other" }, exceptions), false);
    assert.equal(
      isReceiptException({ ...receipt, oldUrl: receipt.oldUrl + "?new" }, exceptions),
      false
    );
    assert.equal(isReceiptException({ ...receipt, table: "productImage" }, exceptions), false);
    await writeManifest(path, target, [{ ...receipt, reason: "ignore" }]);
    await assert.rejects(readReceiptExceptions(path, target));
    await writeManifest(path, target, [{ ...receipt, table: "productImage" }]);
    await assert.rejects(readReceiptExceptions(path, target));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("manifest lock rejects overlapping runs and releases after failure", async () => {
  const directory = await mkdtemp(join(tmpdir(), "r2-lock-"));
  const path = join(directory, "manifest.json");
  try {
    await assert.rejects(
      withManifestLock(path, async () => {
        await assert.rejects(
          withManifestLock(path, async () => undefined),
          /locked/
        );
        throw new Error("Operation failed");
      }),
      /Operation failed/
    );
    await withManifestLock(path, async () => undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
