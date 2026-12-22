import { createOrder, listOrders } from "../../../lib/db.js";
import { json, readJson, requireFloor } from "../../../lib/http.js";
import { parseOrder } from "../../../lib/validate.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const denied = await requireFloor(request);
  if (denied) return denied;

  try {
    const orders = await listOrders();
    return json({ orders });
  } catch (error) {
    console.error(error);
    return json({ error: "Database unavailable" }, 503);
  }
}

export async function POST(request) {
  const denied = await requireFloor(request);
  if (denied) return denied;

  const parsed = parseOrder(await readJson(request));
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  try {
    const order = await createOrder(parsed.value);
    return json({ order }, 201);
  } catch (error) {
    if (error.code === "ORDER_HEADER_CONFLICT") return json({ error: error.message }, 409);
    console.error(error);
    return json({ error: "Database unavailable" }, 503);
  }
}
