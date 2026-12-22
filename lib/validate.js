import { ACCEPTED_STATUSES, DISTRIBUTORS, canonicalKind } from "./constants.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function isIsoDate(value) {
  if (!DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function optionalDate(value, label) {
  const text = cleanString(value);
  if (!text) return { ok: true, value: "" };
  if (!isIsoDate(text)) return { ok: false, error: `${label} must be a real date (YYYY-MM-DD).` };
  return { ok: true, value: text };
}

function parseKind(input) {
  if (input === undefined || input === null || cleanString(input) === "") {
    return { ok: true, value: "new release" };
  }
  const kind = canonicalKind(input);
  if (!kind) return { ok: false, error: "Kind must be new release or reorder." };
  return { ok: true, value: kind };
}

function parseBarcode(input) {
  if (input === undefined || input === null || cleanString(input) === "") {
    return { ok: true, value: "" };
  }
  const digits = String(input).replace(/[\s-]/g, "");
  if (!/^\d{8,14}$/.test(digits)) {
    return { ok: false, error: "Barcode must be 8 to 14 digits." };
  }
  return { ok: true, value: digits };
}

function parseOrderRef(input) {
  const text = input === undefined || input === null ? "" : cleanString(input);
  if (text.length > 80) return { ok: false, error: "Order reference must be 80 characters or fewer." };
  return { ok: true, value: text };
}

function parseMoney(input, { label, max, maxLabel }) {
  if (input === undefined || input === null || cleanString(String(input)) === "") {
    return { ok: true, value: "" };
  }
  const text = String(input).trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { ok: false, error: `${label} must be a dollar amount like 8.45.` };
  }
  const amount = Number(text);
  if (amount > max) return { ok: false, error: `${label} must be ${maxLabel} or less.` };
  return { ok: true, value: amount.toFixed(2) };
}

function parseUnitCost(input) {
  return parseMoney(input, { label: "Unit cost", max: 9999.99, maxLabel: "9999.99" });
}

function parseOrderTotal(input) {
  return parseMoney(input, { label: "Total", max: 999999.99, maxLabel: "999999.99" });
}

function parseFlag(input, label) {
  if (input === true || input === 1 || input === "1") return { ok: true, value: true };
  if (input === false || input === 0 || input === "0") return { ok: true, value: false };
  return { ok: false, error: `${label} must be true or false.` };
}

function parseShipTo(input) {
  if (input === undefined || input === null || cleanString(input) === "") {
    return { ok: true, value: "store" };
  }
  const text = cleanString(input).toLowerCase();
  if (text === "home" || text === "store") return { ok: true, value: text };
  return { ok: false, error: "Ship to must be home or store." };
}

/**
 * Validate a create or patch body.
 * Partial patches may include any subset of fields.
 */
export function parseRelease(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Expected a JSON object." };
  }

  const value = {};
  const errors = [];
  let seen = 0;

  const take = (key, read) => {
    if (body[key] === undefined) {
      if (!partial) {
        const result = read(undefined);
        if (!result.ok) errors.push(result.error);
        else value[key] = result.value;
      }
      return;
    }
    seen += 1;
    const result = read(body[key]);
    if (!result.ok) errors.push(result.error);
    else value[key] = result.value;
  };

  take("title", (input) => {
    const text = cleanString(input);
    if (!text) return { ok: false, error: "Title is required." };
    if (text.length > 160) return { ok: false, error: "Title must be 160 characters or fewer." };
    return { ok: true, value: text };
  });

  take("artist", (input) => {
    const text = cleanString(input);
    if (!text) return { ok: false, error: "Artist is required." };
    if (text.length > 160) return { ok: false, error: "Artist must be 160 characters or fewer." };
    return { ok: true, value: text };
  });

  take("distributor", (input) => {
    const text = cleanString(input);
    if (!DISTRIBUTORS.includes(text)) {
      return { ok: false, error: "Distributor must be Alliance, URP, or Sub Pop." };
    }
    return { ok: true, value: text };
  });

  take("format", (input) => {
    const text = cleanString(input);
    if (!text) return { ok: false, error: "Format is required." };
    if (text.length > 40) return { ok: false, error: "Format must be 40 characters or fewer." };
    return { ok: true, value: text };
  });

  take("streetDate", (input) => optionalDate(input, "Street date"));
  take("eta", (input) => optionalDate(input, "ETA"));

  if (body.orderDate !== undefined) {
    seen += 1;
    const result = optionalDate(body.orderDate, "Order date");
    if (!result.ok) errors.push(result.error);
    else value.orderDate = result.value;
  }

  take("qtyOrdered", (input) => {
    if (input === undefined || input === "" || input === null) {
      return partial ? { ok: true, value: 0 } : { ok: false, error: "Qty ordered is required." };
    }
    const qty = Number(input);
    if (!Number.isInteger(qty) || qty < 0 || qty > 999) {
      return { ok: false, error: "Qty ordered must be a whole number from 0 to 999." };
    }
    return { ok: true, value: qty };
  });

  take("status", (input) => {
    const text = cleanString(input);
    if (!ACCEPTED_STATUSES.includes(text)) {
      return { ok: false, error: "Status must be one of the floor stages." };
    }
    return { ok: true, value: text };
  });

  if (body.extraMonth !== undefined) {
    seen += 1;
    if (typeof body.extraMonth !== "boolean") {
      errors.push("Extra month must be true or false.");
    } else {
      value.extraMonth = body.extraMonth;
    }
  }

  take("notes", (input) => {
    const text = input === undefined || input === null ? "" : cleanString(input);
    if (text.length > 2000) return { ok: false, error: "Notes must be 2000 characters or fewer." };
    return { ok: true, value: text };
  });

  take("kind", parseKind);
  take("barcode", parseBarcode);
  take("orderRef", parseOrderRef);
  take("unitCost", parseUnitCost);

  if (partial && seen === 0) {
    return { ok: false, error: "No changes to save." };
  }
  if (errors.length) return { ok: false, error: errors[0] };
  return { ok: true, value };
}

export function isReleaseId(id) {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
}

export function isOrderId(id) {
  return isReleaseId(id);
}

/**
 * Validate a whole-order create or patch.
 * receivedAt is set by the server when received is toggled.
 */
export function parseOrder(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Expected a JSON object." };
  }

  const value = {};
  const errors = [];
  let seen = 0;

  const take = (key, read) => {
    if (body[key] === undefined) {
      if (!partial) {
        const result = read(undefined);
        if (!result.ok) errors.push(result.error);
        else value[key] = result.value;
      }
      return;
    }
    seen += 1;
    const result = read(body[key]);
    if (!result.ok) errors.push(result.error);
    else value[key] = result.value;
  };

  take("vendor", (input) => {
    const text = cleanString(input);
    if (!text) return { ok: false, error: "Vendor is required." };
    if (text.length > 80) return { ok: false, error: "Vendor must be 80 characters or fewer." };
    return { ok: true, value: text };
  });

  take("orderNumber", (input) => {
    const text = input === undefined || input === null ? "" : cleanString(input);
    if (text.length > 80) return { ok: false, error: "Order number must be 80 characters or fewer." };
    return { ok: true, value: text };
  });

  take("total", parseOrderTotal);
  take("orderDate", (input) => optionalDate(input, "Order date"));
  take("eta", (input) => optionalDate(input, "ETA"));
  take("shipTo", parseShipTo);

  take("trackingNumber", (input) => {
    const text = input === undefined || input === null ? "" : cleanString(input);
    if (text.length > 80) return { ok: false, error: "Tracking number must be 80 characters or fewer." };
    return { ok: true, value: text };
  });

  take("invoicePrinted", (input) => {
    if (input === undefined || input === null || input === "") return { ok: true, value: false };
    return parseFlag(input, "Invoice printed");
  });

  take("received", (input) => {
    if (input === undefined || input === null || input === "") return { ok: true, value: false };
    return parseFlag(input, "Order received");
  });

  take("notes", (input) => {
    const text = input === undefined || input === null ? "" : cleanString(input);
    if (text.length > 2000) return { ok: false, error: "Notes must be 2000 characters or fewer." };
    return { ok: true, value: text };
  });

  if (partial && seen === 0) {
    return { ok: false, error: "No changes to save." };
  }
  if (errors.length) return { ok: false, error: errors[0] };
  return { ok: true, value };
}
