import { createRelease, findOrderRow, updateRelease } from "./db.js";
import { parseRelease } from "./validate.js";

const MAX_ORDERS = 200;

function aliasFields(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const next = { ...body };
  if (next.orderRef == null && next.orderReference != null) next.orderRef = next.orderReference;
  if (next.barcode == null && next.upc != null) next.barcode = next.upc;
  return next;
}

export function syncItems(body) {
  if (Array.isArray(body)) return { ok: true, batch: true, orders: body };
  if (body && typeof body === "object" && Array.isArray(body.orders)) {
    return { ok: true, batch: true, orders: body.orders };
  }
  if (body && typeof body === "object") return { ok: true, batch: false, orders: [body] };
  return { ok: false, error: "Expected a JSON object." };
}

function createDefaults(body) {
  const next = { ...body };
  if (next.kind == null || next.kind === "") next.kind = "reorder";
  if (next.format == null || next.format === "") next.format = "LP";
  if (next.status == null || next.status === "") next.status = "Ordered";
  if (next.notes == null) next.notes = "";
  if (next.streetDate == null) next.streetDate = "";
  if (next.eta == null) next.eta = "";
  if (next.barcode == null) next.barcode = "";
  if (next.unitCost == null) next.unitCost = "";
  return next;
}

function conflictResult(error) {
  return { ok: false, status: 409, error: error.message };
}

/**
 * Create or update one distributor line.
 * The key is distributor + order reference + barcode, or title when the line has no barcode.
 * Omitted kind on create files the row as a reorder so it stays off the New releases board.
 * Omitted fields on update leave the saved row alone, including a status the floor already moved.
 */
export async function upsertOrder(raw) {
  const body = aliasFields(raw);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Expected a JSON object." };
  }

  const identity = parseRelease({
    distributor: body.distributor,
    orderRef: body.orderRef ?? "",
    barcode: body.barcode ?? "",
    title: "Order line",
    artist: "Order line",
    format: "LP",
    qtyOrdered: 0,
    status: "Watch",
    notes: "",
  });
  if (!identity.ok) return identity;
  if (!identity.value.orderRef) return { ok: false, error: "Order reference is required." };

  const existing = await findOrderRow({
    distributor: identity.value.distributor,
    orderRef: identity.value.orderRef,
    barcode: identity.value.barcode,
    title: body.title,
  });

  if (existing) {
    const parsed = parseRelease(body, { partial: true });
    if (!parsed.ok) return parsed;
    try {
      const release = await updateRelease(existing.id, parsed.value);
      return { ok: true, action: "updated", release };
    } catch (error) {
      if (error.code === "ORDER_KEY_CONFLICT") return conflictResult(error);
      throw error;
    }
  }

  const parsed = parseRelease(createDefaults(body));
  if (!parsed.ok) return parsed;
  if (!parsed.value.orderRef) return { ok: false, error: "Order reference is required." };
  try {
    const release = await createRelease(parsed.value);
    return { ok: true, action: "created", release };
  } catch (error) {
    if (error.code !== "ORDER_KEY_CONFLICT") throw error;
    const again = await findOrderRow(parsed.value);
    if (!again) return conflictResult(error);
    try {
      const release = await updateRelease(again.id, parsed.value);
      return { ok: true, action: "updated", release };
    } catch (retryError) {
      if (retryError.code === "ORDER_KEY_CONFLICT") return conflictResult(retryError);
      throw retryError;
    }
  }
}

export async function syncOrders(body) {
  const split = syncItems(body);
  if (!split.ok) return split;
  if (split.orders.length === 0) return { ok: false, error: "No orders to sync." };
  if (split.orders.length > MAX_ORDERS) {
    return { ok: false, error: `Send at most ${MAX_ORDERS} orders at a time.` };
  }
  const results = [];
  for (const item of split.orders) {
    results.push(await upsertOrder(item));
  }
  return { ok: true, batch: split.batch, results };
}
