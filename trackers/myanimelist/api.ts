import type * as V from "../../sdk/vendetta";
import { DAY, HOUR } from "../../shared/time";
import { auth } from "./manifest.json";

// API documentation: https://myanimelist.net/apiconfig/references/api/v2 and .../authorization (as of December 2026).
// Every request needs the client ID of the app, even without a login. While it is empty, build.ts leaves out this plugin.
export const API = "https://api.myanimelist.net/v2";
export const SITE = "https://myanimelist.net";

/** All types except novels, which can't be read in the app. */
export const TYPE_NAMES: Record<string, string> = {
  manga: "Manga", manhwa: "Manhwa", manhua: "Manhua", one_shot: "One-shot", doujinshi: "Doujinshi", oel: "OEL",
};
export const STATUS_NAMES: Record<string, string> = {
  currently_publishing: "Ongoing", finished: "Completed", on_hiatus: "Hiatus", discontinued: "Cancelled", not_yet_published: "Upcoming",
};
export const PUBLICATION: Record<string, V.Publication> = {
  currently_publishing: "releasing", finished: "completed", on_hiatus: "hiatus", discontinued: "cancelled", not_yet_published: "upcoming",
};
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kids"];
/** The genres of the site as of December 2026, because the API has no list of them. */
export const GENRES: Record<string, string[]> = {
  Genres: [
    "Action", "Adventure", "Avant Garde", "Award Winning", "Boys Love", "Comedy", "Drama", "Ecchi", "Erotica", "Fantasy", "Girls Love", "Gourmet", "Hentai", "Horror", "Mystery",
    "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Suspense",
  ],
  Themes: [
    "Adult Cast", "Anthropomorphic", "CGDCT", "Childcare", "Combat Sports", "Crossdressing", "Delinquents", "Detective", "Educational", "Gag Humor", "Gore", "Harem", "High Stakes Game",
    "Historical", "Idols (Female)", "Idols (Male)", "Isekai", "Iyashikei", "Love Polygon", "Love Status Quo", "Magical Sex Shift", "Mahou Shoujo", "Martial Arts", "Mecha", "Medical",
    "Memoir", "Military", "Music", "Mythology", "Organized Crime", "Otaku Culture", "Parody", "Performing Arts", "Pets", "Psychological", "Racing", "Reincarnation", "Reverse Harem",
    "Samurai", "School", "Showbiz", "Space", "Strategy Game", "Super Power", "Survival", "Team Sports", "Time Travel", "Urban Fantasy", "Vampire", "Video Game", "Villainess",
    "Visual Arts", "Workplace",
  ],
};
export const MATURE_GENRES = ["Hentai", "Erotica"];

export const ITEM_FIELDS = "alternative_titles,media_type,status,mean,genres,nsfw,start_date,authors{first_name,last_name}";
// The documentation doesn't list `num_favorites`.
export const DETAIL_FIELDS = `${ITEM_FIELDS},synopsis,num_chapters,num_list_users,num_favorites`;

export type Query = NonNullable<V.RequestOptions["query"]>;
/** Fetches with `nsfw` enabled. Otherwise the site also leaves out series that aren't for adults only. `isAllowed` filters the results. */
export const fetchJson = (path: string, query: Query, cacheSeconds: number, ctx: V.Context): Promise<any> =>
  ctx.http.json(`${API}${path}`, { query: { ...query, nsfw: true }, cacheSeconds, headers: { "x-mal-client-id": auth.clientId } });

export const isComic = (m: any): boolean => m?.media_type in TYPE_NAMES;
export const isMature = (m: any): boolean => m.nsfw === "black" || (m.genres ?? []).some((g: any) => MATURE_GENRES.includes(g.name));
export const isAllowed = (ctx: V.Context) => (m: any): boolean => isComic(m) && (ctx.settings.matureContent || !isMature(m));

export interface SearchPage { items: any[]; hasMore: boolean }
const toSearchPage = (response: any, ctx: V.Context): SearchPage => ({
  items: response.data.map((d: any) => d.node).filter(isAllowed(ctx)), hasMore: Boolean(response.paging?.next),
});

/** Fetches a part of one of the site's rankings. */
export const fetchRanking = async (type: string, offset: number, limit: number, ctx: V.Context, fields = ITEM_FIELDS): Promise<SearchPage> =>
  toSearchPage(await fetchJson("/manga/ranking", { ranking_type: type, limit, offset, fields }, 6 * HOUR, ctx), ctx);
/** Whether the API rejects a search for the text. It requires 3 to 64 characters. */
export const isTooShort = (text: string): boolean => [...text.trim()].length < 3;
/** Searches by title. A title that is too short, such as "銀魂", is repeated, which finds the same series. */
export const searchSeries = async (text: string, offset: number, limit: number, ctx: V.Context): Promise<SearchPage> => {
  const q = isTooShort(text) ? `${text.trim()} ${text.trim()}` : [...text.trim()].slice(0, 64).join("");
  return toSearchPage(await fetchJson("/manga", { q, limit, offset, fields: DETAIL_FIELDS }, DAY, ctx), ctx);
};
