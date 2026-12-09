import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { pacificToday } from "../lib/dates.js";

const dir = mkdtempSync(path.join(tmpdir(), "tnt-releases-"));
process.env.SQLITE_PATH = path.join(dir, "tnt.sqlite");
delete process.env.DATABASE_URL;

const db = await import("../lib/db.js");

describe("sqlite floor board", { concurrency: false }, () => {
test("seeds five sample releases once", async () => {
  const first = await db.listReleases();
  assert.equal(first.length, 5);
  const titles = first.map((release) => release.title);
  assert.ok(titles.includes("Wetlands"));
  assert.ok(titles.includes("Yellow Line"));
  const signal = first.find((release) => release.title === "Signal Fire");
  assert.equal(signal.status, "Ordered");
  assert.equal(signal.orderDate, "");
  assert.equal(first.find((release) => release.title === "Wetlands").orderDate, "");
  const again = await db.listReleases();
  assert.equal(again.length, 5);
});

test("ready filter is Received, On shelf, or Advertise", async () => {
  const ready = await db.listReleases({ ready: true });
  assert.ok(ready.length >= 2);
  for (const release of ready) {
    assert.ok(["Received", "On shelf", "Advertise"].includes(release.status));
  }
});

test("create, stage change, and delete", async () => {
  const created = await db.createRelease({
    title: "Front Window",
    artist: "Test Press",
    distributor: "Sub Pop",
    format: "LP",
    streetDate: "2026-11-02",
    eta: "2026-10-28",
    qtyOrdered: 2,
    status: "Ordered",
    notes: "Sample write.",
  });
  assert.equal(created.distributor, "Sub Pop");
  assert.equal(created.orderDate, pacificToday());
  assert.ok(created.createdAt);
  assert.ok(created.updatedAt);

  const moved = await db.updateRelease(created.id, { status: "Advertise" });
  assert.equal(moved.status, "Advertise");
  assert.equal(moved.orderDate, created.orderDate);
  assert.notEqual(moved.updatedAt, created.updatedAt);

  const subPop = await db.listReleases({ distributor: "Sub Pop" });
  assert.ok(subPop.some((release) => release.id === created.id));

  assert.equal(await db.deleteRelease(created.id), true);
  assert.equal(await db.getRelease(created.id), null);
});

test("In cart sorts after Watch and does not record an order date", async () => {
  const created = await db.createRelease({
    title: "Cart Check",
    artist: "Test Press",
    distributor: "Alliance",
    format: "LP",
    streetDate: "2026-12-20",
    eta: "",
    qtyOrdered: 1,
    status: "In cart",
    notes: "",
  });
  assert.equal(created.status, "In cart");
  assert.equal(created.orderDate, "");
  assert.equal(created.distributor, "Alliance");

  const listed = await db.listReleases();
  const titles = listed.map((release) => release.status);
  const watchAt = titles.lastIndexOf("Watch");
  const cartAt = titles.indexOf("In cart");
  const orderedAt = titles.indexOf("Ordered");
  assert.ok(watchAt !== -1 && cartAt !== -1 && orderedAt !== -1);
  assert.ok(watchAt < cartAt);
  assert.ok(cartAt < orderedAt);

  const filtered = await db.listReleases({ status: "In cart" });
  assert.ok(filtered.every((release) => release.status === "In cart"));
  assert.ok(filtered.some((release) => release.id === created.id));

  const ordered = await db.updateRelease(created.id, { status: "Ordered" });
  assert.equal(ordered.status, "Ordered");
  assert.equal(ordered.orderDate, pacificToday());
  assert.equal(await db.deleteRelease(created.id), true);
});

test("order date can be set, edited, and cleared on its own", async () => {
  const created = await db.createRelease({
    title: "Back Room",
    artist: "Test Press",
    distributor: "Alliance",
    format: "LP",
    streetDate: "",
    eta: "",
    qtyOrdered: 1,
    status: "Watch",
    notes: "",
  });
  assert.equal(created.orderDate, "");

  const dated = await db.updateRelease(created.id, { orderDate: "2026-12-01" });
  assert.equal(dated.status, "Watch");
  assert.equal(dated.orderDate, "2026-12-01");

  const ordered = await db.updateRelease(created.id, { status: "Ordered" });
  assert.equal(ordered.orderDate, "2026-12-01");

  const cleared = await db.updateRelease(created.id, { orderDate: "" });
  assert.equal(cleared.status, "Ordered");
  assert.equal(cleared.orderDate, "");

  await db.updateRelease(created.id, { status: "Watch" });
  const reordered = await db.updateRelease(created.id, { status: "Ordered" });
  assert.equal(reordered.orderDate, pacificToday());

  const explicit = await db.createRelease({
    title: "Already In",
    artist: "Test Press",
    distributor: "URP",
    format: "LP",
    streetDate: "",
    eta: "",
    qtyOrdered: 1,
    status: "Ordered",
    orderDate: "",
    notes: "",
  });
  assert.equal(explicit.orderDate, "");

  assert.equal(await db.deleteRelease(created.id), true);
  assert.equal(await db.deleteRelease(explicit.id), true);
});

test("deleting the samples does not reseed", async () => {
  const all = await db.listReleases();
  for (const release of all) {
    await db.deleteRelease(release.id);
  }
  const after = await db.listReleases();
  assert.equal(after.length, 0);
});
});
