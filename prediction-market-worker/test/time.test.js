import assert from "node:assert/strict";
import test from "node:test";
import { hongKongDayStart, hongKongWeekStart } from "../src/time.js";

test("Hong Kong weeks start on Monday", () => {
  assert.equal(hongKongWeekStart(new Date("2026-12-09T00:00:00.000Z")), "2026-12-07");
  assert.equal(hongKongWeekStart(new Date("2026-12-06T16:00:00.000Z")), "2026-12-07");
  assert.equal(hongKongWeekStart(new Date("2026-12-06T15:59:00.000Z")), "2026-11-30");
});

test("a Hong Kong calendar date starts at 16:00 UTC the day before", () => {
  assert.equal(hongKongDayStart("2026-12-09"), "2026-12-08T16:00:00.000Z");
  assert.equal(hongKongDayStart("09-12-2026"), null);
});
