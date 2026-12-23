import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { cookies, headers } from "next/headers";
import { auth } from "@/lib/auth";

export async function conciergeActor() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session?.user.id) return `user:${session.user.id}`;
  const secret = process.env.AUTH_SECRET ?? process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Guest signing secret missing");
  const jar = await cookies();
  const value = jar.get("concierge_guest")?.value;
  const sign = (id: string) => createHmac("sha256", secret).update(id).digest("hex");
  if (value) {
    const [id, signature] = value.split(".");
    const expected = Buffer.from(sign(id));
    const actual = Buffer.from(signature ?? "");
    if (
      /^[0-9a-f-]{36}$/.test(id) &&
      actual.length === expected.length &&
      timingSafeEqual(actual, expected)
    )
      return `guest:${id}`;
  }
  const id = randomUUID();
  jar.set("concierge_guest", `${id}.${sign(id)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 86400 * 30,
  });
  return `guest:${id}`;
}
export async function consumeRateLimit(actor: string, now = new Date()) {
  const minute = Math.floor(now.getTime() / 60000),
    expires = new Date((minute + 2) * 60000);
  const hash = createHmac(
    "sha256",
    process.env.AUTH_SECRET ?? process.env.BETTER_AUTH_SECRET ?? "local-test"
  )
    .update(actor)
    .digest("hex");
  return prisma.$transaction(async (tx) => {
    // Global first establishes a consistent lock order across processes.
    const global = await tx.rateLimitBucket.upsert({
      where: { key: `concierge:${minute}:global` },
      create: { key: `concierge:${minute}:global`, count: 1, expiresAt: expires },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    if (global.count > 120) return false;
    const local = await tx.rateLimitBucket.upsert({
      where: { key: `concierge:${minute}:${hash}` },
      create: { key: `concierge:${minute}:${hash}`, count: 1, expiresAt: expires },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    return global.count <= 120 && local.count <= 12;
  });
}
