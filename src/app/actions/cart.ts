"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/server/auth";
import { errorMessage, uuid } from "@/lib/contracts";
import { readCart, addCartLine, changeCartLine, emptyCart, mergeCart } from "@/server/cart/service";
export interface CartItemData {
  reserved?: boolean;
  id: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  price: number;
  product: {
    id: string;
    name: string;
    slug: string;
    price: number;
    isAvailable: boolean;
    images: { imageUrl: string; isPrimary: boolean }[];
    variants: {
      id: string;
      variantName: string;
      additionalPrice: number;
      isAvailable: boolean;
      stemsQuantity?: number | null;
    }[];
    category: { name: string; slug: string };
  };
  size: string;
  stems: number | null;
}

export interface CartData {
  id: string;
  items: CartItemData[];
}

async function mutate(work: (userId: string) => Promise<void>) {
  try {
    const session = await requireUser();
    await work(session.user.id);
    revalidatePath("/cart");
    return { error: null };
  } catch (error) {
    return { error: errorMessage(error) };
  }
}
export async function getCart(): Promise<CartData | null> {
  const session = await requireUser();
  return readCart(session.user.id);
}
export async function addToCart(productId: string, quantity = 1, variantId?: string) {
  return mutate((id) => addCartLine(id, { productId, quantity, variantId }));
}
export async function updateCartItem(itemId: string, quantity: number) {
  return mutate((id) => changeCartLine(id, itemId, quantity));
}
export async function removeCartItem(itemId: string) {
  return mutate((id) => changeCartLine(id, itemId));
}
export async function clearCart() {
  return mutate((id) => emptyCart(id));
}
export async function syncLocalCart(
  localItems: { productId: string; quantity: number; variantId?: string | null }[],
  mergeId: string
) {
  return mutate((id) => mergeCart(id, { items: localItems, mergeId }));
}
export async function getProductForCart(productId: string) {
  uuid.parse(productId);
  const product = await prisma.product.findUnique({
    where: { id: productId, status: "ACTIVE", isAvailable: true },
    include: {
      images: {
        where: { isPrimary: true },
        take: 1,
      },
      variants: true,
      category: {
        select: { name: true, slug: true },
      },
    },
  });

  if (!product) {
    return { error: "Product not found or unavailable." };
  }

  return {
    product: {
      id: product.id,
      name: product.name,
      slug: product.slug,
      price: Number(product.price),
      isAvailable: product.isAvailable,
      images: product.images.map((img) => ({
        imageUrl: img.imageUrl,
        isPrimary: img.isPrimary,
      })),
      variants: product.variants.map((v) => ({
        id: v.id,
        variantName: v.variantName,
        additionalPrice: Number(v.additionalPrice),
        isAvailable: v.isAvailable,
        stemsQuantity: v.stemsQuantity,
      })),
      category: product.category,
    },
    error: null,
  };
}
