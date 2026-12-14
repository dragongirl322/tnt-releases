/**
 * Identity for a distributor order line.
 * A barcode wins when the row has one. Otherwise the title, compared without case.
 * Rows with no order reference are not part of the key.
 */
export function orderKey({ distributor, orderRef, barcode, title } = {}) {
  const dist = String(distributor || "").trim();
  const ref = String(orderRef || "").trim();
  if (!dist || !ref) return "";
  const code = String(barcode || "").trim();
  if (code) return `${dist}\n${ref}\nupc:${code}`;
  const name = String(title || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!name) return "";
  return `${dist}\n${ref}\ntitle:${name}`;
}
