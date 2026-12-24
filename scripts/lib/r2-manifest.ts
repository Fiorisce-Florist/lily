import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

const receiptExceptionSchema = z
  .object({
    table: z.literal("payment"),
    id: z.uuid(),
    oldUrl: z.url().refine((value) => {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        url.hostname === "res.cloudinary.com" &&
        !url.username &&
        !url.password
      );
    }),
    reason: z.literal("source_not_found"),
  })
  .strict();
export type ReceiptException = z.infer<typeof receiptExceptionSchema>;

export async function readReceiptExceptions(path: string, target: Target) {
  return z.array(receiptExceptionSchema).parse(await readManifest(path, target));
}

export function isReceiptException(
  reference: { table: string; id: string; oldUrl: string },
  exceptions: ReceiptException[]
) {
  return exceptions.some(
    (entry) =>
      entry.table === reference.table &&
      entry.id === reference.id &&
      entry.oldUrl === reference.oldUrl
  );
}

export function migrationTarget(env: NodeJS.ProcessEnv) {
  const database = new URL(env.DATABASE_URL!);
  return {
    database: `${database.hostname}:${database.port || "5432"}${database.pathname}?schema=${database.searchParams.get("schema") || "public"}`,
    account: env.R2_ACCOUNT_ID,
    mediaBucket: env.R2_MEDIA_BUCKET,
    privateBucket: env.R2_PRIVATE_BUCKET,
    publicOrigin: new URL(env.R2_PUBLIC_BASE_URL!).origin,
  };
}

type Target = ReturnType<typeof migrationTarget>;

export async function readManifest<T>(path: string, target: Target): Promise<T[]> {
  const manifest = JSON.parse(await readFile(path, "utf8"));
  if (
    manifest.version !== 1 ||
    JSON.stringify(manifest.target) !== JSON.stringify(target) ||
    !Array.isArray(manifest.entries)
  ) {
    throw new Error("Manifest belongs to a different environment or has an unsupported format.");
  }
  return manifest.entries;
}

export async function writeManifest<T>(path: string, target: Target, entries: T[]) {
  await writeFile(`${path}.tmp`, JSON.stringify({ version: 1, target, entries }, null, 2), {
    mode: 0o600,
  });
  await rename(`${path}.tmp`, path);
}

export async function withManifestLock<T>(path: string, work: () => Promise<T>) {
  await mkdir(dirname(path), { recursive: true });
  const lockPath = `${path}.lock`;
  const lock = await open(lockPath, "wx", 0o600).catch((error) => {
    if (error.code === "EEXIST")
      throw new Error(
        "Migration manifest is locked. Check for another migration process before removing the lock file."
      );
    throw error;
  });
  try {
    return await work();
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
