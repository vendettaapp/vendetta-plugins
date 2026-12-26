import type * as V from "../../sdk/vendetta";
import { compact } from "../../shared/numbers";
import { hideSpoilers, plain, unhtml, unique } from "../../shared/text";
import { DAY } from "../../shared/time";
import { DEMOGRAPHICS, PERIODS, ask, genreNames, get, isMature } from "./api";
import { SPOKEN, languageOf, readDescription } from "./description";

export const image = (s: any): string | undefined => s.image?.url?.original ?? undefined;
export const thumbnail = (s: any): string | undefined => s.image?.url?.thumb ?? image(s);
export const title = (s: any): string => unhtml(s.title ?? "") || "Untitled";
export const demographics = (s: any) => genreNames(s).filter((g) => DEMOGRAPHICS.includes(g));
export const genres = (s: any) => unique([...demographics(s), ...genreNames(s)]);
export const kind = (s: any) => [s.type, demographics(s)[0]].filter(Boolean).join(" · ") || undefined;
export const score = (s: any) => (s.bayesian_rating ? s.bayesian_rating.toFixed(1) : undefined);
export const readers = (s: any): number => s.rank?.lists?.reading ?? 0;
/** Its place in a period, and how many it went up since the one before. */
export function place(s: any, period: string): { rank: number; change?: number } | undefined {
  const key = PERIODS[period]![1];
  const [now, before] = [s.rank?.position?.[key], s.rank?.old_position?.[key]];
  // From nowhere to the top isn't a number of places.
  return now ? { rank: now, change: before && Math.abs(before - now) < 1000 ? before - now : undefined } : undefined;
}
export const time = (t: any): string | undefined => t?.as_rfc3339 ?? undefined;

/** The name in the language it was made in, where a record has all names. */
const originalTitle = (s: any): string | undefined => {
  const own = SPOKEN[s.type];
  return own && own !== "en" ? (s.associated ?? []).map((a: any) => unhtml(a.title)).find((n: string) => languageOf(n, own) === own) : undefined;
};
const COUNTRIES: Record<string, string> = { ja: "JP", ko: "KR", zh: "CN" };
/** What the app chooses the language of titles by. The site doesn't say which of its names is in English. */
export const named = (s: any) => ({ country: COUNTRIES[SPOKEN[s.type] ?? ""], titles: { original: originalTitle(s) } });
export const item = (s: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem =>
  ({ id: String(s.series_id), title: title(s), originalTitle: originalTitle(s), cover: image(s), subtitle: kind(s), genres: genres(s), kind: s.type, score: score(s), mature: isMature(s), ...named(s), ...extra });

export function detailedItem(s: any): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (score(s)) stats.push({ icon: "star", value: score(s)! });
  if (readers(s)) stats.push({ icon: "person", value: compact(readers(s)) });
  return item(s, {
    subtitle: [kind(s), s.year].filter(Boolean).join(" · "),
    description: s.description ? plain(readDescription(s.description).text).slice(0, 240) : undefined,
    stats,
    tags: genres(s).slice(0, 4),
  });
}

/** The status is a line that people type, such as "15 Volumes (Hiatus)". The first line is about all of it, those below about its seasons. */
export function publication(status?: string | null): V.Publication | undefined {
  const lines = (status ?? "").split("\n").filter((l) => l.trim());
  for (const text of [lines[0] ?? "", lines.join(" ")]) {
    if (/hiatus/i.test(text)) return "hiatus";
    if (/cancel|discontinu|axed/i.test(text)) return "cancelled";
    if (/ongoing/i.test(text)) return "releasing";
    if (/complete/i.test(text)) return "completed";
  }
  return undefined;
}
export const STATUSES: Record<string, string> = { releasing: "Ongoing", completed: "Completed", hiatus: "Hiatus", cancelled: "Cancelled" };

/** Written by the site's own reviewers. Only some series have one. */
export async function longReviews(series: string, ctx: V.Context): Promise<V.Comment[]> {
  const { results } = await ask("/reviews/search", { series_id: Number(series), perpage: 5 }, DAY, ctx);
  const full = await Promise.all(results.slice(0, 3).map((r: any) => get(`/reviews/${r.record.id}`, DAY, ctx)));
  return full.filter((r) => r.body).map((r) => ({
    author: r.author?.name ?? "MangaUpdates", text: hideSpoilers(unhtml(r.body)), score: r.review?.overall ? String(r.review.overall) : undefined, createdAt: time(r.time_added),
    parts: [["Plot", "plot"], ["Drawing", "drawing"], ["Characters", "characters"], ["Enjoyment", "enjoy"]].filter(([, key]) => r.review?.[key!]).map(([label, key]) => ({ label: label!, value: String(r.review[key!]) })),
  }));
}
