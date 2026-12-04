import assert from "node:assert/strict";
import { test } from "node:test";
import { fromISODate, toISODate } from "./date";

test("calendar dates reject rollover", () => {
  for (const value of [
    "2026-02-29",
    "2026-04-31",
    "2026-01-00",
    "2026-13-01",
  ]) {
    assert.equal(fromISODate(value), null);
  }
});

test("valid calendar dates round-trip, including leap days and four-digit years below 100", () => {
  for (const value of ["2024-02-29", "0099-01-01", "2026-12-31"]) {
    const date = fromISODate(value);
    assert.ok(date);
    assert.equal(toISODate(date), value);
  }
});
