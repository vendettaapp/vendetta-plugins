export const HOUR = 3600;
export const DAY = 24 * HOUR;

export const currentYear = (): number => new Date().getFullYear();
/** A date such as "2026-03-18". */
export const isoDate = (daysAgo = 0): string => new Date(Date.now() - daysAgo * DAY * 1000).toISOString().slice(0, 10);
/** Converts Unix seconds or a date string to the ISO format that the app expects. */
export const toIsoTime = (time?: number | string | null): string | undefined =>
  (time ? new Date(typeof time === "number" ? time * 1000 : time).toISOString() : undefined);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Formats "2026-03-18" as "18 March 2026". The day and the month may be missing. */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return [day, month && MONTHS[month - 1], year].filter(Boolean).join(" ");
}
