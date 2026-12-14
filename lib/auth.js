import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "tnt_floor";

const attempts = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

export function storePin() {
  return (process.env.STORE_PIN || "").trim();
}

export function pinConfigured() {
  return storePin().length > 0;
}

export function sessionToken() {
  return createHmac("sha256", storePin()).update("tnt-releases-floor-v1").digest("hex");
}

export function isAuthed(cookieValue) {
  if (!pinConfigured()) return true;
  const expected = sessionToken();
  const got = String(cookieValue || "");
  if (got.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

export function checkPin(pin, ip = "local") {
  const now = Date.now();
  const record = attempts.get(ip) || { count: 0, reset: now + WINDOW_MS };
  if (now > record.reset) {
    record.count = 0;
    record.reset = now + WINDOW_MS;
  }
  if (record.count >= MAX_ATTEMPTS) {
    attempts.set(ip, record);
    return { ok: false, limited: true };
  }

  const expected = storePin();
  const given = String(pin ?? "").trim();
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  const match = a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
  if (!match) {
    record.count += 1;
    attempts.set(ip, record);
    return { ok: false, limited: false };
  }
  attempts.delete(ip);
  return { ok: true, limited: false };
}

export function cookieSecure(request) {
  if (process.env.COOKIE_SECURE === "1") return true;
  if (process.env.COOKIE_SECURE === "0") return false;
  const proto = request?.headers?.get?.("x-forwarded-proto") || "";
  return proto.split(",")[0].trim() === "https";
}

export function resetPinAttempts() {
  attempts.clear();
}

const syncAttempts = new Map();

export function syncToken() {
  return (process.env.SYNC_TOKEN || "").trim();
}

export function syncConfigured() {
  return syncToken().length > 0;
}

function presentedSyncToken(value) {
  const text = String(value ?? "").trim();
  if (/^bearer\s+/i.test(text)) return text.replace(/^bearer\s+/i, "").trim();
  return text;
}

export function syncTokensMatch(given) {
  const expected = syncToken();
  const token = presentedSyncToken(given);
  if (!expected || !token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Weekly order sync uses SYNC_TOKEN, not the store PIN.
 * A wrong token shares the same 8-tries / 10-minutes pause, counted apart from PIN tries.
 */
export function decideSyncAccess({ token = "", ip = "local" } = {}) {
  if (!syncConfigured()) {
    return { ok: false, status: 503, error: "Order sync is not configured." };
  }
  const now = Date.now();
  const record = syncAttempts.get(ip) || { count: 0, reset: now + WINDOW_MS };
  if (now > record.reset) {
    record.count = 0;
    record.reset = now + WINDOW_MS;
  }
  if (record.count >= MAX_ATTEMPTS) {
    syncAttempts.set(ip, record);
    return { ok: false, status: 429, error: "Too many tries. Wait a few minutes and try again." };
  }
  if (!syncTokensMatch(token)) {
    record.count += 1;
    syncAttempts.set(ip, record);
    return { ok: false, status: 401, error: "Sync token was not accepted." };
  }
  syncAttempts.delete(ip);
  return { ok: true };
}

export function resetSyncAttempts() {
  syncAttempts.clear();
}

/**
 * Floor routes are open when no PIN is set.
 * Otherwise a valid session cookie or a matching X-Store-Pin header is enough.
 * A wrong header counts toward the same try limit as the login form.
 * A missing header does not.
 */
export function decideFloorAccess({ cookieOk = false, headerPin = "", ip = "local" } = {}) {
  if (!pinConfigured()) return { ok: true };
  if (cookieOk) return { ok: true };
  const header = headerPin == null ? "" : String(headerPin).trim();
  if (!header) return { ok: false, status: 401, error: "Enter the store PIN." };
  const result = checkPin(header, ip);
  if (result.ok) return { ok: true };
  if (result.limited) {
    return { ok: false, status: 429, error: "Too many tries. Wait a few minutes and try again." };
  }
  return { ok: false, status: 401, error: "Enter the store PIN." };
}
