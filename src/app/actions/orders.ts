"use server";
import { requireUser } from "@/server/auth";
import { checkout } from "@/server/orders/checkout";
import {
  getOpenPickupDates as dates,
  getUserOrders as list,
  getOrderByNumber as detail,
} from "@/server/orders/queries";
import { AppError, errorMessage } from "@/lib/contracts";
import { uuid } from "@/lib/contracts";
import { prisma } from "@/lib/prisma";
import type { CheckoutInput } from "@/lib/checkout-validation";
export type { OrderData, OrderItemData } from "@/server/orders/types";
export type { CreateOrderResult } from "@/server/orders/checkout";
export type CreateOrderFormData = CheckoutInput;
export async function createOrder(input: CheckoutInput) {
  try {
    const session = await requireUser();
    return await checkout(session.user.id, input);
  } catch (e) {
    return {
      orderNumber: null,
      paymentUrl: null,
      error: errorMessage(e),
      errorCode: e instanceof AppError ? e.code : "CHECKOUT_UNAVAILABLE",
    };
  }
}
export async function getOpenPickupDates() {
  return dates();
}
export async function getUserOrders(page = 1, filter = "all") {
  return list(page, filter);
}
export async function getOrderByNumber(number: string) {
  return detail(number);
}
export async function resumeCheckout(attemptId: string) {
  const session = await requireUser();
  uuid.parse(attemptId);
  const attempt = await prisma.checkoutAttempt.findFirst({
    where: { id: attemptId, userId: session.user.id },
    select: { order: { select: { orderNumber: true } } },
  });
  return attempt?.order.orderNumber ?? null;
}
