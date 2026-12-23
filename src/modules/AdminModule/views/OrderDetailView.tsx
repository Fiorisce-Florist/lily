"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Package, MapPin, CreditCard } from "lucide-react";
import { adminUpdateOrderStatus } from "@/app/actions/admin";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { formatLongDate, formatPrice } from "@/lib/formatters";

import type { adminGetOrder } from "@/app/actions/admin";
import { canFulfill } from "@/lib/payment-state";
const ORDER_STATUSES = ["PROCESSING", "SHIPPED", "COMPLETED"] as const;
const subscribeToHydration = () => () => {};

function formatJson(value: unknown) {
  if (value === null || value === undefined) return "null";
  return JSON.stringify(value, null, 2);
}

function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-neutral-950 p-3 font-mono text-xs leading-relaxed text-cornsilk-100">
      {formatJson(value)}
    </pre>
  );
}

// Minimal types for the view based on adminGetOrder
export function OrderDetailView({
  order,
}: {
  order: NonNullable<Awaited<ReturnType<typeof adminGetOrder>>["order"]>;
}) {
  const router = useRouter();
  const [isUpdating, setIsUpdating] = React.useState(false);
  const isMounted = React.useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false
  );

  const handleStatusChange = async (value: string) => {
    setIsUpdating(true);
    let result: { error: string | null };
    try {
      result = await adminUpdateOrderStatus(order.id, value);
    } catch {
      result = { error: "Could not update order." };
    } finally {
      setIsUpdating(false);
    }
    if (result.error) {
      toast.error(result.error);
    } else {
      toast.success("Order status updated.");
      router.refresh();
    }
  };

  const shippingAddress = order.address;
  const user = order.user;
  const customerPhone = order.customerPhone;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link
            href="/admin/orders"
            className="text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100">
              Order {order.orderNumber}
            </h1>
            <p className="text-sm font-inter text-neutral-500">
              Placed on {formatLongDate(order.createdAt)}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Main Content (Items & Totals) */}
        <div className="md:col-span-2 space-y-6">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden shadow-sm">
            <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <h2 className="font-fraunces font-medium text-lg flex items-center gap-2">
                <Package className="h-5 w-5 text-neutral-400" />
                Items ({order.items.length})
              </h2>
            </div>
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {order.items.map((item) => (
                <div key={item.id} className="p-6 flex gap-4">
                  <div className="flex-1 space-y-1">
                    <p className="font-medium text-neutral-900 dark:text-white">
                      {item.productName}
                    </p>
                    {item.variantName && (
                      <p className="text-sm text-neutral-500">Size: {item.variantName}</p>
                    )}
                    <p className="text-sm font-inter text-neutral-500">
                      Qty: {item.quantity} × {formatPrice(Number(item.price))}
                    </p>
                  </div>
                  <div className="text-right font-medium">
                    {formatPrice(Number(item.price) * item.quantity)}
                  </div>
                </div>
              ))}
            </div>
            <div className="bg-neutral-50 dark:bg-neutral-950 p-6 space-y-2 text-sm font-inter border-t border-neutral-200 dark:border-neutral-800">
              <div className="flex justify-between">
                <span className="text-neutral-500">Subtotal</span>
                <span>{formatPrice(Number(order.subtotal))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Shipping</span>
                <span>{formatPrice(Number(order.shippingCost))}</span>
              </div>
              <div className="flex justify-between font-medium text-base pt-2">
                <span>Total</span>
                <span>{formatPrice(Number(order.totalAmount))}</span>
              </div>
            </div>
          </div>

          {order.messageCard && (
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 shadow-sm">
              <h2 className="font-fraunces font-medium mb-2">Customer Notes</h2>
              <p className="text-sm font-inter text-neutral-600 dark:text-neutral-300 whitespace-pre-wrap">
                {order.messageCard}
              </p>
            </div>
          )}

          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 shadow-sm">
            <h2 className="font-fraunces font-medium mb-4">Payment Provider Logs</h2>
            {order.checkoutLogs?.length > 0 ? (
              <div className="space-y-4">
                {order.checkoutLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          log.status === "SUCCESS"
                            ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300"
                            : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
                        }`}
                      >
                        {log.status}
                      </span>
                      <span className="text-neutral-500">{log.provider}</span>
                      {log.httpStatus && (
                        <span className="text-neutral-500">HTTP {log.httpStatus}</span>
                      )}
                      <span className="text-neutral-400">
                        {new Date(log.createdAt).toLocaleString("en-GB", {
                          timeZone: "Asia/Jakarta",
                        })}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-300">
                      {log.message ?? "No message"}
                    </p>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-medium text-neutral-700 dark:text-neutral-200">
                        Request body
                      </summary>
                      <JsonBlock value={log.requestBody} />
                    </details>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-medium text-neutral-700 dark:text-neutral-200">
                        DOKU response
                      </summary>
                      <JsonBlock value={log.rawResponse} />
                    </details>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-neutral-500">No checkout logs for this order.</p>
            )}
          </div>

          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 shadow-sm">
            <h2 className="font-fraunces font-medium mb-4">Payment Event Logs</h2>
            {order.payment && order.payment.logs.length > 0 ? (
              <div className="space-y-3">
                {order.payment.logs.map((log) => (
                  <details
                    key={log.id}
                    className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800"
                  >
                    <summary className="cursor-pointer text-sm font-medium text-neutral-700 dark:text-neutral-200">
                      {new Date(log.createdAt).toLocaleString("en-GB", {
                        timeZone: "Asia/Jakarta",
                      })}
                    </summary>
                    <JsonBlock value={log.payload} />
                  </details>
                ))}
              </div>
            ) : (
              <p className="text-sm text-neutral-500">No payment event logs for this order.</p>
            )}
          </div>
        </div>

        {/* Sidebar (Status, Customer, Address) */}
        <div className="space-y-6">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 shadow-sm space-y-4">
            <h2 className="font-fraunces font-medium">Order Status</h2>
            <div className="flex items-center gap-2">
              {isUpdating && <Loader2 className="h-4 w-4 animate-spin text-neutral-400" />}
              <p className="text-sm">{order.status}</p>
              <Select
                value=""
                onValueChange={handleStatusChange}
                disabled={
                  !isMounted ||
                  isUpdating ||
                  !ORDER_STATUSES.some((s) => canFulfill(order.status, s))
                }
              >
                <SelectTrigger className="w-full font-inter">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  {ORDER_STATUSES.filter((s) => canFulfill(order.status, s)).map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 shadow-sm space-y-4">
            <h2 className="font-fraunces font-medium flex items-center gap-2">
              <MapPin className="h-4 w-4 text-neutral-400" />
              Shipping Details
            </h2>
            <div className="text-sm font-inter space-y-1">
              {shippingAddress ? (
                <>
                  <p className="font-medium text-neutral-900 dark:text-white">
                    {shippingAddress.recipientName}
                  </p>
                  <p className="text-neutral-500">{shippingAddress.phone}</p>
                  <p className="text-neutral-500 mt-2">{shippingAddress.address}</p>
                  <p className="text-neutral-500">
                    {shippingAddress.city}, {shippingAddress.postalCode}
                  </p>
                </>
              ) : (
                <p className="text-neutral-500 italic">No shipping address provided.</p>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 shadow-sm space-y-4">
            <h2 className="font-fraunces font-medium flex items-center gap-2">
              <Package className="h-4 w-4 text-neutral-400" />
              Delivery Details
            </h2>
            <div className="text-sm font-inter space-y-3">
              <div>
                <p className="text-neutral-500 mb-1">Method</p>
                <p className="font-medium text-neutral-900 dark:text-white">
                  {order.deliveryMethod === "GOSEND" ? "GoSend (Self-order)" : "Pick Up"}
                </p>
              </div>
              <div>
                <p className="text-neutral-500 mb-1">Pickup / Delivery Date</p>
                <p className="font-medium text-neutral-900 dark:text-white">
                  {order.deliveryDate
                    ? new Date(order.deliveryDate).toLocaleDateString("en-GB", {
                        timeZone: "Asia/Jakarta",
                      })
                    : "N/A"}
                </p>
              </div>
              {order.deliveryTime && (
                <div>
                  <p className="text-neutral-500 mb-1">Time</p>
                  <p className="font-medium text-neutral-900 dark:text-white">
                    {order.deliveryTime}
                  </p>
                </div>
              )}
              {order.includePaperBag && (
                <div>
                  <p className="text-neutral-500 mb-1">Paper Bag</p>
                  <p className="font-medium text-neutral-900 dark:text-white">Included</p>
                </div>
              )}
              {order.messageCard && (
                <div>
                  <p className="text-neutral-500 mb-1">Message Card</p>
                  <p className="font-medium text-neutral-900 dark:text-white italic">
                    &quot;{order.messageCard}&quot;
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 shadow-sm space-y-4">
            <h2 className="font-fraunces font-medium flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-neutral-400" />
              Payment & Customer
            </h2>
            <div className="text-sm font-inter space-y-3">
              <div>
                <p className="text-neutral-500 mb-1">Customer</p>
                <p className="font-medium text-neutral-900 dark:text-white">
                  {user?.name || "Guest User"}
                </p>
                <p className="text-neutral-500">{user?.email}</p>
                <p className="text-neutral-500">
                  <span className="text-neutral-400">Checkout phone:</span>{" "}
                  {customerPhone || "Not captured"}
                </p>
              </div>
              {order.payment && (
                <div>
                  <p className="text-neutral-500 mb-1">Payment Method</p>
                  <p className="font-medium text-neutral-900 dark:text-white">
                    {order.payment.paymentMethod}
                  </p>
                  <p className="text-neutral-500 text-xs">Status: {order.payment.status}</p>
                  {order.payment.receiptUrl && (
                    <div className="mt-2">
                      <a
                        href={order.payment.receiptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blush-500 hover:text-blush-600 text-sm font-medium underline"
                      >
                        Download Transfer Receipt
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
