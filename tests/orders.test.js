import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { orderHeaderKey, titlesMatchOrder } from "../lib/order-header-key.js";
import { trackingInfo } from "../lib/tracking.js";
import { parseOrder } from "../lib/validate.js";

const dir = mkdtempSync(path.join(tmpdir(), "tnt-orders-"));
process.env.SQLITE_PATH = path.join(dir, "tnt.sqlite");
delete process.env.DATABASE_URL;

const db = await import("../lib/db.js");

const sample = {
  vendor: "Alliance",
  orderNumber: "A-10442",
  total: "248.50",
  orderDate: "2026-12-01",
  eta: "2026-12-18",
  shipTo: "store",
  trackingNumber: "",
  invoicePrinted: false,
  received: false,
  notes: "Front counter.",
};

describe("whole orders", { concurrency: false }, () => {
  test("header key ignores case and blank numbers stay unique-free", () => {
    assert.equal(orderHeaderKey({ vendor: " Alliance ", orderNumber: " A-1 " }), "alliance\na-1");
    assert.equal(orderHeaderKey({ vendor: "URP", orderNumber: "" }), "");
    assert.equal(
      titlesMatchOrder(
        { distributor: "alliance", orderRef: " a-10442 " },
        { vendor: "Alliance", orderNumber: "A-10442" },
      ),
      true,
    );
    assert.equal(
      titlesMatchOrder(
        { distributor: "Alliance", orderRef: "" },
        { vendor: "Alliance", orderNumber: "" },
      ),
      false,
    );
  });

  test("parseOrder requires a vendor and stores a clean total", () => {
    const parsed = parseOrder({ vendor: " Light in the Attic ", total: "$12.5", shipTo: "Home" });
    assert.equal(parsed.ok, true);
    assert.equal(parsed.value.vendor, "Light in the Attic");
    assert.equal(parsed.value.total, "12.50");
    assert.equal(parsed.value.shipTo, "home");
    assert.equal(parsed.value.orderNumber, "");
    assert.equal(parsed.value.received, false);
    assert.equal(parseOrder({}).ok, false);
    assert.equal(parseOrder({ vendor: "Alliance", total: "-1" }).ok, false);
    assert.equal(parseOrder({ received: true }, { partial: true }).ok, true);
    assert.equal(parseOrder({ received: "yes" }, { partial: true }).ok, false);
  });

  test("tracking numbers get a copy action and a carrier link when recognized", () => {
    const ups = trackingInfo("1Z999AA10123456784");
    assert.equal(ups.carrier, "UPS");
    assert.match(ups.url, /ups\.com/);
    assert.equal(ups.copyable, true);

    const unknown = trackingInfo("SHOP-VAN-12");
    assert.equal(unknown.carrier, "");
    assert.equal(unknown.url, "");
    assert.equal(unknown.copyable, true);

    assert.equal(trackingInfo("").copyable, false);
  });

  test("create, list, patch, and keep received orders", async () => {
    const created = await db.createOrder(sample);
    assert.equal(created.vendor, "Alliance");
    assert.equal(created.orderNumber, "A-10442");
    assert.equal(created.total, "248.50");
    assert.equal(created.shipTo, "store");
    assert.equal(created.received, false);
    assert.equal(created.receivedAt, "");
    assert.equal(created.invoicePrinted, false);

    const listed = await db.listOrders();
    assert.ok(listed.some((order) => order.id === created.id));

    const printed = await db.updateOrder(created.id, { invoicePrinted: true });
    assert.equal(printed.invoicePrinted, true);
    assert.equal(printed.received, false);

    const received = await db.updateOrder(created.id, { received: true });
    assert.equal(received.received, true);
    assert.ok(received.receivedAt);
    const stamp = received.receivedAt;

    const stillReceived = await db.updateOrder(created.id, { notes: "Invoice filed." });
    assert.equal(stillReceived.received, true);
    assert.equal(stillReceived.receivedAt, stamp);

    const reopened = await db.updateOrder(created.id, { received: false });
    assert.equal(reopened.received, false);
    assert.equal(reopened.receivedAt, "");

    const again = await db.updateOrder(created.id, { received: true });
    assert.equal(again.received, true);
    const kept = await db.listOrders();
    assert.ok(kept.some((order) => order.id === created.id && order.received));
  });

  test("duplicate vendor and order number are rejected, blank numbers are not", async () => {
    const first = await db.createOrder({ ...sample, orderNumber: "DUP-1", notes: "" });
    await assert.rejects(
      () => db.createOrder({ ...sample, vendor: "alliance", orderNumber: "dup-1", notes: "" }),
      (error) => error.code === "ORDER_HEADER_CONFLICT",
    );

    const blankA = await db.createOrder({ ...sample, orderNumber: "", notes: "draft a" });
    const blankB = await db.createOrder({ ...sample, orderNumber: "", notes: "draft b" });
    assert.notEqual(blankA.id, blankB.id);

    const otherNumber = await db.createOrder({ ...sample, orderNumber: "DUP-2", notes: "" });
    assert.equal(otherNumber.orderNumber, "DUP-2");

    await assert.rejects(
      () => db.updateOrder(otherNumber.id, { orderNumber: "DUP-1" }),
      (error) => error.code === "ORDER_HEADER_CONFLICT",
    );

    assert.equal(first.orderNumber, "DUP-1");
  });

  test("linked titles match vendor and order number without changing stages", async () => {
    const title = await db.createRelease({
      title: "Linked LP",
      artist: "Test Press",
      distributor: "Alliance",
      format: "LP",
      streetDate: "",
      eta: "",
      qtyOrdered: 2,
      status: "Ordered",
      notes: "",
      kind: "reorder",
      barcode: "012345678905",
      orderRef: "LINK-9",
      unitCost: "8.45",
    });
    const other = await db.createRelease({
      title: "Other LP",
      artist: "Test Press",
      distributor: "URP",
      format: "LP",
      streetDate: "",
      eta: "",
      qtyOrdered: 1,
      status: "ETA / In transit",
      notes: "",
      orderRef: "LINK-9",
    });

    const order = await db.createOrder({ ...sample, orderNumber: "link-9", notes: "" });
    assert.equal(order.linkedCount, 1);
    assert.equal(order.linkedTitles[0].id, title.id);
    assert.equal(order.linkedTitles[0].status, "Ordered");

    const received = await db.updateOrder(order.id, { received: true });
    assert.equal(received.received, true);
    const unchanged = await db.getRelease(title.id);
    assert.equal(unchanged.status, "Ordered");
    const untouched = await db.getRelease(other.id);
    assert.equal(untouched.status, "ETA / In transit");

    const board = await db.listReleases();
    assert.ok(board.every((release) => release.id !== title.id));
    const open = await db.listReleases({ onOrder: true });
    assert.ok(open.some((release) => release.id === title.id));

    await db.deleteRelease(title.id);
    await db.deleteRelease(other.id);
  });

  test("release list defaults stay on new releases", async () => {
    const board = await db.listReleases();
    assert.ok(board.every((release) => release.kind === "new release"));
    const ready = await db.listReleases({ ready: true });
    assert.ok(ready.every((release) => release.status === "On shelf"));
    const reorders = await db.listReleases({ kind: "reorder" });
    assert.ok(reorders.every((release) => release.kind === "reorder"));
    const open = await db.listReleases({ onOrder: true });
    assert.ok(open.every((release) => release.status === "Ordered" || release.status === "ETA / In transit"));
  });
});
