import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { r2Config } from "../src/server/media/r2";
import {
  migrationTarget,
  readManifest,
  writeManifest,
  withManifestLock,
  readReceiptExceptions,
  isReceiptException,
} from "./lib/r2-manifest";

type Table = "productImage" | "productVariant" | "news" | "payment";
type Entry = {
  table: Table;
  id: string;
  oldUrl: string;
  newUrl: string;
  key: string;
  sha256: string;
};
type Reference = Pick<Entry, "table" | "id" | "oldUrl">;
const db = new PrismaClient();
const manifestPath = process.env.R2_MIGRATION_MANIFEST ?? ".r2-migration/manifest.json";
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
function isCloudinary(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

async function inventory(): Promise<Reference[]> {
  const [images, variants, news, payments] = await Promise.all([
    db.productImage.findMany({ select: { id: true, imageUrl: true } }),
    db.productVariant.findMany({ select: { id: true, imageUrl: true } }),
    db.news.findMany({ select: { id: true, imageUrl: true } }),
    db.payment.findMany({ select: { id: true, receiptUrl: true } }),
  ]);
  const rows: { table: Table; id: string; url: string | null }[] = [
    ...images.map((row) => ({ table: "productImage" as const, id: row.id, url: row.imageUrl })),
    ...variants.map((row) => ({ table: "productVariant" as const, id: row.id, url: row.imageUrl })),
    ...news.map((row) => ({ table: "news" as const, id: row.id, url: row.imageUrl })),
    ...payments.map((row) => ({ table: "payment" as const, id: row.id, url: row.receiptUrl })),
  ];
  return rows.flatMap((row) =>
    row.url && isCloudinary(row.url) ? [{ table: row.table, id: row.id, oldUrl: row.url }] : []
  );
}

function loadManifest() {
  return readManifest<Entry>(manifestPath, migrationTarget(process.env));
}

function saveManifest(entries: Entry[]) {
  return writeManifest(manifestPath, migrationTarget(process.env), entries);
}

async function verify(entry: Entry, publicDelivery = false) {
  const { client, mediaBucket, privateBucket, baseUrl } = r2Config();
  const expectedUrl =
    entry.table === "payment" ? `/api/admin/receipts/${entry.id}` : `${baseUrl}/${entry.key}`;
  if (expectedUrl !== entry.newUrl)
    throw new Error("Manifest does not match the configured media domain.");
  const object = await client.send(
    new GetObjectCommand({
      Bucket: entry.table === "payment" ? privateBucket : mediaBucket,
      Key: entry.key,
    })
  );
  if (!object.Body || hash(Buffer.from(await object.Body.transformToByteArray())) !== entry.sha256)
    throw new Error("R2 checksum verification failed.");
  if (publicDelivery && entry.table !== "payment") {
    const response = await fetch(entry.newUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      cache: "no-store",
    });
    if (!response.ok || hash(Buffer.from(await response.arrayBuffer())) !== entry.sha256)
      throw new Error("Public media delivery verification failed.");
  }
}

async function copy(references: Reference[]) {
  const config = r2Config();
  const entries = await loadManifest().catch((error) => {
    if (error.code === "ENOENT") return [] as Entry[];
    throw error;
  });
  for (const reference of references) {
    try {
      if (
        entries.some(
          (e) =>
            e.table === reference.table && e.id === reference.id && e.oldUrl === reference.oldUrl
        )
      )
        continue;
      const reused =
        reference.table !== "payment" &&
        entries.find((e) => e.table !== "payment" && e.oldUrl === reference.oldUrl);
      if (reused) {
        entries.push({
          ...reference,
          key: reused.key,
          newUrl: reused.newUrl,
          sha256: reused.sha256,
        });
      } else {
        const response = await fetch(reference.oldUrl, {
          redirect: "error",
          signal: AbortSignal.timeout(60000),
        });
        if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (!bytes.length) throw new Error("Empty source file");
        const receipt = reference.table === "payment";
        let contentType =
          response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
        let key = `receipts/${reference.id}`;
        if (!receipt) {
          const format = (await sharp(bytes).metadata()).format;
          const extensions: Record<string, string> = {
            jpeg: "jpg",
            png: "png",
            webp: "webp",
            gif: "gif",
            avif: "avif",
          };
          if (!format || !extensions[format]) throw new Error("Unsupported source image format");
          contentType = `image/${format}`;
          key = `migrated/${hash(reference.oldUrl)}.${extensions[format]}`;
        }
        const entry = {
          ...reference,
          key,
          newUrl: receipt ? `/api/admin/receipts/${reference.id}` : `${config.baseUrl}/${key}`,
          sha256: hash(bytes),
        };
        await config.client
          .send(
            new PutObjectCommand({
              Bucket: receipt ? config.privateBucket : config.mediaBucket,
              Key: key,
              Body: bytes,
              ContentType: contentType,
              ...(receipt ? {} : { CacheControl: "public, max-age=31536000, immutable" }),
              IfNoneMatch: "*",
            })
          )
          .catch((error) => {
            if (error.$metadata?.httpStatusCode !== 412) throw error;
          });
        await verify(entry);
        entries.push(entry);
      }
    } catch (error) {
      console.error(
        `Copy failed for ${reference.table}/${reference.id}: ${error instanceof Error ? error.name : "Error"}`
      );
      process.exitCode = 1;
      continue;
    }
    await saveManifest(entries);
  }
  console.log(`Manifest contains ${entries.length} references.`);
}

async function update(entry: Entry, rollback: boolean) {
  const from = rollback ? entry.newUrl : entry.oldUrl;
  const to = rollback ? entry.oldUrl : entry.newUrl;
  if (entry.table === "productImage")
    return db.productImage.updateMany({
      where: { id: entry.id, imageUrl: from },
      data: { imageUrl: to },
    });
  if (entry.table === "productVariant")
    return db.productVariant.updateMany({
      where: { id: entry.id, imageUrl: from },
      data: { imageUrl: to },
    });
  if (entry.table === "news")
    return db.news.updateMany({ where: { id: entry.id, imageUrl: from }, data: { imageUrl: to } });
  return db.payment.updateMany({
    where: { id: entry.id, receiptUrl: from },
    data: { receiptUrl: to },
  });
}

async function main(operation: string) {
  const exceptionsPath = process.env.R2_MIGRATION_EXCEPTIONS ?? `${manifestPath}.exceptions.json`;
  const exceptions = existsSync(exceptionsPath)
    ? await readReceiptExceptions(exceptionsPath, migrationTarget(process.env))
    : [];
  const allReferences = await inventory();
  const references = allReferences.filter(
    (reference) => !isReceiptException(reference, exceptions)
  );
  const publicReferences = references.filter((r) => r.table !== "payment");
  console.log({
    publicReferences: publicReferences.length,
    uniquePublicImages: new Set(publicReferences.map((r) => r.oldUrl)).size,
    receipts: references.length - publicReferences.length,
    retainedExceptions: allReferences.length - references.length,
  });
  if (operation === "dry-run") return;
  if (operation === "copy") return copy(references);
  const manifestEntries = await loadManifest();
  const entries =
    operation === "rollback"
      ? manifestEntries
      : manifestEntries.filter((entry) => !isReceiptException(entry, exceptions));
  if (operation !== "rollback") {
    const missing = references.filter(
      (r) => !entries.some((e) => e.table === r.table && e.id === r.id && e.oldUrl === r.oldUrl)
    );
    if (missing.length) throw new Error(`${missing.length} references have not been copied.`);
    const verified = new Set<string>();
    for (const entry of entries) {
      if (verified.has(entry.key)) continue;
      await verify(entry, true);
      verified.add(entry.key);
    }
    if (operation === "verify") return;
  }
  let updated = 0;
  for (const entry of entries) updated += (await update(entry, operation === "rollback")).count;
  console.log(
    `${operation}: ${updated} rows changed, ${entries.length - updated} skipped (already updated or changed independently).`
  );
  if (
    operation === "apply" &&
    (await inventory()).some((reference) => !isReceiptException(reference, exceptions))
  )
    throw new Error("Cloudinary references remain; rerun copy and apply before cutover.");
}

const operation = process.argv[2] ?? "dry-run";
const run = async () => {
  if (!["dry-run", "copy", "verify", "apply", "rollback"].includes(operation))
    throw new Error("Use dry-run, copy, verify, apply or rollback.");
  if (operation === "dry-run") return main(operation);
  r2Config();
  return withManifestLock(manifestPath, () => main(operation));
};
run()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Migration failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
