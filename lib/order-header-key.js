/**
 * Identity for a whole distributor order.
 * Blank order numbers are not unique, so several drafts can sit without a PO.
 * Vendor and order number are compared without case or surrounding space.
 */
export function orderHeaderKey({ vendor, orderNumber } = {}) {
  const name = String(vendor || "").trim().toLowerCase().replace(/\s+/g, " ");
  const number = String(orderNumber || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!name || !number) return "";
  return `${name}\n${number}`;
}

/** Same match used to list titles that belong to a whole order. */
export function titlesMatchOrder(release, order) {
  const vendor = String(order?.vendor || "").trim().toLowerCase();
  const number = String(order?.orderNumber || "").trim().toLowerCase();
  if (!vendor || !number) return false;
  const distributor = String(release?.distributor || "").trim().toLowerCase();
  const ref = String(release?.orderRef || "").trim().toLowerCase();
  return Boolean(distributor && ref && distributor === vendor && ref === number);
}
