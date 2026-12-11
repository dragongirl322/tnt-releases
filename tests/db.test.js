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

test("ready filter is On shelf only", async () => {
  const ready = await db.listReleases({ ready: true });
  assert.ok(ready.length >= 1);
  assert.ok(ready.every((release) => release.status === "On shelf"));
  const all = await db.listReleases();
  assert.ok(all.some((release) => release.status === "Received"));
  assert.ok(ready.every((release) => release.status !== "Received"));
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

  const moved = await db.updateRelease(created.id, { status: "Advertised" });
  assert.equal(moved.status, "Advertised");
  assert.equal(moved.extraMonth, false);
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

test("legacy Advertise stays stored and lists with Advertised", async () => {
  const legacy = await db.createRelease({
    title: "Old Ad",
    artist: "Test Press",
    distributor: "Alliance",
    format: "LP",
    streetDate: "2026-06-01",
    eta: "",
    qtyOrdered: 1,
    status: "Advertise",
    notes: "",
  });
  assert.equal(legacy.status, "Advertise");
  assert.equal(legacy.extraMonth, false);

  const advertised = await db.createRelease({
    title: "New Ad",
    artist: "Test Press",
    distributor: "Alliance",
    format: "LP",
    streetDate: "2026-05-01",
    eta: "",
    qtyOrdered: 1,
    status: "Advertised",
    extraMonth: true,
    notes: "",
  });
  assert.equal(advertised.status, "Advertised");
  assert.equal(advertised.extraMonth, true);

  for (const filter of ["Advertised", "Advertise"]) {
    const listed = await db.listReleases({ status: filter });
    assert.ok(listed.some((release) => release.id === legacy.id));
    assert.ok(listed.some((release) => release.id === advertised.id));
  }

  const ready = await db.listReleases({ ready: true });
  assert.ok(ready.every((release) => release.id !== legacy.id && release.id !== advertised.id));

  const all = await db.listReleases();
  const shelfAt = all.findIndex((release) => release.status === "On shelf");
  const legacyAt = all.findIndex((release) => release.id === legacy.id);
  const advertisedAt = all.findIndex((release) => release.id === advertised.id);
  assert.ok(shelfAt !== -1 && shelfAt < legacyAt && shelfAt < advertisedAt);

  const noted = await db.updateRelease(legacy.id, { notes: "still legacy" });
  assert.equal(noted.status, "Advertise");
  assert.equal(noted.notes, "still legacy");

  const extended = await db.updateRelease(legacy.id, { extraMonth: true });
  assert.equal(extended.status, "Advertise");
  assert.equal(extended.extraMonth, true);
  const cleared = await db.updateRelease(legacy.id, { extraMonth: false });
  assert.equal(cleared.extraMonth, false);
  assert.equal(cleared.status, "Advertise");

  assert.equal(await db.deleteRelease(legacy.id), true);
  assert.equal(await db.deleteRelease(advertised.id), true);
});

test("the sample bin-location note is not shown", async () => {
  const created = await db.createRelease({
    title: "Bin Note",
    artist: "Test Press",
    distributor: "Alliance",
    format: "LP",
    streetDate: "",
    eta: "",
    qtyOrdered: 1,
    status: "On shelf",
    notes: "New arrivals bin, facing the front window.",
  });
  assert.equal(created.notes, "");
  const listed = await db.listReleases();
  assert.equal(listed.find((release) => release.id === created.id).notes, "");
  assert.equal(await db.deleteRelease(created.id), true);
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
