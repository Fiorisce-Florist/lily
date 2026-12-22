export interface PaperBagItem {
  productName: string;
  variantName?: string | null;
  quantity: number;
}

export interface PaperBagLine {
  productName: string;
  label: "Small" | "Medium" | "Large";
  count: number;
  cost: number;
}

export function getPackagingSize(variantName: string | null | undefined) {
  const value = (variantName ?? "").toLowerCase().trim();
  if (
    value.includes("xl") ||
    value.includes("xxl") ||
    value.includes("jumbo") ||
    value.includes("extra large") ||
    value.includes("x-large")
  ) {
    return "oversized" as const;
  }
  if (
    value === "l" ||
    value === "large" ||
    value.startsWith("l ") ||
    value.endsWith(" l") ||
    value.includes("large")
  ) {
    return "large" as const;
  }
  if (
    value === "m" ||
    value === "medium" ||
    value.startsWith("m ") ||
    value.endsWith(" m") ||
    value.includes("medium")
  ) {
    return "medium" as const;
  }
  return "small" as const;
}

export function calculatePaperBags(items: PaperBagItem[], enabled: boolean) {
  const lines: PaperBagLine[] = [];
  const hasOversizedItem = items.some((item) => getPackagingSize(item.variantName) === "oversized");

  if (!enabled) return { total: 0, lines, hasOversizedItem };

  for (const item of items) {
    const size = getPackagingSize(item.variantName);
    if (size === "oversized") continue;

    const label = size === "large" ? "Large" : size === "medium" ? "Medium" : "Small";
    const unitCost = size === "large" ? 8_000 : size === "medium" ? 7_000 : 5_000;
    const quantity = Math.max(0, Math.floor(item.quantity));
    const existing = lines.find(
      (line) => line.productName === item.productName && line.label === label
    );
    if (existing) {
      existing.count += quantity;
      existing.cost += unitCost * quantity;
    } else {
      lines.push({
        productName: item.productName,
        label,
        count: quantity,
        cost: unitCost * quantity,
      });
    }
  }

  return {
    total: lines.reduce((sum, line) => sum + line.cost, 0),
    lines,
    hasOversizedItem,
  };
}
