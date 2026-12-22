import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { DEFAULT_KIND, ON_ORDER_STATUSES, READY_STATUSES, storedStatusesFor } from "./constants.js";
import { applyOrderDate } from "./dates.js";
import { orderHeaderKey, titlesMatchOrder } from "./order-header-key.js";
import { orderKey } from "./order-key.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS releases (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    distributor TEXT NOT NULL,
    format TEXT NOT NULL,
    street_date TEXT,
    eta TEXT,
    order_date TEXT,
    qty_ordered INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    extra_month INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT 'new release',
    barcode TEXT NOT NULL DEFAULT '',
    order_ref TEXT NOT NULL DEFAULT '',
    unit_cost TEXT NOT NULL DEFAULT '',
    order_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    vendor TEXT NOT NULL,
    order_number TEXT NOT NULL DEFAULT '',
    total TEXT NOT NULL DEFAULT '',
    order_date TEXT,
    eta TEXT,
    ship_to TEXT NOT NULL DEFAULT 'store',
    tracking_number TEXT NOT NULL DEFAULT '',
    invoice_printed INTEGER NOT NULL DEFAULT 0,
    received INTEGER NOT NULL DEFAULT 0,
    received_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    order_header_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS releases_status ON releases (status)`,
  `CREATE INDEX IF NOT EXISTS releases_distributor ON releases (distributor)`,
];

const LATE_INDEXES = [
  `CREATE INDEX IF NOT EXISTS releases_kind ON releases (kind)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS releases_order_key ON releases (order_key) WHERE order_key IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS orders_received ON orders (received)`,
  `CREATE INDEX IF NOT EXISTS orders_vendor ON orders (vendor)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS orders_header_key ON orders (order_header_key) WHERE order_header_key IS NOT NULL`,
];

const ORDER_COLUMNS = [
  ["vendor", "ALTER TABLE orders ADD COLUMN vendor TEXT NOT NULL DEFAULT ''"],
  ["order_number", "ALTER TABLE orders ADD COLUMN order_number TEXT NOT NULL DEFAULT ''"],
  ["total", "ALTER TABLE orders ADD COLUMN total TEXT NOT NULL DEFAULT ''"],
  ["order_date", "ALTER TABLE orders ADD COLUMN order_date TEXT"],
  ["eta", "ALTER TABLE orders ADD COLUMN eta TEXT"],
  ["ship_to", "ALTER TABLE orders ADD COLUMN ship_to TEXT NOT NULL DEFAULT 'store'"],
  ["tracking_number", "ALTER TABLE orders ADD COLUMN tracking_number TEXT NOT NULL DEFAULT ''"],
  ["invoice_printed", "ALTER TABLE orders ADD COLUMN invoice_printed INTEGER NOT NULL DEFAULT 0"],
  ["received", "ALTER TABLE orders ADD COLUMN received INTEGER NOT NULL DEFAULT 0"],
  ["received_at", "ALTER TABLE orders ADD COLUMN received_at TEXT"],
  ["notes", "ALTER TABLE orders ADD COLUMN notes TEXT NOT NULL DEFAULT ''"],
  ["order_header_key", "ALTER TABLE orders ADD COLUMN order_header_key TEXT"],
  ["created_at", "ALTER TABLE orders ADD COLUMN created_at TEXT NOT NULL DEFAULT ''"],
  ["updated_at", "ALTER TABLE orders ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''"],
];

const SEED = [
  {
    id: "seed-cedar-salt",
    title: "Cedar & Salt",
    artist: "The Edmonds Hour",
    distributor: "Alliance",
    format: "LP",
    streetDate: "2026-10-14",
    eta: "",
    qtyOrdered: 5,
    status: "Watch",
    notes: "Customer request from Saturday. Hold one copy if it lands.",
    createdAt: "2026-09-26T17:10:00.000Z",
    updatedAt: "2026-09-28T18:40:00.000Z",
  },
  {
    id: "seed-signal-fire",
    title: "Signal Fire",
    artist: "Kite Club",
    distributor: "URP",
    format: "7\"",
    streetDate: "2026-10-21",
    eta: "",
    qtyOrdered: 6,
    status: "Ordered",
    notes: "Street date is firm. Poster should arrive with the shipment.",
    createdAt: "2026-09-27T16:05:00.000Z",
    updatedAt: "2026-09-29T15:20:00.000Z",
  },
  {
    id: "seed-night-bus",
    title: "Night Bus",
    artist: "Marble Sound",
    distributor: "URP",
    format: "CD",
    streetDate: "2026-10-07",
    eta: "2026-10-03",
    qtyOrdered: 3,
    status: "ETA / In transit",
    notes: "Distributor shows it on the truck. Check the Friday delivery.",
    createdAt: "2026-09-22T19:00:00.000Z",
    updatedAt: "2026-09-30T14:05:00.000Z",
  },
  {
    id: "seed-wetlands",
    title: "Wetlands",
    artist: "Low Tide",
    distributor: "Sub Pop",
    format: "LP",
    streetDate: "2026-09-18",
    eta: "",
    qtyOrdered: 2,
    status: "Received",
    notes: "Both copies accounted for. One has a small corner bend.",
    createdAt: "2026-09-12T18:30:00.000Z",
    updatedAt: "2026-09-30T16:45:00.000Z",
  },
  {
    id: "seed-yellow-line",
    title: "Yellow Line",
    artist: "Platform Kids",
    distributor: "Alliance",
    format: "Cassette",
    streetDate: "2026-09-01",
    eta: "",
    qtyOrdered: 4,
    status: "On shelf",
    notes: "",
    createdAt: "2026-08-28T17:15:00.000Z",
    updatedAt: "2026-09-20T21:10:00.000Z",
  },
];

let opening;

function isPostgresUrl(url) {
  return typeof url === "string" && /^postgres(ql)?:\/\//i.test(url);
}

function toPg(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

/** Sample copy that named where the New Releases bin sits. Never show it. */
const BIN_LOCATION_NOTE = "New arrivals bin, facing the front window.";

function visibleNotes(notes) {
  if (!notes || notes === BIN_LOCATION_NOTE) return "";
  return notes;
}

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    distributor: row.distributor,
    format: row.format,
    streetDate: row.street_date || "",
    eta: row.eta || "",
    orderDate: row.order_date || "",
    qtyOrdered: Number(row.qty_ordered) || 0,
    status: row.status,
    notes: visibleNotes(row.notes),
    extraMonth: Number(row.extra_month) === 1,
    kind: row.kind || DEFAULT_KIND,
    barcode: row.barcode || "",
    orderRef: row.order_ref || "",
    unitCost: row.unit_cost || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOrder(row) {
  if (!row) return null;
  return {
    id: row.id,
    vendor: row.vendor || "",
    orderNumber: row.order_number || "",
    total: row.total || "",
    orderDate: row.order_date || "",
    eta: row.eta || "",
    shipTo: row.ship_to === "home" ? "home" : "store",
    trackingNumber: row.tracking_number || "",
    invoicePrinted: Number(row.invoice_printed) === 1,
    received: Number(row.received) === 1,
    receivedAt: row.received_at || "",
    notes: row.notes || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLinkedTitle(row) {
  const release = mapRow(row);
  if (!release) return null;
  return {
    id: release.id,
    title: release.title,
    artist: release.artist,
    distributor: release.distributor,
    format: release.format,
    qtyOrdered: release.qtyOrdered,
    status: release.status,
    kind: release.kind,
    orderRef: release.orderRef,
    barcode: release.barcode,
  };
}

async function connect() {
  const url = process.env.DATABASE_URL;
  if (isPostgresUrl(url)) {
    const local = /localhost|127\.0\.0\.1/.test(url);
    const needsSsl = /sslmode=require/i.test(url) && !local;
    const pool = new Pool({
      connectionString: url,
      max: 5,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
    return { kind: "postgres", pool };
  }

  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch (error) {
    throw new Error(
      "SQLite needs Node.js 22.13 or newer. Set DATABASE_URL to use Postgres instead. " +
        error.message,
    );
  }

  const file = process.env.SQLITE_PATH || path.join(process.cwd(), "data", "tnt.sqlite");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 3000;");
  return { kind: "sqlite", db, file };
}

function sqliteQuery(db) {
  return {
    async get(sql, params = []) {
      return db.prepare(sql).get(...params) || null;
    },
    async all(sql, params = []) {
      return db.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      db.prepare(sql).run(...params);
    },
  };
}

function pgQuery(client) {
  return {
    async get(sql, params = []) {
      const result = await client.query(toPg(sql), params);
      return result.rows[0] || null;
    },
    async all(sql, params = []) {
      const result = await client.query(toPg(sql), params);
      return result.rows;
    },
    async run(sql, params = []) {
      await client.query(toPg(sql), params);
    },
  };
}

async function withDb(fn) {
  const backend = await getBackend();
  if (backend.kind === "sqlite") return fn(sqliteQuery(backend.db), backend);
  const client = await backend.pool.connect();
  try {
    return await fn(pgQuery(client), backend);
  } finally {
    client.release();
  }
}

function isDuplicateColumn(error) {
  if (!error) return false;
  if (error.code === "42701") return true;
  const message = String(error.message || "").toLowerCase();
  return message.includes("duplicate column") || message.includes("already exists");
}

async function hasColumn(backend, table, column) {
  if (backend.kind === "sqlite") {
    const rows = backend.db.prepare(`PRAGMA table_info(${table})`).all();
    return rows.some((row) => row.name === column);
  }
  const result = await backend.pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
    [table, column],
  );
  return result.rows.length > 0;
}

async function execSql(backend, sql) {
  if (backend.kind === "sqlite") {
    backend.db.exec(sql);
    return;
  }
  await backend.pool.query(sql);
}

async function ensureColumn(backend, table, column, alterSql) {
  if (await hasColumn(backend, table, column)) return;
  try {
    await execSql(backend, alterSql);
  } catch (error) {
    if (!isDuplicateColumn(error)) throw error;
  }
}

async function migrate(backend) {
  for (const statement of SCHEMA) {
    await execSql(backend, statement);
  }
  // Additive only. Never rewrite status, and never invent an order date.
  await ensureColumn(backend, "releases", "order_date", "ALTER TABLE releases ADD COLUMN order_date TEXT");
  await ensureColumn(
    backend,
    "releases",
    "extra_month",
    "ALTER TABLE releases ADD COLUMN extra_month INTEGER NOT NULL DEFAULT 0",
  );
  await ensureColumn(
    backend,
    "releases",
    "kind",
    "ALTER TABLE releases ADD COLUMN kind TEXT NOT NULL DEFAULT 'new release'",
  );
  await ensureColumn(
    backend,
    "releases",
    "barcode",
    "ALTER TABLE releases ADD COLUMN barcode TEXT NOT NULL DEFAULT ''",
  );
  await ensureColumn(
    backend,
    "releases",
    "order_ref",
    "ALTER TABLE releases ADD COLUMN order_ref TEXT NOT NULL DEFAULT ''",
  );
  await ensureColumn(
    backend,
    "releases",
    "unit_cost",
    "ALTER TABLE releases ADD COLUMN unit_cost TEXT NOT NULL DEFAULT ''",
  );
  await ensureColumn(backend, "releases", "order_key", "ALTER TABLE releases ADD COLUMN order_key TEXT");
  for (const [column, alterSql] of ORDER_COLUMNS) {
    await ensureColumn(backend, "orders", column, alterSql);
  }
  for (const statement of LATE_INDEXES) {
    await execSql(backend, statement);
  }
}

function storedOrderKey(item) {
  return orderKey(item) || null;
}

function insertParams(item, now) {
  return [
    item.id,
    item.title,
    item.artist,
    item.distributor,
    item.format,
    item.streetDate || null,
    item.eta || null,
    item.orderDate || null,
    item.qtyOrdered,
    item.status,
    item.notes || "",
    item.extraMonth ? 1 : 0,
    item.kind || DEFAULT_KIND,
    item.barcode || "",
    item.orderRef || "",
    item.unitCost || "",
    storedOrderKey(item),
    item.createdAt || now,
    item.updatedAt || now,
  ];
}

const INSERT_SQL = `INSERT INTO releases (
  id, title, artist, distributor, format, street_date, eta, order_date, qty_ordered, status, notes, extra_month,
  kind, barcode, order_ref, unit_cost, order_key, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (id) DO NOTHING`;

function isDriverOrderKeyConflict(error) {
  if (!error) return false;
  if (error.constraint === "releases_order_key") return true;
  return String(error.message || "").includes("releases.order_key");
}

async function writeRow(fn) {
  try {
    await fn();
  } catch (error) {
    if (!isDriverOrderKeyConflict(error)) throw error;
    const conflict = new Error("An order with this distributor, reference, and barcode or title already exists.");
    conflict.code = "ORDER_KEY_CONFLICT";
    throw conflict;
  }
}

async function queryFor(backend) {
  if (backend.kind === "sqlite") return sqliteQuery(backend.db);
  const client = await backend.pool.connect();
  return { client, q: pgQuery(client) };
}

async function seed(backend) {
  const handle = await queryFor(backend);
  const q = handle.q || handle;
  try {
    const existing = await q.get("SELECT value FROM app_meta WHERE key = ?", ["seeded"]);
    if (existing) return;
    const now = new Date().toISOString();
    for (const item of SEED) {
      await q.run(INSERT_SQL, insertParams(item, now));
    }
    await q.run(
      "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING",
      ["seeded", now],
    );
  } finally {
    if (handle.client) handle.client.release();
  }
}

async function openBackend() {
  const backend = await connect();
  await migrate(backend);
  await seed(backend);
  return backend;
}

export async function getBackend() {
  if (!opening) {
    opening = openBackend().catch((error) => {
      opening = undefined;
      throw error;
    });
  }
  return opening;
}

export async function healthcheck() {
  const backend = await getBackend();
  await withDb(async (q) => {
    await q.get("SELECT 1 AS ok", []);
  });
  return { db: backend.kind };
}

const ORDER_SQL = `ORDER BY CASE status
  WHEN 'Watch' THEN 1
  WHEN 'In cart' THEN 2
  WHEN 'Ordered' THEN 3
  WHEN 'ETA / In transit' THEN 4
  WHEN 'Received' THEN 5
  WHEN 'On shelf' THEN 6
  WHEN 'Advertised' THEN 7
  WHEN 'Advertise' THEN 7
  ELSE 9 END,
  CASE WHEN street_date IS NULL OR street_date = '' THEN 1 ELSE 0 END,
  street_date,
  artist,
  title`;

export async function listReleases({ status, distributor, ready, kind, onOrder } = {}) {
  const where = [];
  const params = [];
  if (onOrder) {
    where.push(`status IN (${ON_ORDER_STATUSES.map(() => "?").join(", ")})`);
    params.push(...ON_ORDER_STATUSES);
  } else if (ready) {
    where.push(`status IN (${READY_STATUSES.map(() => "?").join(", ")})`);
    params.push(...READY_STATUSES);
  } else if (status) {
    const matches = storedStatusesFor(status);
    if (matches) {
      where.push(`status IN (${matches.map(() => "?").join(", ")})`);
      params.push(...matches);
    }
  }
  if (distributor) {
    where.push("distributor = ?");
    params.push(distributor);
  }
  // Default readers, including Vinyl Scout, stay on new releases.
  // onOrder with no kind returns new releases and reorders that are still open.
  if (kind === "all") {
    // Both kinds.
  } else if (kind) {
    where.push("kind = ?");
    params.push(kind);
  } else if (!onOrder) {
    where.push("kind = ?");
    params.push(DEFAULT_KIND);
  }
  const sql = `SELECT * FROM releases ${where.length ? `WHERE ${where.join(" AND ")} ` : ""}${ORDER_SQL}`;
  const rows = await withDb(async (q) => q.all(sql, params));
  return rows.map(mapRow);
}

export async function getRelease(id) {
  const row = await withDb(async (q) => q.get("SELECT * FROM releases WHERE id = ?", [id]));
  return mapRow(row);
}

export async function createRelease(input) {
  const now = new Date().toISOString();
  const id = randomUUID();
  const orderDate = applyOrderDate(null, input);
  const row = { ...input, id, orderDate, createdAt: now, updatedAt: now };
  await writeRow(() => withDb(async (q) => {
    await q.run(
      `INSERT INTO releases (
        id, title, artist, distributor, format, street_date, eta, order_date, qty_ordered, status, notes, extra_month,
        kind, barcode, order_ref, unit_cost, order_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams(row, now),
    );
  }));
  return getRelease(id);
}

export async function updateRelease(id, patch) {
  const current = await getRelease(id);
  if (!current) return null;
  const next = {
    ...current,
    ...patch,
    orderDate: applyOrderDate(current, patch),
    updatedAt: new Date().toISOString(),
  };
  await writeRow(() => withDb(async (q) => {
    await q.run(
      `UPDATE releases SET
        title = ?, artist = ?, distributor = ?, format = ?, street_date = ?, eta = ?,
        order_date = ?, qty_ordered = ?, status = ?, notes = ?, extra_month = ?,
        kind = ?, barcode = ?, order_ref = ?, unit_cost = ?, order_key = ?, updated_at = ?
      WHERE id = ?`,
      [
        next.title,
        next.artist,
        next.distributor,
        next.format,
        next.streetDate || null,
        next.eta || null,
        next.orderDate || null,
        next.qtyOrdered,
        next.status,
        next.notes || "",
        next.extraMonth ? 1 : 0,
        next.kind || DEFAULT_KIND,
        next.barcode || "",
        next.orderRef || "",
        next.unitCost || "",
        storedOrderKey(next),
        next.updatedAt,
        id,
      ],
    );
  }));
  return getRelease(id);
}

async function releaseByOrderKey(key) {
  if (!key) return null;
  const row = await withDb(async (q) => q.get("SELECT * FROM releases WHERE order_key = ?", [key]));
  return mapRow(row);
}

/**
 * Match a distributor line. Barcode identity wins.
 * A title match is only the row that was saved without a barcode, so a later
 * sync can attach the UPC without inventing a second line.
 */
export async function findOrderRow({ distributor, orderRef, barcode, title } = {}) {
  if (barcode) {
    const byBarcode = await releaseByOrderKey(orderKey({ distributor, orderRef, barcode, title }));
    if (byBarcode) return byBarcode;
  }
  if (!title) return null;
  const byTitle = await releaseByOrderKey(orderKey({ distributor, orderRef, barcode: "", title }));
  if (!byTitle || byTitle.barcode) return null;
  return byTitle;
}

export async function deleteRelease(id) {
  const current = await getRelease(id);
  if (!current) return false;
  await withDb(async (q) => {
    await q.run("DELETE FROM releases WHERE id = ?", [id]);
  });
  return true;
}

function storedOrderHeaderKey(item) {
  return orderHeaderKey(item) || null;
}

function applyReceivedAt(current, patch, now) {
  if (!Object.prototype.hasOwnProperty.call(patch, "received")) {
    return current?.receivedAt || "";
  }
  if (patch.received) {
    if (current?.received && current.receivedAt) return current.receivedAt;
    return now;
  }
  return "";
}

function isDriverOrderHeaderConflict(error) {
  if (!error) return false;
  if (error.constraint === "orders_header_key") return true;
  const message = String(error.message || "");
  return message.includes("orders_header_key") || message.includes("orders.order_header_key");
}

async function writeOrder(fn) {
  try {
    await fn();
  } catch (error) {
    if (!isDriverOrderHeaderConflict(error)) throw error;
    const conflict = new Error("An order with this vendor and order number already exists.");
    conflict.code = "ORDER_HEADER_CONFLICT";
    throw conflict;
  }
}

async function linkedTitlesFor(order, releases) {
  const rows = releases || await withDb(async (q) => q.all("SELECT * FROM releases"));
  return rows
    .map(mapLinkedTitle)
    .filter((release) => titlesMatchOrder(release, order))
    .sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
}

function withLinkedTitles(order, titles) {
  return {
    ...order,
    linkedCount: titles.length,
    linkedTitles: titles,
  };
}

const ORDER_LIST_SQL = `ORDER BY received ASC,
  CASE WHEN eta IS NULL OR eta = '' THEN 1 ELSE 0 END,
  eta,
  CASE WHEN order_date IS NULL OR order_date = '' THEN 1 ELSE 0 END,
  order_date DESC,
  vendor,
  order_number`;

export async function listOrders() {
  const { orders, releases } = await withDb(async (q) => ({
    orders: await q.all(`SELECT * FROM orders ${ORDER_LIST_SQL}`),
    releases: await q.all("SELECT * FROM releases"),
  }));
  const mappedReleases = releases.map(mapRow);
  return orders.map((row) => {
    const order = mapOrder(row);
    const titles = mappedReleases
      .filter((release) => titlesMatchOrder(release, order))
      .map((release) => ({
        id: release.id,
        title: release.title,
        artist: release.artist,
        distributor: release.distributor,
        format: release.format,
        qtyOrdered: release.qtyOrdered,
        status: release.status,
        kind: release.kind,
        orderRef: release.orderRef,
        barcode: release.barcode,
      }))
      .sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
    return withLinkedTitles(order, titles);
  });
}

export async function getOrder(id) {
  const row = await withDb(async (q) => q.get("SELECT * FROM orders WHERE id = ?", [id]));
  const order = mapOrder(row);
  if (!order) return null;
  return withLinkedTitles(order, await linkedTitlesFor(order));
}

export async function createOrder(input) {
  const now = new Date().toISOString();
  const id = randomUUID();
  const received = Boolean(input.received);
  const row = {
    ...input,
    id,
    shipTo: input.shipTo === "home" ? "home" : "store",
    invoicePrinted: Boolean(input.invoicePrinted),
    received,
    receivedAt: received ? now : "",
    createdAt: now,
    updatedAt: now,
  };
  await writeOrder(() => withDb(async (q) => {
    await q.run(
      `INSERT INTO orders (
        id, vendor, order_number, total, order_date, eta, ship_to, tracking_number,
        invoice_printed, received, received_at, notes, order_header_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.vendor,
        row.orderNumber || "",
        row.total || "",
        row.orderDate || null,
        row.eta || null,
        row.shipTo,
        row.trackingNumber || "",
        row.invoicePrinted ? 1 : 0,
        row.received ? 1 : 0,
        row.receivedAt || null,
        row.notes || "",
        storedOrderHeaderKey(row),
        row.createdAt,
        row.updatedAt,
      ],
    );
  }));
  return getOrder(id);
}

export async function updateOrder(id, patch) {
  const current = await getOrder(id);
  if (!current) return null;
  const now = new Date().toISOString();
  const next = {
    ...current,
    ...patch,
    shipTo: (patch.shipTo === undefined ? current.shipTo : patch.shipTo) === "home" ? "home" : "store",
    invoicePrinted: patch.invoicePrinted === undefined ? current.invoicePrinted : Boolean(patch.invoicePrinted),
    received: patch.received === undefined ? current.received : Boolean(patch.received),
    receivedAt: applyReceivedAt(current, patch, now),
    updatedAt: now,
  };
  await writeOrder(() => withDb(async (q) => {
    await q.run(
      `UPDATE orders SET
        vendor = ?, order_number = ?, total = ?, order_date = ?, eta = ?, ship_to = ?,
        tracking_number = ?, invoice_printed = ?, received = ?, received_at = ?, notes = ?,
        order_header_key = ?, updated_at = ?
      WHERE id = ?`,
      [
        next.vendor,
        next.orderNumber || "",
        next.total || "",
        next.orderDate || null,
        next.eta || null,
        next.shipTo,
        next.trackingNumber || "",
        next.invoicePrinted ? 1 : 0,
        next.received ? 1 : 0,
        next.receivedAt || null,
        next.notes || "",
        storedOrderHeaderKey(next),
        next.updatedAt,
        id,
      ],
    );
  }));
  return getOrder(id);
}

export function resetBackendForTests() {
  opening = undefined;
}
