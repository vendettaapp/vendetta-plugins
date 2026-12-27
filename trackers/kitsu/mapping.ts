import type * as V from "../../sdk/vendetta";
import { languageName } from "../../shared/links";
import { formatCompact } from "../../shared/numbers";
import { unique, toExcerpt } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { DEMOGRAPHICS, GENRES, type Resource, PAGE_SIZE, PUBLICATION, type Query, STATUSES, TYPES, fetchResources } from "./api";

export const imageUrl = (picture: any, size = "medium"): string | undefined => picture?.[size] ?? picture?.original ?? undefined;
export const displayTitle = (m: Resource): string =>
  m.titles?.en || m.titles?.en_us || m.canonicalTitle || Object.values<string>(m.titles ?? {}).find(Boolean) || "Untitled";
export const LANGUAGES: Record<string, string> = { manga: "ja", oneshot: "ja", doujin: "ja", manhwa: "ko", manhua: "zh", oel: "en" };
const ROMANIZED: Record<string, string> = { jp: "ja-Latn", kr: "ko-Latn", cn: "zh-Latn", tw: "zh-Latn", th: "th-Latn" };
/** Converts Kitsu's language codes: "en_jp" is romanized Japanese, "ja_jp" is Japanese. */
export function parseTitleLanguage(code: string): string {
  const [language = "", country = ""] = code.toLowerCase().split("_");
  if (language === "en") return ROMANIZED[country] ?? "en";
  return languageName(`${language}-${country}`) ? `${language}-${country}` : language;
}
const categoryNames = (m: Resource): string[] => (m.categories ?? []).map((c: Resource) => c.title);
const demographicNames = (m: Resource) => categoryNames(m).filter((c) => DEMOGRAPHICS.includes(c));
// Some series have the same category twice.
export const genreNames = (m: Resource) => unique([...demographicNames(m), ...categoryNames(m).filter((c) => GENRES.includes(c)).sort()]);
const typeLabel = (m: Resource) => [TYPES[m.subtype], demographicNames(m)[0]].filter(Boolean).join(" · ") || undefined;
export const yearOf = (day?: string | null) => day?.slice(0, 4);
export const formatScore = (m: Resource) => (m.averageRating ? `${Math.round(Number(m.averageRating))}%` : undefined);

const COUNTRIES: Record<string, string> = { ja: "JP", ko: "KR", zh: "CN" };
/** The titles by language and the country, from which the app picks the title to show. */
export function titleFields(m: Resource): Required<Pick<V.SeriesItem, "titles">> & Pick<V.SeriesItem, "country"> {
  const originalLanguage = LANGUAGES[m.subtype];
  const findTitle = (matches: (language: string) => boolean) =>
    Object.entries<string>(m.titles ?? {}).find(([code, t]) => t && originalLanguage !== "en" && matches(parseTitleLanguage(code)))?.[1];
  return {
    country: COUNTRIES[originalLanguage ?? ""],
    titles: {
      english: m.titles?.en || m.titles?.en_us || undefined, romanized: findTitle((l) => l === `${originalLanguage}-Latn`),
      original: findTitle((l) => l.split("-")[0] === originalLanguage && !l.endsWith("Latn")),
    },
  };
}
/** The title in the original language, unless it is the shown title. */
export function originalTitle(m: Resource): string | undefined {
  const { original } = titleFields(m).titles;
  return original?.toLowerCase() !== displayTitle(m).toLowerCase() ? original : undefined;
}

export const toSeriesItem = (m: Resource, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: m.id, title: displayTitle(m), originalTitle: originalTitle(m), cover: imageUrl(m.posterImage), subtitle: typeLabel(m), genres: genreNames(m), kind: TYPES[m.subtype], status: PUBLICATION[m.status], score: formatScore(m), mature: m.ageRating === "R18", ...titleFields(m), ...extra,
});
/** All titles, by which the app recognizes a series that is called differently elsewhere. */
export const allTitles = (m: Resource): string[] => unique<string>([...Object.values<string>(m.titles ?? {}), m.canonicalTitle, ...(m.abbreviatedTitles ?? [])]);

export function toDetailedItem(m: Resource): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (formatScore(m)) stats.push({ icon: "star", value: formatScore(m)! });
  if (m.userCount) stats.push({ icon: "person", value: formatCompact(m.userCount) });
  if (m.chapterCount) stats.push({ icon: "book", value: String(m.chapterCount) });
  return toSeriesItem(m, {
    otherTitles: allTitles(m),
    subtitle: [typeLabel(m), yearOf(m.startDate), STATUSES[m.status]].filter(Boolean).join(" · "),
    description: m.description ? toExcerpt(m.description) : undefined,
    stats,
    tags: genreNames(m).slice(0, 4),
  });
}

/** Kitsu's reactions are short reviews of two or three sentences. */
export const REACTION_QUERY: Query = { "fields[mediaReactions]": "reaction,upVotesCount,createdAt,user,manga", "fields[users]": "name,avatar" };
export const toReview = (reaction: Resource, series?: V.SeriesItem): V.Comment => ({
  author: reaction.user?.name ?? "Someone", avatar: imageUrl(reaction.user?.avatar), text: reaction.reaction.trim(), createdAt: reaction.createdAt,
  score: reaction.upVotesCount ? `${formatCompact(reaction.upVotesCount)} likes` : undefined, series,
});
export const toComment = (reaction: Resource): V.Comment => ({
  author: reaction.user?.name ?? "Someone", avatar: imageUrl(reaction.user?.avatar), text: reaction.reaction.trim(), createdAt: reaction.createdAt,
  likes: reaction.upVotesCount,
});

const ROLES: Record<string, string> = { main: "Main", supporting: "Supporting", recurring: "Recurring", cameo: "Cameo" };
export const toPeople = (list: Resource[]): V.Person[] =>
  // The smaller sizes of character images are broken on Kitsu (almost white).
  list.filter((c) => c.character).map((c) => ({ name: c.character.canonicalName, image: imageUrl(c.character.image, "original"), detail: ROLES[c.role] }));
export const fetchCharacters = (id: string, offset: number, ctx: V.Context) =>
  fetchResources(
    `/manga/${encodeURIComponent(id)}/characters`,
    {
      include: "character", sort: "role", "page[limit]": PAGE_SIZE, "page[offset]": offset, "fields[mediaCharacters]": "role,character",
      "fields[characters]": "canonicalName,image",
    },
    DAY, ctx,
  );
export const fetchReactions = (id: string, sort: string, offset: number, ctx: V.Context) =>
  fetchResources(
    "/media-reactions", { ...REACTION_QUERY, "filter[mangaId]": id, sort, include: "user", "page[limit]": PAGE_SIZE, "page[offset]": offset }, HOUR,
    ctx,
  );
