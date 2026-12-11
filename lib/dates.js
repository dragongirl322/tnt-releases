import { isIsoDate } from "./validate.js";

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

/** A title stays in New Releases this many months after its street date. */
export const NEW_RELEASE_MONTHS = 3;

/** Highlight the move-to-bins date when it is this many days away or sooner. */
export const BINS_SOON_DAYS = 14;

export function addMonths(iso, months) {
  if (!isIsoDate(iso) || !Number.isInteger(months)) return "";
  const [year, month, day] = iso.split("-").map(Number);
  const monthIndex = month - 1 + months;
  const nextYear = year + Math.floor(monthIndex / 12);
  const nextMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate();
  const nextDay = Math.min(day, lastDay);
  const mm = String(nextMonth + 1).padStart(2, "0");
  const dd = String(nextDay).padStart(2, "0");
  return `${nextYear}-${mm}-${dd}`;
}

function calendarDaysBetween(fromIso, toIso) {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((to - from) / 86400000);
}

/**
 * Date a title should leave New Releases: street date + 3 months,
 * or + 4 months when extraMonth is set. Compared in Pacific time.
 * Missing or invalid street dates return state "missing".
 */
export function binsSchedule(streetDate, extraMonth = false, now = new Date()) {
  const months = NEW_RELEASE_MONTHS + (extraMonth ? 1 : 0);
  const moveDate = addMonths(streetDate, months);
  if (!moveDate) return { moveDate: "", state: "missing", days: null };
  const days = calendarDaysBetween(pacificToday(now), moveDate);
  let state = "scheduled";
  if (days <= 0) state = "due";
  else if (days <= BINS_SOON_DAYS) state = "soon";
  return { moveDate, state, days };
}
