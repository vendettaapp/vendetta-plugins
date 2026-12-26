import type * as V from "../../sdk/vendetta";
import { compact } from "../../shared/numbers";
import { HIDDEN, brief, hidden, plain, unhtml } from "../../shared/text";
import { isoTime } from "../../shared/time";
import { COUNTRIES, STATUSES } from "./api";

export const cover = (m: any): string | undefined => (/\/default\.\w+$/.test(m.coverImage?.extraLarge ?? "") ? undefined : m.coverImage?.extraLarge ?? undefined);
export const nameOf = (person: any): string => person.name.full.replace(/\s+/g, " ").trim();
/** What a character is in a series. */
export const ROLES: Record<string, string> = { MAIN: "Main", SUPPORTING: "Supporting", BACKGROUND: "Background" };
export const title = (m: any): string => m.title.english ?? m.title.romaji ?? m.title.native ?? "Untitled";
export const demographics = (m: any): string[] => (m.tags ?? []).filter((t: any) => t.category === "Demographic").map((t: any) => t.name);
export const type = (m: any): string | undefined => (m.format === "ONE_SHOT" ? "One-shot" : COUNTRIES[m.countryOfOrigin]);
const kind = (m: any): string => [type(m), demographics(m)[0]].filter(Boolean).join(" · ");
export const genres = (m: any): string[] => [...demographics(m), ...(m.genres ?? [])];

/** What the app chooses the language of titles by. */
export const named = (m: any) => ({
  country: m.countryOfOrigin ?? undefined,
  titles: { english: m.title.english ?? undefined, romanized: m.title.romaji ?? undefined, original: m.title.native ?? undefined },
});
export const item = (m: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem =>
  ({ id: String(m.id), title: title(m), cover: cover(m), subtitle: kind(m) || undefined, genres: genres(m), mature: !!m.isAdult, ...named(m), ...extra });

export function detailedItem(m: any): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (m.averageScore) stats.push({ icon: "star", value: `${m.averageScore}%` });
  if (m.popularity) stats.push({ icon: "person", value: compact(m.popularity) });
  if (m.chapters) stats.push({ icon: "book", value: String(m.chapters) });
  return item(m, {
    subtitle: [kind(m), m.startDate?.year, STATUSES[m.status]].filter(Boolean).join(" · "),
    description: m.description ? brief(spoilers(m.description)) : undefined,
    stats,
    tags: genres(m).slice(0, 4),
  });
}

export const spoilers = (text: string): string => text.replace(/~!(.*?)!~/gs, (_, inside) => hidden(inside));
/** AniList has its own Markdown, with pictures, centring and spoilers. */
export const reviewText = (body: string): string =>
  unhtml(
    spoilers(body)
      .replace(/\b(img\d*%?|webm|youtube)\([^)]*\)/gi, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/~~~/g, "")
      .replace(/<\/?a>/g, ""),
  )
    .replace(/^[ \t]*([-_*=])\1+[ \t]*$/gm, "")
    .replace(/^[ \t]*(\|\|)?[ \t]*#+[ \t]*/gm, (_, mark) => mark ?? "")
    .replace(/\n\s*\n\s*/g, "\n\n")
    // Pictures may have been all there was in one.
    .replace(HIDDEN, (_, inside) => hidden(inside))
    .trim();

export const REVIEW = `summary body score createdAt user{name avatar{medium}}`;
export const review = (r: any, series?: V.SeriesItem): V.Comment => ({
  author: r.user?.name ?? "Someone",
  avatar: r.user?.avatar?.medium ?? undefined,
  title: plain(r.summary ?? "") || undefined,
  text: reviewText(r.body ?? ""),
  score: r.score ? `${r.score}/100` : undefined,
  createdAt: isoTime(r.createdAt),
  series,
});
