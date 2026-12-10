import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOrderDate, formatOrderLabel, pacificToday } from "../lib/dates.js";

test("pacific today rolls at Los Angeles midnight", () => {
  assert.equal(pacificToday(new Date("2026-12-08T07:59:00.000Z")), "2026-12-07");
  assert.equal(pacificToday(new Date("2026-12-08T08:00:00.000Z")), "2026-12-08");
});

test("order label reads Ordered Dec 7", () => {
  const now = new Date("2026-12-08T20:00:00.000Z");
  assert.equal(formatOrderLabel("2026-12-07", now), "Ordered Dec 7");
  assert.equal(formatOrderLabel("2025-12-07", now), "Ordered Dec 7, 2025");
  assert.equal(formatOrderLabel("", now), "");
});

test("applyOrderDate only fills when entering Ordered", () => {
  const now = new Date("2026-12-08T07:30:00.000Z");
  assert.equal(applyOrderDate(null, { status: "Ordered" }, now), "2026-12-07");
  assert.equal(applyOrderDate(null, { status: "Ordered", orderDate: "" }, now), "");
  assert.equal(applyOrderDate(null, { status: "Watch" }, now), "");
  assert.equal(applyOrderDate(null, { status: "In cart" }, now), "");
  assert.equal(
    applyOrderDate({ status: "Watch", orderDate: "" }, { status: "In cart" }, now),
    "",
  );
  assert.equal(
    applyOrderDate({ status: "In cart", orderDate: "" }, { status: "Ordered" }, now),
    "2026-12-07",
  );
  assert.equal(
    applyOrderDate({ status: "Watch", orderDate: "" }, { status: "Ordered" }, now),
    "2026-12-07",
  );
  assert.equal(
    applyOrderDate({ status: "Ordered", orderDate: "2026-12-01" }, { status: "ETA / In transit" }, now),
    "2026-12-01",
  );
  assert.equal(
    applyOrderDate({ status: "Ordered", orderDate: "" }, { notes: "hold" }, now),
    "",
  );
  assert.equal(
    applyOrderDate({ status: "ETA / In transit", orderDate: "2026-11-02" }, { status: "Ordered" }, now),
    "2026-11-02",
  );
  assert.equal(
    applyOrderDate({ status: "Watch", orderDate: "" }, { status: "Ordered", orderDate: "2026-12-03" }, now),
    "2026-12-03",
  );
});
