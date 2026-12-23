import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AppError, cartLineSchema, cartMergeSchema, uuid } from "@/lib/contracts";
import { lockCart, transaction } from "@/server/db";

export const cartInclude = {
  items: {
    orderBy: { id: "asc" },
    take: 100,
    include: {
      product: {
        include: {
          images: { where: { isPrimary: true }, take: 1 },
          variants: true,
          category: { select: { name: true, slug: true } },
        },
      },
      variant: true,
    },
  },
} satisfies Prisma.CartInclude;

type CartRow = Prisma.CartGetPayload<{ include: typeof cartInclude }>;
export function mapCart(cart: CartRow) {
  return {
    id: cart.id,
    items: cart.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      variantId: item.variantId,
      quantity: item.quantity,
      price: Number(item.price),
      reserved: !!item.reservedAttemptId,
      product: {
        id: item.product.id,
        name: item.product.name,
        slug: item.product.slug,
        price: Number(item.product.price),
        isAvailable: item.product.isAvailable,
        images: item.product.images.map(({ imageUrl, isPrimary }) => ({ imageUrl, isPrimary })),
        variants: item.product.variants.map((v) => ({
          id: v.id,
          variantName: v.variantName,
          additionalPrice: Number(v.additionalPrice),
          isAvailable: v.isAvailable,
          stemsQuantity: v.stemsQuantity,
        })),
        category: item.product.category,
      },
      size: item.variant?.variantName ?? "Standard",
      stems: item.variant?.stemsQuantity ?? null,
    })),
  };
}
export async function readCart(userId: string) {
  const cart = await prisma.cart.findUnique({ where: { userId }, include: cartInclude });
  return cart ? mapCart(cart) : null;
}
async function addLine(
  tx: Prisma.TransactionClient,
  cartId: string,
  input: z.output<typeof cartLineSchema>,
  skipUnavailable = false
) {
  const product = await tx.product.findUnique({
    where: { id: input.productId, status: "ACTIVE", isAvailable: true },
    select: { price: true },
  });
  const variant = input.variantId
    ? await tx.productVariant.findFirst({
        where: { id: input.variantId, productId: input.productId, isAvailable: true },
      })
    : null;
  if (!product || (input.variantId && !variant)) {
    if (skipUnavailable) return;
    throw new AppError("UNAVAILABLE", "Product or variant is unavailable.", 404);
  }
  const existing = await tx.cartItem.findFirst({
    where: { cartId, productId: input.productId, variantId: input.variantId },
  });
  if (existing?.reservedAttemptId)
    throw new AppError(
      "CHECKOUT_IN_PROGRESS",
      "This item is being checked out. Check its order status first.",
      409
    );
  const price = product.price.plus(variant?.additionalPrice ?? 0);
  if (existing)
    await tx.cartItem.update({
      where: { id: existing.id },
      data: { quantity: Math.min(10, existing.quantity + input.quantity), price },
    });
  else {
    if ((await tx.cartItem.count({ where: { cartId } })) >= 100)
      throw new AppError("CART_FULL", "Cart can contain up to 100 items.");
    await tx.cartItem.create({ data: { cartId, ...input, price } });
  }
}
export async function addCartLine(userId: string, raw: unknown) {
  const input = cartLineSchema.parse(raw);
  await transaction(async (tx) => {
    const cartId = await lockCart(tx, userId);
    await addLine(tx, cartId, input);
  });
}
export async function changeCartLine(userId: string, rawId: unknown, rawQuantity?: unknown) {
  const id = uuid.parse(rawId);
  const quantity =
    rawQuantity === undefined ? undefined : z.number().int().min(1).max(10).parse(rawQuantity);
  await transaction(async (tx) => {
    const cartId = await lockCart(tx, userId);
    const item = await tx.cartItem.findFirst({ where: { id, cartId } });
    if (!item) throw new AppError("NOT_FOUND", "Cart item not found.", 404);
    if (item.reservedAttemptId)
      throw new AppError(
        "CHECKOUT_IN_PROGRESS",
        "This item is being checked out. Check its order status first.",
        409
      );
    if (quantity === undefined) await tx.cartItem.delete({ where: { id } });
    else await tx.cartItem.update({ where: { id }, data: { quantity } });
  });
}
export async function emptyCart(userId: string) {
  await transaction(async (tx) => {
    const cartId = await lockCart(tx, userId);
    if (await tx.cartItem.count({ where: { cartId, reservedAttemptId: { not: null } } }))
      throw new AppError("CHECKOUT_IN_PROGRESS", "Some items are being checked out.", 409);
    await tx.cartItem.deleteMany({ where: { cartId } });
  });
}
export async function mergeCart(userId: string, raw: unknown) {
  const input = cartMergeSchema.parse(raw);
  await transaction(async (tx) => {
    const cartId = await lockCart(tx, userId);
    const key = `${userId}:${input.mergeId}`;
    if (await tx.cartMerge.findUnique({ where: { id: key } })) return;
    for (const item of input.items) await addLine(tx, cartId, item, true);
    await tx.cartMerge.create({ data: { id: key, userId } });
  });
}
