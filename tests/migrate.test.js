import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { pacificToday } from "../lib/dates.js";

const file = path.join(mkdtempSync(path.join(tmpdir(), "tnt-legacy-")), "tnt.sqlite");
const raw = new DatabaseSync(file);
raw.exec(`
  CREATE TABLE releases (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    distributor TEXT NOT NULL,
    format TEXT NOT NULL,
    street_date TEXT,
    eta TEXT,
    qty_ordered INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )
`);
raw.exec("CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
const insert = raw.prepare(`INSERT INTO releases (
  id, title, artist, distributor, format, street_date, eta, qty_ordered, status, notes, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
insert.run(
  "legacy-ordered",
  "Signal Fire",
  "Kite Club",
  "URP",
  "7\"",
  "2026-10-21",
  null,
  6,
  "Ordered",
  "Already ordered.",
  "2026-09-27T16:05:00.000Z",
  "2026-09-29T15:20:00.000Z",
);
insert.run(
  "legacy-watch",
  "Cedar & Salt",
  "The Edmonds Hour",
  "Alliance",
  "LP",
  "2026-10-14",
  null,
  5,
  "Watch",
  "On the radar.",
  "2026-09-26T17:10:00.000Z",
  "2026-09-28T18:40:00.000Z",
);
insert.run(
  "legacy-advertise",
  "Window Copy",
  "Test Press",
  "Alliance",
  "LP",
  "2026-08-02",
  null,
  1,
  "Advertise",
  "Still the old label.",
  "2026-08-02T17:00:00.000Z",
  "2026-08-03T17:00:00.000Z",
);
raw.prepare("INSERT INTO app_meta (key, value) VALUES (?, ?)").run("seeded", "2026-09-01T00:00:00.000Z");
raw.close();

process.env.SQLITE_PATH = file;
delete process.env.DATABASE_URL;

const db = await import("../lib/db.js");

test("legacy rows gain a blank order date and are not backfilled", async () => {
  const ordered = await db.getRelease("legacy-ordered");
  assert.equal(ordered.title, "Signal Fire");
  assert.equal(ordered.artist, "Kite Club");
  assert.equal(ordered.status, "Ordered");
  assert.equal(ordered.qtyOrdered, 6);
  assert.equal(ordered.notes, "Already ordered.");
  assert.equal(ordered.orderDate, "");
  assert.equal(ordered.kind, "new release");
  assert.equal(ordered.barcode, "");
  assert.equal(ordered.orderRef, "");
  assert.equal(ordered.unitCost, "");

  const reader = new DatabaseSync(file);
  reader.exec("PRAGMA busy_timeout = 3000;");
  const stored = reader.prepare("SELECT order_date FROM releases WHERE id = ?").get("legacy-ordered");
  reader.close();
  assert.equal(stored.order_date, null);

  const moved = await db.updateRelease("legacy-ordered", { status: "Received" });
  assert.equal(moved.status, "Received");
  assert.equal(moved.orderDate, "");
  assert.equal(moved.notes, "Already ordered.");
});

test("moving a legacy watch title to Ordered records today and keeps it", async () => {
  const moved = await db.updateRelease("legacy-watch", { status: "Ordered" });
  assert.equal(moved.orderDate, pacificToday());
  const later = await db.updateRelease("legacy-watch", { status: "ETA / In transit" });
  assert.equal(later.status, "ETA / In transit");
  assert.equal(later.orderDate, moved.orderDate);
  assert.equal(later.title, "Cedar & Salt");
});

test("legacy Advertise is not rewritten when the extra-month column is added", async () => {
  const release = await db.getRelease("legacy-advertise");
  assert.equal(release.status, "Advertise");
  assert.equal(release.extraMonth, false);
  assert.equal(release.notes, "Still the old label.");

  const reader = new DatabaseSync(file);
  reader.exec("PRAGMA busy_timeout = 3000;");
  const stored = reader.prepare("SELECT status, extra_month FROM releases WHERE id = ?").get("legacy-advertise");
  reader.close();
  assert.equal(stored.status, "Advertise");
  assert.equal(Number(stored.extra_month), 0);

  const noted = await db.updateRelease("legacy-advertise", { notes: "Leave the status alone." });
  assert.equal(noted.status, "Advertise");
  assert.equal(noted.extraMonth, false);
  assert.equal(noted.notes, "Leave the status alone.");
});

test("migration can run again without rewriting rows", async () => {
  db.resetBackendForTests();
  const ordered = await db.getRelease("legacy-ordered");
  assert.equal(ordered.status, "Received");
  assert.equal(ordered.orderDate, "");
  const watch = await db.getRelease("legacy-watch");
  assert.equal(watch.orderDate, pacificToday());
  const advertise = await db.getRelease("legacy-advertise");
  assert.equal(advertise.status, "Advertise");
  assert.equal(advertise.notes, "Leave the status alone.");
  const all = await db.listReleases();
  assert.equal(all.length, 3);
});

test("legacy databases gain an orders table without rewriting releases", async () => {
  const before = await db.listReleases();
  assert.equal(before.length, 3);
  const empty = await db.listOrders();
  assert.equal(empty.length, 0);

  const created = await db.createOrder({
    vendor: "Alliance",
    orderNumber: "LEG-1",
    total: "40.00",
    orderDate: "2026-12-02",
    eta: "",
    shipTo: "store",
    trackingNumber: "",
    invoicePrinted: false,
    received: false,
    notes: "Added after the old board.",
  });
  assert.equal(created.vendor, "Alliance");
  assert.equal(created.received, false);

  const reader = new DatabaseSync(file);
  reader.exec("PRAGMA busy_timeout = 3000;");
  const tables = reader.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get();
  const stored = reader.prepare("SELECT status, order_date FROM releases WHERE id = ?").get("legacy-advertise");
  reader.close();
  assert.equal(tables.name, "orders");
  assert.equal(stored.status, "Advertise");
  assert.equal(stored.order_date, null);

  const after = await db.listReleases();
  assert.equal(after.length, 3);
  assert.equal(after.find((release) => release.id === "legacy-advertise").status, "Advertise");
});
