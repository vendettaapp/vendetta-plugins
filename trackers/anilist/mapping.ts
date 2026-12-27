import type * as V from "../../sdk/vendetta";
import { formatCompact } from "../../shared/numbers";
import { SPOILER, unique, toExcerpt, markAsSpoiler, toPlainText, htmlToMarkdown } from "../../shared/text";
import { toIsoTime } from "../../shared/time";
import { PUBLICATION, TYPE_NAMES, STATUSES } from "./api";

export const coverUrl = (m: any): string | undefined =>
  (/\/default\.\w+$/.test(m.coverImage?.extraLarge ?? "") ? undefined : m.coverImage?.extraLarge ?? undefined);
export const personName = (person: any): string => person.name.full.replace(/\s+/g, " ").trim();
export const ROLES: Record<string, string> = { MAIN: "Main", SUPPORTING: "Supporting", BACKGROUND: "Background" };
export const displayTitle = (m: any): string => m.title.english ?? m.title.romaji ?? m.title.native ?? "Untitled";
export const demographicNames = (m: any): string[] => (m.tags ?? []).filter((t: any) => t.category === "Demographic").map((t: any) => t.name);
export const typeName = (m: any): string | undefined => (m.format === "ONE_SHOT" ? "One-shot" : TYPE_NAMES[m.countryOfOrigin]);
const typeLabel = (m: any): string => [typeName(m), demographicNames(m)[0]].filter(Boolean).join(" · ");
export const genreNames = (m: any): string[] => [...demographicNames(m), ...(m.genres ?? [])];

/** The titles by language and the country, from which the app picks the title to show. */
export const titleFields = (m: any) => ({
  country: m.countryOfOrigin ?? undefined,
  titles: { english: m.title.english ?? undefined, romanized: m.title.romaji ?? undefined, original: m.title.native ?? undefined },
});
const formatAverage = (m: any): string | undefined => (m.averageScore ? `${m.averageScore}%` : undefined);
export const toSeriesItem = (m: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem =>
  ({
    id: String(m.id), title: displayTitle(m), cover: coverUrl(m), subtitle: typeLabel(m) || undefined, genres: genreNames(m), kind: typeName(m), status: PUBLICATION[m.status],
    score: formatAverage(m), mature: !!m.isAdult, ...titleFields(m), ...extra,
  });

/** All titles, by which the app recognizes a series that is called differently elsewhere. */
export const allTitles = (m: any): string[] => unique<string>([m.title.romaji, m.title.english, m.title.native, ...(m.synonyms ?? [])]);

export function toDetailedItem(m: any): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (m.averageScore) stats.push({ icon: "star", value: formatAverage(m)! });
  if (m.popularity) stats.push({ icon: "person", value: formatCompact(m.popularity) });
  if (m.chapters) stats.push({ icon: "book", value: String(m.chapters) });
  return toSeriesItem(m, {
    otherTitles: allTitles(m),
    subtitle: [typeLabel(m), m.startDate?.year, STATUSES[m.status]].filter(Boolean).join(" · "),
    description: m.description ? toExcerpt(convertSpoilers(m.description)) : undefined,
    stats,
    tags: genreNames(m).slice(0, 4),
  });
}

export const convertSpoilers = (text: string): string => text.replace(/~!(.*?)!~/gs, (_, content) => markAsSpoiler(content));
/** Converts AniList's own Markdown dialect, which has images, centered text and spoilers. */
export const reviewToMarkdown = (body: string): string =>
  htmlToMarkdown(
    convertSpoilers(body)
      .replace(/\b(img\d*%?|webm|youtube)\([^)]*\)/gi, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/~~~/g, "")
      .replace(/<\/?a>/g, ""),
  )
    .replace(/^[ \t]*([-_*=])\1+[ \t]*$/gm, "")
    .replace(/^[ \t]*(\|\|)?[ \t]*#+[ \t]*/gm, (_, spoilerStart) => spoilerStart ?? "")
    .replace(/\n\s*\n\s*/g, "\n\n")
    // A spoiler may have contained only images, which are removed above.
    .replace(SPOILER, (_, content) => markAsSpoiler(content))
    .trim();

export const REVIEW_FIELDS = `summary body score createdAt user{name avatar{medium}}`;
export const toReview = (r: any, series?: V.SeriesItem): V.Comment => ({
  author: r.user?.name ?? "Someone",
  avatar: r.user?.avatar?.medium ?? undefined,
  title: toPlainText(r.summary ?? "") || undefined,
  text: reviewToMarkdown(r.body ?? ""),
  score: r.score ? `${r.score}/100` : undefined,
  createdAt: toIsoTime(r.createdAt),
  series,
});
