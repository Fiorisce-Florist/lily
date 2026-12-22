import "server-only";
import { Prisma } from "@prisma/client";
import { AppError } from "@/lib/contracts";
import {
  canFulfill,
  nextOrderState,
  nextPaymentState,
  providerPaymentStatus,
} from "@/lib/payment-state";
import { lockOrder, transaction } from "@/server/db";

export async function enqueueNotification(tx: Prisma.TransactionClient, orderId: string) {
  await tx.backgroundJob.upsert({
    where: { key: `order-notification:${orderId}` },
    create: { key: `order-notification:${orderId}`, kind: "ORDER_NOTIFICATION", orderId },
    update: {},
  });
}
export async function applyPayment(input: {
  orderNumber: string;
  requestId: string;
  status: string;
  amount: number;
  method: string;
  paidAt?: Date;
  source: "DOKU_WEBHOOK" | "DOKU_RECONCILIATION";
}) {
  return transaction(async (tx) => {
    const found = await tx.order.findUnique({
      where: { orderNumber: input.orderNumber },
      select: { id: true },
    });
    if (!found) throw new AppError("NOT_FOUND", "Order not found.", 404);
    await lockOrder(tx, found.id);
    const order = await tx.order.findUniqueOrThrow({
      where: { id: found.id },
      include: { payment: true },
    });
    if (!order.payment) throw new AppError("NOT_FOUND", "Payment not found.", 404);
    if (!order.totalAmount.equals(input.amount))
      throw new AppError("AMOUNT_MISMATCH", "Payment amount mismatch.");
    const duplicate = await tx.paymentLog.findUnique({
      where: { providerRequestId: input.requestId },
      select: { paymentId: true },
    });
    if (duplicate) {
      if (duplicate.paymentId !== order.payment.id)
        throw new AppError("EVENT_CONFLICT", "Provider event belongs to another payment.");
      return;
    }
    const incoming = providerPaymentStatus(input.status);
    await tx.paymentLog.create({
      data: {
        paymentId: order.payment.id,
        providerRequestId: input.requestId,
        payload: { source: input.source, status: input.status, recognized: incoming !== null },
      },
    });
    if (!incoming) return;
    const payment = nextPaymentState(order.payment.status, incoming);
    const status = nextOrderState(order.status, payment);
    await tx.payment.update({
      where: { id: order.payment.id },
      data: {
        status: payment,
        paymentMethod:
          incoming === "PAID" || order.payment.status !== "PAID" ? input.method : undefined,
        paidAt:
          payment === "PAID" ? (order.payment.paidAt ?? input.paidAt ?? new Date()) : undefined,
      },
    });
    if (status !== order.status) {
      await tx.order.update({ where: { id: order.id }, data: { status } });
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          oldStatus: order.status,
          newStatus: status,
          source: input.source,
          reason:
            order.status === "CANCELLED" && payment === "PAID"
              ? "Late payment confirmed; review required."
              : input.status,
        },
      });
    }
    if (payment === "PAID") {
      if (order.checkoutAttemptId)
        await tx.cartItem.deleteMany({ where: { reservedAttemptId: order.checkoutAttemptId } });
      await enqueueNotification(tx, order.id);
    } else if (payment === "EXPIRED" || payment === "FAILED") {
      if (order.checkoutAttemptId)
        await tx.cartItem.updateMany({
          where: { reservedAttemptId: order.checkoutAttemptId },
          data: { reservedAttemptId: null },
        });
    }
  });
}
export async function fulfillOrder(
  orderId: string,
  status: "PROCESSING" | "SHIPPED" | "COMPLETED",
  adminId: string
) {
  return transaction(async (tx) => {
    await lockOrder(tx, orderId);
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { payment: true } });
    if (!order || order.payment?.status !== "PAID" || !canFulfill(order.status, status))
      return { error: "Invalid order transition. Payment must be confirmed by DOKU first." };
    await tx.order.update({ where: { id: orderId }, data: { status } });
    await tx.orderStatusHistory.create({
      data: {
        orderId,
        oldStatus: order.status,
        newStatus: status,
        changedBy: adminId,
        source: "ADMIN",
        reason: "Fulfillment updated.",
      },
    });
    return { error: null };
  });
}
