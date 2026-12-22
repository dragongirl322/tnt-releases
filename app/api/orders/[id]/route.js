import { getOrder, updateOrder } from "../../../../lib/db.js";
import { json, readJson, requireFloor } from "../../../../lib/http.js";
import { isOrderId, parseOrder } from "../../../../lib/validate.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  const denied = await requireFloor(request);
  if (denied) return denied;

  const { id } = await context.params;
  if (!isOrderId(id)) return json({ error: "Order not found." }, 404);

  try {
    const order = await getOrder(id);
    if (!order) return json({ error: "Order not found." }, 404);
    return json({ order });
  } catch (error) {
    console.error(error);
    return json({ error: "Database unavailable" }, 503);
  }
}

export async function PATCH(request, context) {
  const denied = await requireFloor(request);
  if (denied) return denied;

  const { id } = await context.params;
  if (!isOrderId(id)) return json({ error: "Order not found." }, 404);

  const parsed = parseOrder(await readJson(request), { partial: true });
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  try {
    const order = await updateOrder(id, parsed.value);
    if (!order) return json({ error: "Order not found." }, 404);
    return json({ order });
  } catch (error) {
    if (error.code === "ORDER_HEADER_CONFLICT") return json({ error: error.message }, 409);
    console.error(error);
    return json({ error: "Database unavailable" }, 503);
  }
}
