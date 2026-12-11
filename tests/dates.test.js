import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, applyOrderDate, binsSchedule, formatOrderLabel, pacificToday } from "../lib/dates.js";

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

test("addMonths clamps to the end of the month", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2026-01-31", 3), "2026-04-30");
  assert.equal(addMonths("2026-11-15", 3), "2027-02-15");
  assert.equal(addMonths("", 3), "");
  assert.equal(addMonths("2026-02-31", 3), "");
});

test("bins date is street date plus 3 months, or 4 with an extra month", () => {
  const now = new Date("2026-12-11T20:00:00.000Z");
  assert.deepEqual(binsSchedule("", false, now), { moveDate: "", state: "missing", days: null });
  assert.deepEqual(binsSchedule("not-a-date", false, now), { moveDate: "", state: "missing", days: null });

  assert.deepEqual(binsSchedule("2026-09-01", false, now), {
    moveDate: "2026-12-01",
    state: "due",
    days: -10,
  });
  assert.deepEqual(binsSchedule("2026-09-11", false, now), {
    moveDate: "2026-12-11",
    state: "due",
    days: 0,
  });
  assert.deepEqual(binsSchedule("2026-09-18", false, now), {
    moveDate: "2026-12-18",
    state: "soon",
    days: 7,
  });
  assert.deepEqual(binsSchedule("2026-09-25", false, now), {
    moveDate: "2026-12-25",
    state: "soon",
    days: 14,
  });
  assert.deepEqual(binsSchedule("2026-09-26", false, now), {
    moveDate: "2026-12-26",
    state: "scheduled",
    days: 15,
  });
  assert.deepEqual(binsSchedule("2026-09-01", true, now), {
    moveDate: "2027-01-01",
    state: "scheduled",
    days: 21,
  });
});
