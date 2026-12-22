import assert from "node:assert/strict";
import { test } from "node:test";
import { isIsoDate, isOrderId, isReleaseId, parseOrder, parseRelease } from "../lib/validate.js";

const sample = {
  title: "Cedar & Salt",
  artist: "The Edmonds Hour",
  distributor: "Alliance",
  format: "LP",
  streetDate: "2026-10-14",
  eta: "",
  qtyOrdered: 5,
  status: "Watch",
  notes: "Hold one.",
};

test("accepts a full release", () => {
  const parsed = parseRelease(sample);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.distributor, "Alliance");
  assert.equal(parsed.value.qtyOrdered, 5);
});

test("rejects unknown distributors and stages", () => {
  assert.equal(parseRelease({ ...sample, distributor: "Other" }).ok, false);
  assert.equal(parseRelease({ ...sample, status: "Shelved" }).ok, false);
  assert.equal(parseRelease({ ...sample, status: "In Cart" }).ok, false);
});

test("In cart is the stage between Watch and Ordered", () => {
  const parsed = parseRelease({ ...sample, status: "In cart" });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.status, "In cart");
});

test("rejects impossible dates and bad quantities", () => {
  assert.equal(isIsoDate("2026-02-31"), false);
  assert.equal(parseRelease({ ...sample, streetDate: "2026-02-31" }).ok, false);
  assert.equal(parseRelease({ ...sample, qtyOrdered: -1 }).ok, false);
  assert.equal(parseRelease({ ...sample, qtyOrdered: 1.5 }).ok, false);
});

test("partial patch can change only the stage", () => {
  const parsed = parseRelease({ status: "Received" }, { partial: true });
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value, { status: "Received" });
});

test("Advertised is the final stage and legacy Advertise still parses", () => {
  const next = parseRelease({ ...sample, status: "Advertised" });
  assert.equal(next.ok, true);
  assert.equal(next.value.status, "Advertised");

  const legacy = parseRelease({ status: "Advertise" }, { partial: true });
  assert.equal(legacy.ok, true);
  assert.deepEqual(legacy.value, { status: "Advertise" });
});

test("extra month is an optional boolean and does not rewrite other fields", () => {
  const created = parseRelease(sample);
  assert.equal(created.ok, true);
  assert.equal(created.value.extraMonth, undefined);

  const on = parseRelease({ extraMonth: true }, { partial: true });
  assert.equal(on.ok, true);
  assert.deepEqual(on.value, { extraMonth: true });

  const off = parseRelease({ extraMonth: false }, { partial: true });
  assert.equal(off.ok, true);
  assert.deepEqual(off.value, { extraMonth: false });

  assert.equal(parseRelease({ extraMonth: "yes" }, { partial: true }).ok, false);
  assert.equal(parseRelease({ extraMonth: 1 }, { partial: true }).ok, false);
});

test("order date is optional and can be cleared", () => {
  const created = parseRelease(sample);
  assert.equal(created.ok, true);
  assert.equal(created.value.orderDate, undefined);

  const dated = parseRelease({ orderDate: "2026-12-07" }, { partial: true });
  assert.equal(dated.ok, true);
  assert.deepEqual(dated.value, { orderDate: "2026-12-07" });

  const cleared = parseRelease({ orderDate: "" }, { partial: true });
  assert.equal(cleared.ok, true);
  assert.deepEqual(cleared.value, { orderDate: "" });

  assert.equal(parseRelease({ orderDate: "2026-02-31" }, { partial: true }).ok, false);
  assert.equal(parseRelease({ orderDate: "12/07/2026" }, { partial: true }).ok, false);
});

test("kind, barcode, order reference, and unit cost are optional", () => {
  const created = parseRelease(sample);
  assert.equal(created.ok, true);
  assert.equal(created.value.kind, "new release");
  assert.equal(created.value.barcode, "");
  assert.equal(created.value.orderRef, "");
  assert.equal(created.value.unitCost, "");

  const reorder = parseRelease({
    ...sample,
    kind: "Reorder",
    barcode: "012345-678905",
    orderRef: " A-100 ",
    unitCost: "$8.5",
  });
  assert.equal(reorder.ok, true);
  assert.equal(reorder.value.kind, "reorder");
  assert.equal(reorder.value.barcode, "012345678905");
  assert.equal(reorder.value.orderRef, "A-100");
  assert.equal(reorder.value.unitCost, "8.50");

  assert.equal(parseRelease({ kind: "catalog" }, { partial: true }).ok, false);
  assert.equal(parseRelease({ barcode: "123" }, { partial: true }).ok, false);
  assert.equal(parseRelease({ unitCost: "-1" }, { partial: true }).ok, false);
  assert.equal(parseRelease({ barcode: "" }, { partial: true }).value.barcode, "");
});

test("release ids stay url-safe", () => {
  assert.equal(isReleaseId("seed-cedar-salt"), true);
  assert.equal(isReleaseId("../etc"), false);
  assert.equal(isOrderId("seed-cedar-salt"), true);
});

test("whole orders accept free-text vendors and optional totals", () => {
  const parsed = parseOrder({ vendor: "Sub Pop" });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.vendor, "Sub Pop");
  assert.equal(parsed.value.shipTo, "store");
  assert.equal(parsed.value.total, "");
  assert.equal(parsed.value.invoicePrinted, false);

  const patch = parseOrder({ invoicePrinted: 1, received: 0 }, { partial: true });
  assert.equal(patch.ok, true);
  assert.deepEqual(patch.value, { invoicePrinted: true, received: false });
});
