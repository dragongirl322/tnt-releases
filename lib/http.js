import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { decideFloorAccess, decideSyncAccess, isAuthed, pinConfigured, SESSION_COOKIE } from "./auth.js";

export function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function requireFloor(request) {
  if (!pinConfigured()) return null;
  const jar = await cookies();
  const decision = decideFloorAccess({
    cookieOk: isAuthed(jar.get(SESSION_COOKIE)?.value),
    headerPin: request?.headers?.get?.("x-store-pin") ?? "",
    ip: request ? clientIp(request) : "local",
  });
  if (decision.ok) return null;
  return json({ error: decision.error }, decision.status);
}

export function syncTokenFrom(request) {
  const authorization = request?.headers?.get?.("authorization") || "";
  if (authorization.trim()) return authorization;
  return request?.headers?.get?.("x-sync-token") || "";
}

export function requireSync(request) {
  const decision = decideSyncAccess({
    token: syncTokenFrom(request),
    ip: request ? clientIp(request) : "local",
  });
  if (decision.ok) return null;
  return json({ error: decision.error }, decision.status);
}

export function clientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  return forwarded.split(",")[0].trim() || "local";
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
