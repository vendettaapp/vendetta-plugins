import type * as V from "../../sdk/vendetta";
import { countryOfLanguage } from "../../shared/links";
import { unique, toExcerpt } from "../../shared/text";
import { DEMOGRAPHICS, STATUS_NAMES, TYPE_NAMES, isMature } from "./api";

/** The address of a cover. The available widths are 120, 180, 240, 280, 360, 480, 560, 720 and 960. */
export const imageUrl = (cover: any, width = 360): string | undefined => cover?.url_template?.replace("{width}", String(width)).replace("{format}", "jpg");

/** The primary title in the user's language, in English or romanized, whichever exists first. */
export function displayTitle(s: any, ctx: V.Context): string {
  if (s.title) return s.title;
  const findPrimary = (matches: (language: string) => boolean) => s.titles?.find((t: any) => t.is_primary && matches(t.language))?.title;
  const userLanguage = ctx.locale.slice(0, 2).toLowerCase();
  return findPrimary((l) => l === userLanguage) ?? findPrimary((l) => l === "en") ?? findPrimary((l) => l.endsWith("-Latn")) ?? s.titles?.[0]?.title ?? "Untitled";
}

export const isDemographic = (t: any) => DEMOGRAPHICS.includes(t.name);
export const isGenre = (t: any) => t.is_genre || isDemographic(t);
/** The top level of the tag's path. */
export const categoryOf = (t: any): string => t.name_path?.split(" > ")[0] || "Other";
export const genreNames = (s: any): string[] => (s.tags ?? []).filter(isGenre).map((t: any) => t.name);
const typeLabel = (s: any): string | undefined =>
  [TYPE_NAMES[s.type], (s.tags ?? []).find(isDemographic)?.name].filter(Boolean).join(" · ") || undefined;
export const yearOf = (date?: string | null) => date?.slice(0, 4);

/** The titles by language and the country, from which the app picks the title to show. */
export const titleFields = (s: any) => {
  const findTitle = (language: string): string | undefined => {
    const titles = (s.titles ?? []).filter((t: any) => t.language === language);
    return (titles.find((t: any) => t.is_primary) ?? titles[0])?.title;
  };
  // Library entries don't contain `original_language`.
  const originalLanguage: string | undefined = s.original_language ?? s.titles?.find((t: any) => t.traits?.includes("native"))?.language;
  return {
    country: countryOfLanguage(originalLanguage),
    titles: {
      english: findTitle("en"), romanized: originalLanguage && findTitle(`${originalLanguage}-Latn`),
      original: originalLanguage && findTitle(originalLanguage),
    },
  };
};
export const toSeriesItem = (s: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: String(s.id), title: displayTitle(s, ctx), cover: imageUrl(s.cover), subtitle: typeLabel(s), genres: genreNames(s), kind: TYPE_NAMES[s.type],
  status: s.status in STATUS_NAMES ? s.status : undefined, score: s.rating ? String(Math.round(s.rating)) : undefined, mature: isMature(s),
  authors: unique<string>([...(s.authors ?? []), ...(s.artists ?? [])]), ...titleFields(s), ...extra,
});
/** The number of positions that a series gained within a week. */
export function positionsGained(s: any, scope: "global" | "type"): number | undefined {
  const { current, history } = s.popularity?.[scope] ?? {};
  return current && history?.["1w"] ? history["1w"] - current : undefined;
}
export const toStackCard = (s: any): V.Collection => ({
  title: s.title,
  subtitle: s.owner?.name ? `by ${s.owner.name}` : undefined,
  note: `${s.entry_count} series`,
  covers: unique<string>((s.covers ?? []).slice(0, 3).map((c: any) => imageUrl(c.cover, 240))),
  action: { type: "openPage", page: { id: "stack", title: s.title, params: { id: String(s.id) } } },
});

/** All titles, by which the app recognizes a series that is called differently elsewhere. */
export const allTitles = (s: any): string[] => unique<string>((s.titles ?? []).map((t: any) => t.title));

export function toDetailedItem(s: any, ctx: V.Context): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (s.rating) stats.push({ icon: "star", value: String(Math.round(s.rating)) });
  if (s.popularity?.global?.current) stats.push({ icon: "trophy", value: `#${s.popularity.global.current}` });
  if (s.total_chapters) stats.push({ icon: "book", value: String(s.total_chapters) });
  return toSeriesItem(s, ctx, {
    otherTitles: allTitles(s),
    subtitle: [typeLabel(s), yearOf(s.published?.start_date), STATUS_NAMES[s.status]].filter(Boolean).join(" · "),
    description: s.description ? toExcerpt(s.description) : undefined,
    stats,
    tags: genreNames(s).slice(0, 4),
  });
}
export const openType = (type: string): V.Action => ({ type: "openPage", page: { id: "type", title: TYPE_NAMES[type], params: { type } } });
