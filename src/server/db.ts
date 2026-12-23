import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function transaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { maxWait: 10000, timeout: 15000 });
    } catch (error) {
      if (
        attempt >= 2 ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2034"
      )
        throw error;
    }
  }
}
export async function lockCart(tx: Prisma.TransactionClient, userId: string) {
  await tx.$executeRaw`
    INSERT INTO carts (id, user_id, created_at, updated_at)
    VALUES (${randomUUID()}, ${userId}, NOW(), NOW())
    ON CONFLICT (user_id) DO NOTHING`;
  const cart = await tx.cart.findUniqueOrThrow({
    where: { userId },
    select: { id: true },
  });
  await tx.$queryRaw`SELECT id FROM carts WHERE id = ${cart.id} FOR UPDATE`;
  return cart.id;
}
export async function lockOrder(tx: Prisma.TransactionClient, orderId: string) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
}
