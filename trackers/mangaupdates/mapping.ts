import type * as V from "../../sdk/vendetta";
import { formatCompact } from "../../shared/numbers";
import { convertSpoilerQuotes, htmlToMarkdown, unique, toExcerpt } from "../../shared/text";
import { DAY } from "../../shared/time";
import { DEMOGRAPHICS, PERIODS, postCached, genreNames, fetchJson, isMature } from "./api";
import { TYPE_LANGUAGES, withoutLanguage, detectLanguage, readDescription } from "./description";

export const coverUrl = (s: any): string | undefined => s.image?.url?.original ?? undefined;
export const thumbnailUrl = (s: any): string | undefined => s.image?.url?.thumb ?? coverUrl(s);
export const displayTitle = (s: any): string => htmlToMarkdown(s.title ?? "") || "Untitled";
export const demographicNames = (s: any) => genreNames(s).filter((g) => DEMOGRAPHICS.includes(g));
export const sortedGenreNames = (s: any) => unique([...demographicNames(s), ...genreNames(s)]);
export const typeLabel = (s: any) => [s.type, demographicNames(s)[0]].filter(Boolean).join(" · ") || undefined;
export const formatScore = (s: any) => (s.bayesian_rating ? s.bayesian_rating.toFixed(1) : undefined);
export const readerCount = (s: any): number => s.rank?.lists?.reading ?? 0;
/** The rank of a series in a period, and how many positions it gained since the previous one. */
export function findRank(s: any, period: string): { rank: number; change?: number } | undefined {
  const key = PERIODS[period]![1];
  const [current, previous] = [s.rank?.position?.[key], s.rank?.old_position?.[key]];
  // Series that weren't ranked before have a very large previous rank.
  return current ? { rank: current, change: previous && Math.abs(previous - current) < 1000 ? previous - current : undefined } : undefined;
}
export const toTime = (time: any): string | undefined => time?.as_rfc3339 ?? undefined;

/** The title in the original language. Only full records contain all titles. */
const originalTitle = (s: any): string | undefined => {
  const originalLanguage = TYPE_LANGUAGES[s.type];
  return originalLanguage && originalLanguage !== "en"
    ? (s.associated ?? []).map((a: any) => htmlToMarkdown(a.title)).find((n: string) => detectLanguage(n, originalLanguage) === originalLanguage)
    : undefined;
};
const COUNTRIES: Record<string, string> = { ja: "JP", ko: "KR", zh: "CN" };
/** The original title and the country, from which the app picks the title to show. The API doesn't mark English titles. */
export const titleFields = (s: any) => ({ country: COUNTRIES[TYPE_LANGUAGES[s.type] ?? ""], titles: { original: originalTitle(s) } });
export const toSeriesItem = (s: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem =>
  ({
    id: String(s.series_id), title: displayTitle(s), originalTitle: originalTitle(s), cover: coverUrl(s), subtitle: typeLabel(s),
    genres: sortedGenreNames(s), kind: s.type, score: formatScore(s), mature: isMature(s), ...titleFields(s), ...extra,
  });

/** The titles by which the app recognizes a series that is called differently elsewhere. A search only returns the one that matched. */
export const allTitles = (s: any): string[] => unique<string>([s.hit_title, ...(s.associated ?? []).map((a: any) => a.title)].map((t) => withoutLanguage(htmlToMarkdown(t ?? ""))));

export function toDetailedItem(s: any): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (formatScore(s)) stats.push({ icon: "star", value: formatScore(s)! });
  if (readerCount(s)) stats.push({ icon: "person", value: formatCompact(readerCount(s)) });
  return toSeriesItem(s, {
    otherTitles: allTitles(s),
    subtitle: [typeLabel(s), s.year].filter(Boolean).join(" · "),
    description: s.description ? toExcerpt(readDescription(s.description).text) : undefined,
    stats,
    tags: sortedGenreNames(s).slice(0, 4),
  });
}

/** Parses the status, which is free text such as "15 Volumes (Hiatus)". The first line is about the series, later lines are about seasons. */
export function parsePublication(status?: string | null): V.Publication | undefined {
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

/** Fetches the reviews by the site's own reviewers, which only some series have. */
export async function fetchReviews(series: string, ctx: V.Context): Promise<V.Comment[]> {
  const { results } = await postCached("/reviews/search", { series_id: Number(series), perpage: 5 }, DAY, ctx);
  const reviews = await Promise.all(results.slice(0, 3).map((r: any) => fetchJson(`/reviews/${r.record.id}`, DAY, ctx)));
  return reviews.filter((r) => r.body).map((r) => ({
    author: r.author?.name ?? "MangaUpdates", text: convertSpoilerQuotes(htmlToMarkdown(r.body)), score: r.review?.overall ? String(r.review.overall) : undefined, createdAt: toTime(r.time_added),
    parts: [
      ["Plot", "plot"], ["Drawing", "drawing"], ["Characters", "characters"], ["Enjoyment", "enjoy"],
    ].filter(([, key]) => r.review?.[key!]).map(([label, key]) => ({ label: label!, value: String(r.review[key!]) })),
  }));
}
