export const HOUR = 3600;
export const DAY = 24 * HOUR;

export const thisYear = (): number => new Date().getFullYear();
/** Such as "2026-03-18". */
export const isoDay = (daysAgo = 0): string => new Date(Date.now() - daysAgo * DAY * 1000).toISOString().slice(0, 10);
/** For the app, from the seconds or the text that a site has. */
export const isoTime = (at?: number | string | null): string | undefined => (at ? new Date(typeof at === "number" ? at * 1000 : at).toISOString() : undefined);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-03-18" as "18 March 2026", and as much of it as there is. */
export function date(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return [day, month && MONTHS[month - 1], year].filter(Boolean).join(" ");
}

export const years = (from?: number | string | null, to?: number | string | null): string | undefined =>
  from ? (to && String(to) !== String(from) ? `${from}–${to}` : String(from)) : undefined;
