import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { formatCompact } from "../../shared/numbers";
import { unique, toExcerpt } from "../../shared/text";
import { DAY } from "../../shared/time";
import { DEMOGRAPHICS, PUBLICATION, TYPE_NAMES, STATUSES, isMature, isNameAllowed, genresOfComic } from "./api";

/** The 500 px wide copy that Comick serves for every cover. */
export const thumbnailUrl = (key: string) => `https://meo.comick.pictures/${key.replace(/\.[^.]+$/, "")}-s.jpg`;

export function coverUrl(comic: any): string | undefined {
  const cover = comic.md_covers?.[0];
  return cover?.b2key ? thumbnailUrl(cover.b2key) : (cover?.gpurl ?? undefined);
}

/** English titles by series id. Some lists don't contain them, and a series should have the same title everywhere. */
const englishTitles = new Map<string, string>();

export function displayTitle(comic: any): string {
  // The site prefers the title marked as English, then any other English title, then the romanized one.
  const englishOnes: any[] = (comic.md_titles ?? []).filter((t: any) => t.lang === "en");
  const english = englishOnes.find((t) => t.is_default) ?? englishOnes.find((t) => t.title === comic.title) ?? englishOnes[0];
  if (english) englishTitles.set(comic.hid, english.title);
  return english?.title ?? englishTitles.get(comic.hid) ?? comic.title ?? "Untitled";
}

export const typeLabel = (comic: any): string | undefined =>
  [TYPE_NAMES[comic.country], DEMOGRAPHICS[comic.demographic]].filter(Boolean).join(" · ") || undefined;

export const formatChapter = (number: unknown) => (number === null || number === undefined || number === "" ? undefined : `Ch. ${number}`);

/** Genre names by id. `loadGenreNames` fills the map before a list is created. */
let genreNames = new Map<number, string>();
const genreNamesOf = (comic: any): string[] =>
  (comic.genres?.map((id: number) => genreNames.get(id)) ?? genresOfComic(comic).map((g) => g.name)).filter(Boolean);

const COUNTRIES = ["jp", "kr", "cn", "hk"];
/** The titles by language and the country, from which the app picks the title to show. Lists contain few of the titles. */
export function titleFields(comic: any): Pick<V.SeriesItem, "titles" | "country"> {
  const findTitle = (test: (language: string) => boolean): string | undefined => (comic.md_titles ?? []).find((t: any) => t.lang && test(t.lang))?.title;
  const originalLanguage = ({ jp: "ja", kr: "ko", cn: "zh", hk: "zh" } as Record<string, string>)[comic.country];
  return {
    country: COUNTRIES.includes(comic.country) ? comic.country.toUpperCase() : undefined,
    titles: {
      english: findTitle((l) => l === "en") && displayTitle(comic),
      romanized: originalLanguage && findTitle((l) => l.startsWith(originalLanguage) && /-(ro|latn)$/i.test(l)),
      original: originalLanguage && findTitle((l) => l.startsWith(originalLanguage) && !/-(ro|latn)$/i.test(l)),
    },
  };
}
const formatRating = (comic: any): string | undefined => {
  const rating = comic.bayesian_rating ?? comic.rating;
  return rating ? Number(rating).toFixed(1) : undefined;
};
export function toSeriesItem(comic: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  return {
    id: comic.hid ?? comic.slug, title: displayTitle(comic), cover: coverUrl(comic), subtitle: typeLabel(comic), genres: genreNamesOf(comic),
    kind: TYPE_NAMES[comic.country], status: PUBLICATION[comic.status], score: formatRating(comic), mature: isMature(comic), ...titleFields(comic), ...extra,
  };
}

/** All titles, by which the app recognizes a series that is called differently elsewhere. */
export const allTitles = (comic: any): string[] => unique<string>([comic.title, ...(comic.md_titles ?? []).map((t: any) => t.title)]);

export function toDetailedItem(comic: any, ctx: V.Context): V.SeriesItem {
  const rating = formatRating(comic);
  const stats: V.Stat[] = [];
  if (rating) stats.push({ icon: "star", value: rating });
  if (comic.user_follow_count) stats.push({ icon: "bookmark", value: formatCompact(comic.user_follow_count) });
  if (comic.last_chapter) stats.push({ icon: "book", value: String(comic.last_chapter) });
  return toSeriesItem(comic, {
    otherTitles: allTitles(comic),
    subtitle: [typeLabel(comic), comic.year, STATUSES[comic.status]].filter(Boolean).join(" · "),
    description: comic.desc ? toExcerpt(comic.desc) : undefined,
    stats,
    tags: genreNamesOf(comic).filter(isNameAllowed(ctx)).slice(0, 4),
  });
}

export function toReview(review: any, comic?: any): V.Comment {
  const traits = review.identities?.traits;
  return {
    author: traits?.username ?? "Someone",
    avatar: traits?.gravatar ?? undefined,
    title: review.title ?? undefined,
    text: review.content ?? "",
    score: review.rating ? `${Number(review.rating)}/10` : undefined,
    createdAt: review.created_at,
    series: comic && toSeriesItem(comic),
  };
}

export const fetchGenres = (ctx: V.Context) => ctx.http.json<any[]>(`${API}/genre/`, { cacheSeconds: 7 * DAY });
/** Loads the genre names. Errors are ignored, because lists are useful without genres. */
export async function loadGenreNames(ctx: V.Context): Promise<void> {
  if (genreNames.size) return;
  try {
    genreNames = new Map((await fetchGenres(ctx)).map((g) => [g.id as number, g.name as string]));
  } catch {}
}
