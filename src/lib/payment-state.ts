import type { OrderStatus, PaymentStatus } from "@prisma/client";

export function providerPaymentStatus(value: string): PaymentStatus | null {
  if (value === "SUCCESS") return "PAID";
  if (value === "EXPIRED" || value === "ORDER_EXPIRED") return "EXPIRED";
  // A failed channel does not mean the Checkout session has failed.
  if (["FAILED", "PENDING", "REDIRECT", "TIMEOUT"].includes(value)) return "PENDING";
  return null;
}
export function nextPaymentState(current: PaymentStatus, incoming: PaymentStatus): PaymentStatus {
  if (current === "PAID" || incoming === "PAID") return "PAID";
  if (current === "EXPIRED" || current === "FAILED") return current;
  return incoming;
}
export function nextOrderState(current: OrderStatus, payment: PaymentStatus): OrderStatus {
  if (["PROCESSING", "SHIPPED", "COMPLETED"].includes(current)) return current;
  if (payment === "PAID" || current === "PAID") return "PAID";
  if (payment === "EXPIRED" || payment === "FAILED") return "CANCELLED";
  return current;
}
export function canFulfill(current: OrderStatus, next: string) {
  return (
    (current === "PAID" && next === "PROCESSING") ||
    (current === "PROCESSING" && next === "SHIPPED") ||
    (current === "SHIPPED" && next === "COMPLETED")
  );
}
