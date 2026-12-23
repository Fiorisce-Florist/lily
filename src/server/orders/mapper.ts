import "server-only";
import type { Prisma } from "@prisma/client";
import { readAddressSnapshot } from "@/lib/order-snapshot";
import type { OrderData } from "./types";
export const orderInclude = {
  items: {
    include: {
      product: {
        select: { images: { where: { isPrimary: true }, take: 1, select: { imageUrl: true } } },
      },
    },
  },
  address: true,
  payment: true,
} satisfies Prisma.OrderInclude;
export function mapOrder(
  order: Prisma.OrderGetPayload<{ include: typeof orderInclude }>
): OrderData {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    subtotal: Number(order.subtotal),
    shippingCost: Number(order.shippingCost),
    totalAmount: Number(order.totalAmount),
    status: order.status,
    deliveryMethod: order.deliveryMethod,
    deliveryDate: order.deliveryDate?.toISOString() ?? null,
    deliveryTime: order.deliveryTime,
    messageCard: order.messageCard,
    includePaperBag: order.includePaperBag,
    createdAt: order.createdAt.toISOString(),
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
      image: item.product.images[0]?.imageUrl,
      variantName: item.variantName,
    })),
    address:
      readAddressSnapshot(order.addressSnapshot) ??
      (order.address
        ? {
            recipientName: order.address.recipientName,
            phone: order.address.phone,
            address: order.address.address,
            city: order.address.city,
            postalCode: order.address.postalCode,
          }
        : null),
    payment: order.payment
      ? {
          status: order.payment.status,
          paymentMethod: order.payment.paymentMethod,
          transactionId: order.payment.transactionId,
          receiptUrl: order.payment.receiptUrl,
          checkoutUrl: order.payment.checkoutUrl,
        }
      : null,
  };
}
