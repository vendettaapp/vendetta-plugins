import type * as V from "../../sdk/vendetta";
import { language } from "../../shared/links";
import { compact } from "../../shared/numbers";
import { plain, unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { DEMOGRAPHICS, GENRES, type Item, PAGE, PUBLICATION, type Query, STATUSES, TYPES, get } from "./api";

export const image = (picture: any, size = "medium"): string | undefined => picture?.[size] ?? picture?.original ?? undefined;
export const title = (m: Item): string => m.titles?.en || m.titles?.en_us || m.canonicalTitle || Object.values<string>(m.titles ?? {}).find(Boolean) || "Untitled";
export const LANGUAGES: Record<string, string> = { manga: "ja", oneshot: "ja", doujin: "ja", manhwa: "ko", manhua: "zh", oel: "en" };
const ROMANIZED: Record<string, string> = { jp: "ja-Latn", kr: "ko-Latn", cn: "zh-Latn", tw: "zh-Latn", th: "th-Latn" };
/** "en_jp" is Japanese in Latin letters, "ja_jp" is Japanese as spoken in Japan. */
export function languageOf(code: string): string {
  const [spoken = "", country = ""] = code.toLowerCase().split("_");
  if (spoken === "en") return ROMANIZED[country] ?? "en";
  return language(`${spoken}-${country}`) ? `${spoken}-${country}` : spoken;
}
const categories = (m: Item): string[] => (m.categories ?? []).map((c: Item) => c.title);
const demographics = (m: Item) => categories(m).filter((c) => DEMOGRAPHICS.includes(c));
// Some have a category twice.
export const genres = (m: Item) => unique([...demographics(m), ...categories(m).filter((c) => GENRES.includes(c)).sort()]);
const kind = (m: Item) => [TYPES[m.subtype], demographics(m)[0]].filter(Boolean).join(" · ") || undefined;
export const year = (day?: string | null) => day?.slice(0, 4);
export const score = (m: Item) => (m.averageRating ? `${Math.round(Number(m.averageRating))}%` : undefined);

const COUNTRIES: Record<string, string> = { ja: "JP", ko: "KR", zh: "CN" };
/** What the app chooses the language of titles by. */
export function named(m: Item): Required<Pick<V.SeriesItem, "titles">> & Pick<V.SeriesItem, "country"> {
  const own = LANGUAGES[m.subtype];
  const find = (fits: (language: string) => boolean) => Object.entries<string>(m.titles ?? {}).find(([code, t]) => t && own !== "en" && fits(languageOf(code)))?.[1];
  return {
    country: COUNTRIES[own ?? ""],
    titles: {
      english: m.titles?.en || m.titles?.en_us || undefined, romanized: find((l) => l === `${own}-Latn`),
      original: find((l) => l.split("-")[0] === own && !l.endsWith("Latn")),
    },
  };
}
/** The name in the language it was made in, when that isn't already the title. */
export function originalTitle(m: Item): string | undefined {
  const { original } = named(m).titles;
  return original?.toLowerCase() !== title(m).toLowerCase() ? original : undefined;
}

export const item = (m: Item, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: m.id, title: title(m), originalTitle: originalTitle(m), cover: image(m.posterImage), subtitle: kind(m), genres: genres(m), kind: TYPES[m.subtype], status: PUBLICATION[m.status], score: score(m), mature: m.ageRating === "R18", ...named(m), ...extra,
});
export function detailedItem(m: Item): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (score(m)) stats.push({ icon: "star", value: score(m)! });
  if (m.userCount) stats.push({ icon: "person", value: compact(m.userCount) });
  if (m.chapterCount) stats.push({ icon: "book", value: String(m.chapterCount) });
  return item(m, {
    subtitle: [kind(m), year(m.startDate), STATUSES[m.status]].filter(Boolean).join(" · "),
    description: m.description ? plain(m.description).slice(0, 240) : undefined,
    stats,
    tags: genres(m).slice(0, 4),
  });
}

/** Two or three sentences by a reader. Kitsu has them instead of long reviews. */
export const REACTION: Query = { "fields[mediaReactions]": "reaction,upVotesCount,createdAt,user,manga", "fields[users]": "name,avatar" };
export const reaction = (r: Item, series?: V.SeriesItem): V.Comment => ({
  author: r.user?.name ?? "Someone", avatar: image(r.user?.avatar), text: r.reaction.trim(), createdAt: r.createdAt,
  score: r.upVotesCount ? `${compact(r.upVotesCount)} likes` : undefined, series,
});
export const voted = (r: Item): V.Comment => ({ author: r.user?.name ?? "Someone", avatar: image(r.user?.avatar), text: r.reaction.trim(), createdAt: r.createdAt, likes: r.upVotesCount });

const ROLES: Record<string, string> = { main: "Main", supporting: "Supporting", recurring: "Recurring", cameo: "Cameo" };
export const cast = (list: Item[]): V.Person[] =>
  // The smaller pictures of characters are broken on Kitsu: washed out, almost white.
  list.filter((c) => c.character).map((c) => ({ name: c.character.canonicalName, image: image(c.character.image, "original"), detail: ROLES[c.role] }));
export const castOf = (id: string, offset: number, ctx: V.Context) =>
  get(`/manga/${encodeURIComponent(id)}/characters`, { include: "character", sort: "role", "page[limit]": PAGE, "page[offset]": offset, "fields[mediaCharacters]": "role,character", "fields[characters]": "canonicalName,image" }, DAY, ctx);
export const reactionsTo = (id: string, sort: string, offset: number, ctx: V.Context) =>
  get("/media-reactions", { ...REACTION, "filter[mangaId]": id, sort, include: "user", "page[limit]": PAGE, "page[offset]": offset }, HOUR, ctx);
