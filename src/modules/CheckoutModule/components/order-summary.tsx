"use client";
import * as React from "react";

import Image from "next/image";
import { Package } from "lucide-react";

import { useLanguage } from "@/config/use-language";
import { formatPrice } from "@/lib/formatters";
import { calculatePaperBags } from "@/lib/paper-bag";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";

export function OrderSummaryPanel({
  isLoading,
  subtotal,
  items,
  deliveryMethod,
  includePaperBag,
}: {
  isLoading: boolean;
  subtotal: number;
  items: {
    id: string;
    productId: string;
    quantity: number;
    price: number;
    size?: string;
    stems?: number | null;
    product: {
      name: string;
      images: { imageUrl: string; isPrimary: boolean }[];
      variants?: { variantName: string; stemsQuantity?: number | null }[];
      category?: { slug: string } | null;
    };
  }[];
  deliveryMethod: "PICKUP" | "GOSEND" | "FIORISCE_DELIVERY";
  includePaperBag: boolean;
}) {
  const { dictionary } = useLanguage();
  const paperBags = calculatePaperBags(
    items.map((item) => ({
      productName: item.product.name,
      variantName: item.size || item.product.variants?.[0]?.variantName,
      quantity: item.quantity,
    })),
    includePaperBag || deliveryMethod === "GOSEND"
  );
  const paperBagCost = paperBags.total;
  const paperBagsDetails = paperBags.lines;
  const hasItemAboveL = paperBags.hasOversizedItem;

  const subtotalWithBag = subtotal + paperBagCost;
  const total = subtotalWithBag;

  if (isLoading) {
    return (
      <div className="rounded-3xl border border-cornsilk-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 overflow-hidden shadow-sm p-6 space-y-4">
        <Skeleton className="h-6 w-40 rounded" />
        {[1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-12 w-12 rounded-lg shrink-0" />
            <div className="flex-1 space-y-1">
              <Skeleton className="h-4 w-full rounded" />
              <Skeleton className="h-3 w-1/2 rounded" />
            </div>
            <Skeleton className="h-4 w-16 rounded" />
          </div>
        ))}
        <Skeleton className="h-px w-full" />
        <Skeleton className="h-12 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-cornsilk-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 overflow-hidden shadow-sm">
      <div className="bg-linear-to-r from-camel-100 to-cornsilk-100 dark:from-neutral-800 dark:to-neutral-800 px-6 py-4 border-b border-cornsilk-200 dark:border-neutral-700">
        <h2 className="text-h5 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100">
          {dictionary.cart.orderSummary}
        </h2>
      </div>

      <div className="p-6 space-y-4">
        {/* Items */}
        <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
          {items.map((item) => {
            const image = item.product.images[0]?.imageUrl ?? "";
            return (
              <div key={item.id} className="flex items-center gap-3">
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-cornsilk-100 dark:bg-neutral-800">
                  {image ? (
                    <Image
                      src={image}
                      alt={item.product.name}
                      fill
                      className="object-cover"
                      sizes="48px"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center">
                      <Package className="h-5 w-5 text-neutral-300" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-b5 font-inter font-medium text-neutral-900 dark:text-cornsilk-100 truncate">
                    {item.product.name}
                  </p>
                  <p className="text-b6 font-inter text-neutral-500 dark:text-neutral-400">
                    {item.size || item.product?.variants?.[0]?.variantName ? (
                      <span className="mr-2 border-r border-neutral-300 dark:border-neutral-700 pr-2">
                        Size:{" "}
                        <span className="uppercase">
                          {item.size || item.product?.variants?.[0]?.variantName}
                        </span>
                      </span>
                    ) : null}
                    {(() => {
                      const selectedVariant =
                        item.product?.variants?.find((v) => v.variantName === item.size) ||
                        item.product?.variants?.[0];
                      const displayStems = item.stems ?? selectedVariant?.stemsQuantity;
                      return displayStems ? (
                        <span className="mr-2 border-r border-neutral-300 dark:border-neutral-700 pr-2">
                          Stems: {displayStems}
                        </span>
                      ) : null;
                    })()}
                    x{item.quantity}
                  </p>
                </div>
                <span className="text-b5 font-jetbrains text-neutral-800 dark:text-cornsilk-200 shrink-0">
                  {formatPrice(item.price * item.quantity)}
                </span>
              </div>
            );
          })}
        </div>

        <Separator />

        <div className="space-y-2 text-b5 font-inter">
          <div className="flex justify-between text-neutral-600 dark:text-neutral-400">
            <span>{dictionary.common.subtotal}</span>
            <span className="font-jetbrains">{formatPrice(subtotal)}</span>
          </div>
          {(includePaperBag || deliveryMethod === "GOSEND") && paperBagsDetails.length > 0 && (
            <>
              {paperBagsDetails.map((bag, idx) => (
                <div
                  key={idx}
                  className="flex justify-between text-neutral-600 dark:text-neutral-400"
                >
                  <span>
                    Paper Bag ({bag.label}) - {bag.productName} (x{bag.count})
                  </span>
                  <span className="font-jetbrains">{formatPrice(bag.cost)}</span>
                </div>
              ))}
            </>
          )}
          <div className="flex justify-between text-neutral-600 dark:text-neutral-400">
            <span>{dictionary.checkout.deliveryMethod}</span>
            <span className="font-jetbrains text-olive-600 dark:text-olive-400">
              {deliveryMethod === "GOSEND"
                ? hasItemAboveL
                  ? "GoCar (Ordered by User)"
                  : "GoSend (Ordered by User)"
                : deliveryMethod === "FIORISCE_DELIVERY"
                  ? "Fiorisce Delivery"
                  : "Pick Up"}
            </span>
          </div>
        </div>

        <Separator />

        <div className="flex justify-between items-center">
          <span className="text-h5 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100">
            {dictionary.common.total}
          </span>
          <span className="text-h5 font-jetbrains font-bold text-neutral-900 dark:text-cornsilk-100">
            {formatPrice(total)}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── Field component ──────────────────────────────────────────────────────────
