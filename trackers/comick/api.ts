import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { nullIfNotFound } from "../../shared/errors";
import { isMatureCategory } from "../../shared/mature";
import { DAY } from "../../shared/time";

export const DEMOGRAPHICS = ["", "Shounen", "Shoujo", "Seinen", "Josei"];
export const STATUSES = ["", "Ongoing", "Completed", "Cancelled", "Hiatus"];
export const PUBLICATION: (V.Publication | undefined)[] = [undefined, "releasing", "completed", "cancelled", "hiatus"];
export const TRANSLATION_STATUSES: Record<string, string> = { ongoing: "Ongoing", completed: "Completed", dropped: "Dropped", inactive: "Inactive" };
export const TYPE_NAMES: Record<string, string> = { jp: "Manga", kr: "Manhwa", cn: "Manhua", hk: "Manhua", tw: "Manhua" };

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;
export const contentRatings = (ctx: V.Context) => (allowsMature(ctx) ? undefined : ["safe", "suggestive"]);

/** The types of the site's preferences. The API doesn't expose the user's preferences, so the plugin has its own settings. */
const TYPES = ["manga", "manhwa", "manhua", "others"];
export const preferredTypes = (ctx: V.Context): string[] | undefined => {
  const types = TYPES.filter((t) => ctx.settings.own[t] !== false);
  // Selecting all or none of the types both mean no filter.
  return types.length === TYPES.length || !types.length ? undefined : types;
};
/** The preferred demographics as the numbers in `DEMOGRAPHICS`. Series without a demographic have 0 or null. */
export const preferredDemographics = (ctx: V.Context): number[] | undefined => {
  const demographics = ["unstated", "shounen", "shoujo", "seinen", "josei"].flatMap((id, number) => (ctx.settings.own[id] !== false ? [number] : []));
  return demographics.length === 5 || !demographics.length ? undefined : demographics;
};
/** The API only filters by two halves, each including series without a demographic. Requesting one half returns more matching series per page. */
export const genderFilter = (demographics?: number[]) => {
  if (!demographics?.some((n) => n)) return undefined;
  return demographics.every((n) => !n || n % 2) ? 1 : demographics.every((n) => n % 2 === 0) ? 2 : undefined;
};
export const preferenceQuery = (ctx: V.Context) => ({
  gender: genderFilter(preferredDemographics(ctx)), comic_types: preferredTypes(ctx), accept_mature_content: allowsMature(ctx) || undefined,
});

/** The genres on the page of a series. Lists contain genre ids in `genres` instead. */
export const genresOfComic = (comic: any): any[] => (comic.md_comic_md_genres ?? []).map((g: any) => g.md_genres).filter(Boolean);

/** Fetches all data of a series by its id or its slug. */
export const fetchComic = (id: string, ctx: V.Context, cacheSeconds = 300, canWait = false) =>
  ctx.http.json(`${API}/v1.0/comic/${encodeURIComponent(id)}/`, { query: { title_locale: ctx.locale.slice(0, 2) }, cacheSeconds, canWait });
/** Fetches the data that lists are missing. Returns null if the series was deleted. */
export const fetchComicSummary = (slug: string, ctx: V.Context) => ctx.memo(`page:${slug}`, DAY, async () => {
  const comic = (await nullIfNotFound(fetchComic(slug, ctx, DAY, true)))?.comic;
  return comic ? {
    hid: comic.hid, slug: comic.slug, title: comic.title, country: comic.country, demographic: comic.demographic,
    content_rating: comic.content_rating, md_titles: comic.md_titles, md_covers: comic.md_covers?.slice(0, 1),
    md_comic_md_genres: genresOfComic(comic).map(({ name, slug }) => ({ md_genres: { name, slug } })),
  } : null;
});

/** Adult, Mature, Hentai, Erotica and Smut. Comick rates many series with these genres as "suggestive" or even "safe". */
const MATURE_GENRE_IDS = [2, 3, 36, 46, 270];
export const MATURE_GENRES = ["adult", "erotica", "hentai", "mature", "smut"];
/** Whether the name of a genre or tag can be shown. Genres stay in the data of a series and in the search, or they couldn't be hidden from lists. */
export const isNameAllowed = (ctx: V.Context) => (name: string) =>
  allowsMature(ctx) || !(isMatureCategory(name) || MATURE_GENRES.includes(name.toLowerCase()));
export const isMature = (comic: any): boolean =>
  ["erotica", "pornographic"].includes(comic.content_rating) ||
  (comic.genres ?? []).some((id: number) => MATURE_GENRE_IDS.includes(id)) || genresOfComic(comic).some((g) => MATURE_GENRES.includes(g.slug));
export const isAllowed = (ctx: V.Context) => (record: any) => allowsMature(ctx) || !isMature(record.md_comics ?? record);
/** Whether a series matches the preferences in the settings, for the lists on Home and Updates. */
export const fitsPreferences = (ctx: V.Context, demographics = preferredDemographics(ctx)) => (record: any) =>
  isAllowed(ctx)(record) && (!demographics || demographics.includes((record.md_comics ?? record).demographic ?? 0));
