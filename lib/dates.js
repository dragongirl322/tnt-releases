export const ORDER_TIME_ZONE = "America/Los_Angeles";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function pacificToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ORDER_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

/** Card label, for example "Ordered Dec 7". Adds the year when it is not the current Pacific year. */
export function formatOrderLabel(iso, now = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  const label = `${MONTHS[month - 1]} ${day}`;
  const thisYear = Number(pacificToday(now).slice(0, 4));
  return year === thisYear ? `Ordered ${label}` : `Ordered ${label}, ${year}`;
}

/**
 * An explicit orderDate is stored as given, including a blank value.
 * Entering Ordered with no date and no explicit value records today in Pacific time.
 * Every other update keeps the date already on the title.
 */
export function applyOrderDate(current, patch, now = new Date()) {
  if (Object.prototype.hasOwnProperty.call(patch, "orderDate")) {
    return patch.orderDate || "";
  }
  const nextStatus = patch.status === undefined ? current?.status : patch.status;
  const enteringOrdered = nextStatus === "Ordered" && current?.status !== "Ordered";
  if (enteringOrdered && !current?.orderDate) return pacificToday(now);
  return current?.orderDate || "";
}
