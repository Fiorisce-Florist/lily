import assert from "node:assert/strict";
import test from "node:test";
import { calculatePaperBags } from "./paper-bag";

test("prices one paper bag per eligible item and quantity", () => {
  const result = calculatePaperBags(
    [
      { productName: "Small bouquet", variantName: "S", quantity: 2 },
      { productName: "Large bouquet", variantName: "Large", quantity: 1 },
    ],
    true
  );
  assert.equal(result.total, 18_000);
  assert.deepEqual(
    result.lines.map((line) => [line.label, line.count, line.cost]),
    [
      ["Small", 2, 10_000],
      ["Large", 1, 8_000],
    ]
  );
});

test("does not add bags for oversized arrangements", () => {
  const result = calculatePaperBags(
    [{ productName: "Board", variantName: "XL", quantity: 1 }],
    true
  );
  assert.equal(result.total, 0);
  assert.equal(result.hasOversizedItem, true);
});
