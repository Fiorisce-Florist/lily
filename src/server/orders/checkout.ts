import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AppError, errorMessage } from "@/lib/contracts";
import { checkoutSchema, validateCheckoutInput } from "@/lib/checkout-validation";
import { pickupTimeError } from "@/lib/pickup-time";
import { dateKeyToDate, isDateKeyInPickupWindow } from "@/lib/pickup-availability";
import { calculatePaperBags } from "@/lib/paper-bag";
import { getPaymentProvider } from "@/lib/payments";
import type { PaymentProvider } from "@/lib/payments/types";
import { PaymentConfigurationError } from "@/lib/payments/types";
import { lockCart, lockOrder, transaction } from "@/server/db";
import { enqueueNotification } from "./transitions";
import { logOperational } from "@/server/logger";

export interface CreateOrderResult {
  orderNumber: string | null;
  paymentUrl: string | null;
  error: string | null;
  errorCode?: string;
}
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export async function checkout(
  userId: string,
  raw: unknown,
  provider: PaymentProvider = getPaymentProvider()
): Promise<CreateOrderResult> {
  let orderNumber: string | null = null;
  let attemptId: string | undefined;
  let dispatched = false;
  try {
    const input = checkoutSchema.parse(raw);
    const validation = validateCheckoutInput(input);
    if (validation) throw new AppError("INVALID_REQUEST", validation);
    attemptId = input.checkoutAttemptId;
    const canonical = {
      ...input,
      selectedItemIds: input.selectedItemIds ? [...input.selectedItemIds].sort() : undefined,
    };
    const fingerprint = createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
    const prepared = await transaction(async (tx) => {
      const cartId = await lockCart(tx, userId);
      const previous = await tx.checkoutAttempt.findUnique({
        where: { id: input.checkoutAttemptId },
        include: { order: { include: { payment: true } } },
      });
      if (previous) {
        if (previous.userId !== userId || previous.fingerprint !== fingerprint)
          throw new AppError(
            "INVALID_REQUEST",
            "Checkout input differs from the existing attempt."
          );
        const payment = previous.order.payment;
        if (previous.status === "FAILED")
          return {
            existing: {
              orderNumber: previous.order.orderNumber,
              paymentUrl: null,
              error: "Payment could not be initialized. Please try again later.",
              errorCode: "PAYMENT_INITIALIZATION_FAILED",
            } satisfies CreateOrderResult,
          };
        const terminal = payment?.status === "PAID" || previous.order.status !== "PENDING";
        return {
          existing: {
            orderNumber: previous.order.orderNumber,
            paymentUrl: terminal ? null : (payment?.checkoutUrl ?? null),
            error:
              terminal || payment?.checkoutUrl
                ? null
                : "Payment status is being checked. Please view your order before trying again.",
            errorCode: terminal || payment?.checkoutUrl ? undefined : "CHECKOUT_IN_PROGRESS",
          } satisfies CreateOrderResult,
        };
      }
      const oldOrder = await tx.order.findUnique({
        where: { checkoutAttemptId: input.checkoutAttemptId },
      });
      if (oldOrder)
        throw new AppError(
          "INVALID_REQUEST",
          "This checkout attempt belongs to an existing order. Open your order history."
        );
      if (
        pickupTimeError(input.deliveryDate, input.deliveryTime) ||
        !isDateKeyInPickupWindow(input.deliveryDate)
      )
        throw new AppError(
          "PICKUP_UNAVAILABLE",
          "Choose an available time between 10:00–20:00 WIB, at least three hours from now."
        );
      const open = await tx.pickupAvailability.findUnique({
        where: { date: dateKeyToDate(input.deliveryDate) },
      });
      if (!open?.isOpen)
        throw new AppError("PICKUP_UNAVAILABLE", "Selected pickup/delivery date is unavailable.");
      const cart = await tx.cart.findUniqueOrThrow({
        where: { id: cartId },
        include: { items: { take: 100, include: { product: true, variant: true } } },
      });
      const selected = input.selectedItemIds;
      const items = selected ? cart.items.filter((i) => selected.includes(i.id)) : cart.items;
      if (!items.length) throw new AppError("EMPTY_CART", "No cart items selected.");
      if (selected && items.length !== new Set(selected).size)
        throw new AppError(
          "CART_CHANGED",
          "Your selected cart items have changed. Please review your cart."
        );
      for (const item of items) {
        if (item.reservedAttemptId)
          throw new AppError(
            "CHECKOUT_IN_PROGRESS",
            "An order is already being prepared for these items. Check your order history.",
            409
          );
        if (
          !item.product.isAvailable ||
          item.product.status !== "ACTIVE" ||
          (item.variant && !item.variant.isAvailable)
        )
          throw new AppError("CART_CHANGED", "Some cart items are no longer available.");
        const live = item.product.price.plus(item.variant?.additionalPrice ?? 0);
        if (!live.isInteger() || live.isNegative())
          throw new AppError("INVALID_PRICE", "Product price must be whole IDR.");
        if (!live.equals(item.price)) {
          await tx.cartItem.update({ where: { id: item.id }, data: { price: live } });
          return {
            existing: {
              orderNumber: null,
              paymentUrl: null,
              error: "Cart prices changed. Please review your cart.",
              errorCode: "CART_CHANGED",
            } satisfies CreateOrderResult,
          };
        }
      }
      const saved = input.addressId
        ? await tx.checkoutAddress.findFirst({
            where: { id: input.addressId, userId, isHidden: false },
          })
        : null;
      if (input.addressId && !saved)
        throw new AppError("ADDRESS_INVALID", "Selected address is unavailable.");
      const customer = {
        id: userId,
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        phone: input.phone,
        address:
          saved?.address ??
          (input.apartment ? `${input.address}, ${input.apartment}` : input.address),
        city: saved?.city ?? input.city,
        postalCode: saved?.postalCode ?? input.postalCode,
      };
      const address =
        input.deliveryMethod === "FIORISCE_DELIVERY"
          ? {
              recipientName: saved?.recipientName ?? `${input.firstName} ${input.lastName}`.trim(),
              phone: saved?.phone ?? input.phone,
              address: customer.address!,
              city: customer.city!,
              postalCode: customer.postalCode!,
            }
          : null;
      const bags = calculatePaperBags(
        items.map((i) => ({
          productName: i.product.name,
          variantName: i.variant?.variantName,
          quantity: i.quantity,
        })),
        input.includePaperBag || input.deliveryMethod === "GOSEND"
      ).total;
      const subtotal = items.reduce(
        (sum, i) => sum.plus(i.price.mul(i.quantity)),
        new Prisma.Decimal(bags)
      );
      // DOKU Checkout takes whole IDR. Reject fractional values rather than silently rounding an invoice.
      if (!subtotal.isInteger())
        throw new AppError(
          "INVALID_PRICE",
          "Order amount must be whole IDR. Please contact the store."
        );
      const order = await tx.order.create({
        data: {
          userId,
          orderNumber: `FIO-${randomUUID().replaceAll("-", "").slice(0, 24).toUpperCase()}`,
          checkoutAttemptId: input.checkoutAttemptId,
          addressId: saved?.id,
          customerSnapshot: json(customer),
          addressSnapshot: address ? json(address) : Prisma.JsonNull,
          subtotal,
          shippingCost: 0,
          totalAmount: subtotal,
          deliveryMethod: input.deliveryMethod,
          deliveryDate: dateKeyToDate(input.deliveryDate),
          deliveryTime: input.deliveryTime,
          messageCard: input.messageCard,
          includePaperBag: input.includePaperBag || input.deliveryMethod === "GOSEND",
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              productName: i.product.name,
              variantId: i.variantId,
              variantName: i.variant?.variantName,
              quantity: i.quantity,
              unitPrice: i.price,
            })),
          },
          payment: { create: { paymentMethod: provider.method, amount: subtotal } },
        },
      });
      const attempt = await tx.checkoutAttempt.create({
        data: {
          id: input.checkoutAttemptId,
          userId,
          orderId: order.id,
          fingerprint,
          providerRequestId: randomUUID(),
          nextCheckAt: new Date(Date.now() + 60000),
        },
      });
      await tx.cartItem.updateMany({
        where: { id: { in: items.map((i) => i.id) }, cartId },
        data: { reservedAttemptId: attempt.id },
      });
      return {
        order,
        attempt,
        customer,
        lineItems: [
          ...items.map((i) => ({
            id: i.productId,
            name: i.variant ? `${i.product.name} (${i.variant.variantName})` : i.product.name,
            quantity: i.quantity,
            price: Number(i.price),
          })),
          ...(bags > 0 ? [{ id: "paper-bag", name: "Paper Bag", quantity: 1, price: bags }] : []),
        ],
      };
    });
    if ("existing" in prepared && prepared.existing) return prepared.existing;
    if (!("order" in prepared) || !prepared.order) throw new Error("Checkout preparation failed");
    orderNumber = prepared.order.orderNumber;
    const appUrl = (
      process.env.NEXT_PUBLIC_APP_URL ??
      process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
    ).replace(/\/+$/, "");
    dispatched = true;
    const result = await provider.createCheckout({
      orderNumber,
      amount: Number(prepared.order.totalAmount),
      customer: prepared.customer,
      lineItems: prepared.lineItems,
      requestId: prepared.attempt.providerRequestId,
      successUrl: `${appUrl}/orders/${orderNumber}`,
      notificationUrl: `${appUrl}/api/payments/doku/notification`,
    });
    const pending = await transaction(async (tx) => {
      await lockOrder(tx, prepared.order.id);
      await tx.payment.update({
        where: { orderId: prepared.order.id },
        data: { transactionId: result.transactionId, checkoutUrl: result.checkoutUrl },
      });
      await tx.checkoutAttempt.update({
        where: { id: prepared.attempt.id },
        data: { status: "READY" },
      });
      await tx.cartItem.deleteMany({ where: { reservedAttemptId: prepared.attempt.id } });
      await tx.checkoutLog.create({
        data: {
          orderNumber: prepared.order.orderNumber,
          provider: "DOKU",
          status: "SUCCESS",
          userId,
          amount: prepared.order.totalAmount,
          message: "Checkout session created.",
        },
      });
      await enqueueNotification(tx, prepared.order.id);
      const payment = await tx.payment.findUniqueOrThrow({
        where: { orderId: prepared.order.id },
        select: { status: true },
      });
      return payment.status === "PENDING";
    });
    return { orderNumber, paymentUrl: pending ? result.checkoutUrl : null, error: null };
  } catch (error) {
    logOperational("checkout_failed", {
      orderNumber,
      attemptId,
      code: error instanceof AppError ? error.code : "UNKNOWN",
    });
    if (error instanceof PaymentConfigurationError && attemptId) {
      await transaction(async (tx) => {
        const attempt = await tx.checkoutAttempt.findUniqueOrThrow({ where: { id: attemptId } });
        await lockOrder(tx, attempt.orderId);
        const order = await tx.order.findUniqueOrThrow({
          where: { id: attempt.orderId },
          include: { payment: true },
        });
        if (order.status !== "PENDING" || order.payment?.status !== "PENDING") return;
        await tx.checkoutAttempt.update({ where: { id: attempt.id }, data: { status: "FAILED" } });
        await tx.payment.update({ where: { orderId: order.id }, data: { status: "FAILED" } });
        await tx.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            oldStatus: "PENDING",
            newStatus: "CANCELLED",
            source: "SYSTEM",
            reason: "Payment configuration unavailable before dispatch.",
          },
        });
        await tx.checkoutLog.create({
          data: {
            orderNumber: order.orderNumber,
            provider: "DOKU",
            status: "FAILED",
            userId,
            message: "Payment configuration unavailable before dispatch.",
          },
        });
        await tx.cartItem.updateMany({
          where: { reservedAttemptId: attempt.id },
          data: { reservedAttemptId: null },
        });
      });
      return {
        orderNumber,
        paymentUrl: null,
        error: "Payment service is not configured. Please try again later.",
        errorCode: "PAYMENT_INITIALIZATION_FAILED",
      };
    }
    if (dispatched && attemptId) {
      // A crash before this update is recovered from the persisted INITIALIZING attempt by maintenance.
      await prisma.checkoutAttempt
        .updateMany({
          where: { id: attemptId, status: "INITIALIZING" },
          data: { status: "UNKNOWN" },
        })
        .catch(() => undefined);
      if (orderNumber)
        await prisma.checkoutLog
          .create({
            data: {
              orderNumber,
              provider: "DOKU",
              status: "UNKNOWN",
              userId,
              message: "Provider outcome is being reconciled.",
            },
          })
          .catch(() => undefined);
      return {
        orderNumber,
        paymentUrl: null,
        error: "Payment status is being checked. Open your order before trying again.",
        errorCode: "CHECKOUT_IN_PROGRESS",
      };
    }
    return {
      orderNumber,
      paymentUrl: null,
      error: errorMessage(error),
      errorCode: error instanceof AppError ? error.code : "INVALID_REQUEST",
    };
  }
}
