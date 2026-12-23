import assert from "node:assert/strict";
import test from "node:test";
import { isDateKey } from "./pickup-availability";

test("accepts calendar dates and rejects rollover dates", () => {
  assert.equal(isDateKey("2026-09-15"), true);
  assert.equal(isDateKey("2026-02-29"), false);
  assert.equal(isDateKey("2028-02-29"), true);
  assert.equal(isDateKey("2026-13-01"), false);
});
