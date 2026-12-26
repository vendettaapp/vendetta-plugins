import type * as V from "../sdk/vendetta";

/** Parses the number in a chapter label, for trackers that only store numbers. Labels such as "Extra" give undefined. */
export function parseNumber(label?: string | null): number | undefined {
  const n = /^\s*(\d+(?:\.\d+)?)/.exec(label ?? "")?.[1];
  return n === undefined ? undefined : Number(n);
}
/** Formats progress. Trackers use 0 for "not started", which becomes null. */
export const formatNumber = (n?: number | null): string | null => (n ? String(n) : null);

/** The fields to update. Undefined leaves the value on the site unchanged, null clears it. */
export interface ProgressChanges { status?: V.TrackingStatus; chapter?: number | null; volume?: number | null; score?: number | null }
/** Compares progress for trackers that store numbers. Labels without a number, such as "Extra", change nothing. */
export function diffProgress(wanted: V.Tracking, current: V.Tracking | null): ProgressChanges {
  const hasChanged = (key: "chapter" | "volume" | "score") => (wanted[key] ?? null) !== (current?.[key] ?? null);
  const changedNumber = (key: "chapter" | "volume") => (!hasChanged(key) ? undefined : wanted[key] ? parseNumber(wanted[key]) : null);
  // Chapters often don't say which volume they belong to, and that must not clear the volume on the site.
  const isVolumeUnknown = !wanted.volume && Boolean(wanted.chapter) && hasChanged("chapter");
  return {
    status: wanted.status === current?.status ? undefined : wanted.status,
    chapter: changedNumber("chapter"),
    volume: isVolumeUnknown ? undefined : changedNumber("volume"),
    score: hasChanged("score") ? wanted.score || null : undefined,
  };
}
/** Rounds down, for sites that only count whole chapters. Null becomes 0, which means "not started". */
export const toWholeNumber = (n?: number | null): number | undefined => (n === undefined ? undefined : Math.floor(n ?? 0));

/** Maps the app's statuses to the site's. If two site statuses map to the same app status, the first one is used. */
export const invertStatuses = <T extends string>(statuses: Record<T, V.TrackingStatus>): Partial<Record<V.TrackingStatus, T>> =>
  Object.fromEntries(Object.entries(statuses).reverse().map(([siteStatus, status]) => [status, siteStatus]));

/** The fields besides the progress. Undefined leaves the value on the site unchanged, null clears it. */
export type TrackingDetails = Pick<V.Tracking, "startedAt" | "finishedAt" | "rereads" | "note" | "private" | "lists" | "priority">;
const FIELDS = ["startedAt", "finishedAt", "rereads", "note", "private", "lists", "priority"] as const;
export function diffDetails(wanted: V.Tracking, current: V.Tracking | null): TrackingDetails {
  const serialize = (t: V.Tracking | null, field: (typeof FIELDS)[number]) => JSON.stringify(t?.[field] || null).replace("[]", "null");
  // Some sites raise the count themselves when a reread ends, even if the user only stopped. Sending the app's count corrects that.
  const finishesReread = wanted.status === "completed" && current?.status === "rereading";
  const shouldSend = (f: (typeof FIELDS)[number]) => serialize(wanted, f) !== serialize(current, f) || (f === "rereads" && finishesReread);
  return Object.fromEntries(FIELDS.filter((f) => wanted[f] !== undefined && shouldSend(f)).map((f) => [f, wanted[f]]));
}
/** Returns undefined for partial dates, which would otherwise overwrite the date on sites that only accept full dates. */
export const fullDateOnly = (date?: string | null): string | null | undefined => (date && date.length < 10 ? undefined : date);
