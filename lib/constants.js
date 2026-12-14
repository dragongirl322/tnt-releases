export const STAGES = [
  { id: "watch", label: "Watch", hint: "On the radar" },
  { id: "cart", label: "In cart", hint: "In the distributor cart" },
  { id: "ordered", label: "Ordered", hint: "PO placed" },
  { id: "transit", label: "ETA / In transit", hint: "On the way" },
  { id: "received", label: "Received", hint: "In the back" },
  { id: "shelf", label: "On shelf", hint: "Ready to advertise" },
  { id: "advertised", label: "Advertised", hint: "Already advertised" },
];

export const STATUSES = STAGES.map((stage) => stage.label);

/**
 * Final stage before this board called it Advertised.
 * Reads and writes still accept it. Rows are not rewritten.
 */
export const LEGACY_STATUS_LABELS = {
  Advertise: "Advertised",
};

export const ACCEPTED_STATUSES = [...STATUSES, ...Object.keys(LEGACY_STATUS_LABELS)];

/** On shelf is ready to advertise. Received is still in the back. */
export const READY_STATUSES = ["On shelf"];

export const DISTRIBUTORS = ["Alliance", "URP", "Sub Pop"];

export const FORMATS = ["LP", "CD", "Cassette", "7\"", "10\"", "12\"", "Box set"];

/** Floor rows are new releases unless a reorder is filed on the On order tab. */
export const KINDS = ["new release", "reorder"];

export const DEFAULT_KIND = "new release";

/** Still coming from the distributor. Received and later stages are in the shop. */
export const ON_ORDER_STATUSES = ["Ordered", "ETA / In transit"];

export function canonicalKind(kind) {
  const text = String(kind ?? "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (text === "reorder" || text === "re order") return "reorder";
  if (text === "new release") return "new release";
  return "";
}

export function canonicalStatus(status) {
  return LEGACY_STATUS_LABELS[status] || status;
}

export function stageByStatus(status) {
  const label = canonicalStatus(status);
  return STAGES.find((stage) => stage.label === label) || STAGES[0];
}

export function statusIndex(status) {
  const index = STATUSES.indexOf(canonicalStatus(status));
  return index === -1 ? STATUSES.length : index;
}

/** Status values stored in the database that belong to this requested label. */
export function storedStatusesFor(label) {
  const canonical = canonicalStatus(label);
  if (!STATUSES.includes(canonical)) return null;
  if (canonical === "Advertised") return ["Advertised", "Advertise"];
  return [canonical];
}
