import { syncOrders } from "../../../../lib/sync.js";
import { json, readJson, requireSync } from "../../../../lib/http.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  const denied = requireSync(request);
  if (denied) return denied;

  try {
    const outcome = await syncOrders(await readJson(request));
    if (!outcome.ok) return json({ error: outcome.error }, 400);
    if (!outcome.batch) {
      const result = outcome.results[0];
      if (!result.ok) return json({ error: result.error }, result.status || 400);
      return json({ action: result.action, release: result.release }, result.action === "created" ? 201 : 200);
    }
    return json({
      results: outcome.results.map((result) => (
        result.ok
          ? { ok: true, action: result.action, release: result.release }
          : { ok: false, error: result.error }
      )),
    });
  } catch (error) {
    console.error(error);
    return json({ error: "Database unavailable" }, 503);
  }
}
