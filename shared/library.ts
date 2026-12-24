import type * as V from "../sdk/vendetta";

/** The number in a chapter's label, for trackers that only keep numbers. Nothing for labels like "Extra". */
export function number(label?: string | null): number | undefined {
  const n = /^\s*(\d+(?:\.\d+)?)/.exec(label ?? "")?.[1];
  return n === undefined ? undefined : Number(n);
}
/** Trackers use 0 for "nothing yet". */
export const label = (n?: number | null): string | null => (n ? String(n) : null);

/** What is missing stays as it is on the site. Null stands for something that was emptied. */
export interface Changes { status?: V.TrackingStatus; chapter?: number | null; volume?: number | null; score?: number | null }
/** What to send for a tracker that keeps numbers. Labels without one, such as "Extra", change nothing. */
export function changes(wanted: V.Tracking, current: V.Tracking | null): Changes {
  const differs = (key: "chapter" | "volume" | "score") => (wanted[key] ?? null) !== (current?.[key] ?? null);
  const changed = (key: "chapter" | "volume") => (!differs(key) ? undefined : wanted[key] ? number(wanted[key]) : null);
  // Chapters rarely say which volume they are in, and that must not erase the one on the site.
  const isUnsaid = !wanted.volume && Boolean(wanted.chapter) && differs("chapter");
  return {
    status: wanted.status === current?.status ? undefined : wanted.status,
    chapter: changed("chapter"),
    volume: isUnsaid ? undefined : changed("volume"),
    score: differs("score") ? wanted.score || null : undefined,
  };
}
/** For sites that count in whole ones, and where 0 is nothing yet. */
export const whole = (n?: number | null): number | undefined => (n === undefined ? undefined : Math.floor(n ?? 0));

/** The site's own word for each status, from the table that is read the other way. Of two for the same, the first. */
export const reversed = <T extends string>(statuses: Record<T, V.TrackingStatus>): Partial<Record<V.TrackingStatus, T>> =>
  Object.fromEntries(Object.entries(statuses).reverse().map(([theirs, ours]) => [ours, theirs]));
