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

/** Titles that still need an ad. Advertised (and legacy Advertise) are already done. */
export const READY_STATUSES = ["Received", "On shelf"];

export const DISTRIBUTORS = ["Alliance", "URP", "Sub Pop"];

export const FORMATS = ["LP", "CD", "Cassette", "7\"", "10\"", "12\"", "Box set"];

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
