import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { orderKey } from "../lib/order-key.js";

const dir = mkdtempSync(path.join(tmpdir(), "tnt-upsert-"));
process.env.SQLITE_PATH = path.join(dir, "tnt.sqlite");
delete process.env.DATABASE_URL;

const { listReleases } = await import("../lib/db.js");
const { syncOrders, upsertOrder } = await import("../lib/sync.js");

const line = {
  distributor: "Alliance",
  orderRef: "A-10442",
  barcode: "0 12345 67890 5",
  artist: "Kite Club",
  title: "Signal Fire",
  qtyOrdered: 2,
  unitCost: "8.45",
  orderDate: "2026-12-01",
  eta: "2026-12-18",
};

test("order key uses the barcode, or the title when there is no barcode", () => {
  assert.equal(
    orderKey({ distributor: "Alliance", orderRef: "A-1", barcode: "012345678905", title: "Signal Fire" }),
    "Alliance\nA-1\nupc:012345678905",
  );
  assert.equal(
    orderKey({ distributor: "URP", orderRef: "U-2", barcode: "", title: "  Night   Bus " }),
    "URP\nU-2\ntitle:night bus",
  );
  assert.equal(orderKey({ distributor: "Alliance", orderRef: "", barcode: "012345678905", title: "Signal Fire" }), "");
});

test("upsert creates a reorder and updates the same row", async () => {
  const created = await upsertOrder(line);
  assert.equal(created.ok, true);
  assert.equal(created.action, "created");
  assert.equal(created.release.kind, "reorder");
  assert.equal(created.release.barcode, "012345678905");
  assert.equal(created.release.orderRef, "A-10442");
  assert.equal(created.release.unitCost, "8.45");
  assert.equal(created.release.qtyOrdered, 2);
  assert.equal(created.release.status, "Ordered");
  assert.equal(created.release.format, "LP");
  assert.equal(created.release.orderDate, "2026-12-01");

  const board = await listReleases();
  assert.ok(board.every((release) => release.id !== created.release.id));

  const open = await listReleases({ onOrder: true });
  assert.ok(open.some((release) => release.id === created.release.id));

  const again = await upsertOrder({ ...line, qtyOrdered: 4, eta: "2026-12-22" });
  assert.equal(again.ok, true);
  assert.equal(again.action, "updated");
  assert.equal(again.release.id, created.release.id);
  assert.equal(again.release.qtyOrdered, 4);
  assert.equal(again.release.eta, "2026-12-22");
  assert.equal(again.release.orderDate, "2026-12-01");
  assert.equal(again.release.kind, "reorder");

  const reorders = await listReleases({ kind: "reorder" });
  assert.equal(reorders.filter((release) => release.orderRef === "A-10442" && release.barcode === "012345678905").length, 1);
});

test("a title match stays one row until a barcode is attached", async () => {
  const created = await upsertOrder({
    distributor: "URP",
    orderRef: "U-77",
    artist: "Low Tide",
    title: "Wetlands",
    qtyOrdered: 1,
  });
  assert.equal(created.action, "created");
  assert.equal(created.release.barcode, "");

  const sameTitle = await upsertOrder({
    distributor: "URP",
    orderRef: "U-77",
    artist: "Low Tide",
    title: "wetlands",
    qtyOrdered: 3,
  });
  assert.equal(sameTitle.action, "updated");
  assert.equal(sameTitle.release.id, created.release.id);
  assert.equal(sameTitle.release.qtyOrdered, 3);

  const withBarcode = await upsertOrder({
    distributor: "URP",
    orderReference: "U-77",
    upc: "123456789012",
    artist: "Low Tide",
    title: "Wetlands",
    qtyOrdered: 3,
  });
  assert.equal(withBarcode.action, "updated");
  assert.equal(withBarcode.release.id, created.release.id);
  assert.equal(withBarcode.release.barcode, "123456789012");
});

test("a different barcode on the same order is a second line", async () => {
  const first = await upsertOrder({
    distributor: "Sub Pop",
    orderRef: "SP-3",
    barcode: "111111111111",
    artist: "A",
    title: "One",
    qtyOrdered: 1,
  });
  const second = await upsertOrder({
    distributor: "Sub Pop",
    orderRef: "SP-3",
    barcode: "222222222222",
    artist: "B",
    title: "Two",
    qtyOrdered: 1,
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.notEqual(first.release.id, second.release.id);
});

test("an update that omits status leaves the floor stage in place", async () => {
  const created = await upsertOrder({
    distributor: "Alliance",
    orderRef: "A-9",
    barcode: "333333333333",
    artist: "C",
    title: "Three",
    qtyOrdered: 1,
    kind: "reorder",
  });
  const { updateRelease } = await import("../lib/db.js");
  const received = await updateRelease(created.release.id, { status: "Received" });
  assert.equal(received.status, "Received");

  const synced = await upsertOrder({
    distributor: "Alliance",
    orderRef: "A-9",
    barcode: "333333333333",
    qtyOrdered: 6,
  });
  assert.equal(synced.action, "updated");
  assert.equal(synced.release.status, "Received");
  assert.equal(synced.release.qtyOrdered, 6);
  assert.equal(synced.release.kind, "reorder");

  const open = await listReleases({ onOrder: true });
  assert.ok(open.every((release) => release.id !== created.release.id));
});

test("kind new release is filed on the main list", async () => {
  const created = await upsertOrder({
    distributor: "Alliance",
    orderRef: "A-new",
    barcode: "444444444444",
    artist: "D",
    title: "Four",
    qtyOrdered: 1,
    kind: "new release",
    status: "ETA / In transit",
    eta: "2026-12-19",
  });
  assert.equal(created.release.kind, "new release");
  const board = await listReleases();
  assert.ok(board.some((release) => release.id === created.release.id));
  const open = await listReleases({ onOrder: true });
  assert.ok(open.some((release) => release.id === created.release.id && release.kind === "new release"));
  const ready = await listReleases({ ready: true });
  assert.ok(ready.every((release) => release.id !== created.release.id));
});

test("a batch reports each line and rejects an empty order reference", async () => {
  const batch = await syncOrders({
    orders: [
      {
        distributor: "Alliance",
        orderRef: "A-batch",
        barcode: "555555555555",
        artist: "E",
        title: "Five",
        qtyOrdered: 1,
      },
      { distributor: "Alliance", title: "Missing ref", qtyOrdered: 1 },
    ],
  });
  assert.equal(batch.ok, true);
  assert.equal(batch.batch, true);
  assert.equal(batch.results[0].action, "created");
  assert.equal(batch.results[1].ok, false);
  assert.match(batch.results[1].error, /Order reference/);

  const repeat = await syncOrders([
    {
      distributor: "Alliance",
      orderRef: "A-batch",
      barcode: "555555555555",
      qtyOrdered: 8,
    },
  ]);
  assert.equal(repeat.batch, true);
  assert.equal(repeat.results[0].action, "updated");
  assert.equal(repeat.results[0].release.id, batch.results[0].release.id);
  assert.equal(repeat.results[0].release.qtyOrdered, 8);
});
