import type * as V from "../../sdk/vendetta";
import { formatArguments, enumValue, enumValues, sendQuery } from "../../shared/graphql";

// API documentation: https://docs.anilist.co and the GraphQL schema (as of December 2026).
const API = "https://graphql.anilist.co";

export const TYPE_NAMES: Record<string, string> = { JP: "Manga", KR: "Manhwa", CN: "Manhua", TW: "Manhua" };
export const LANGUAGES: Record<string, string> = { JP: "ja", KR: "ko", CN: "zh", TW: "zh-tw" };
const TYPE_COUNTRIES: Record<string, string[]> = { manga: ["JP"], manhwa: ["KR"], manhua: ["CN", "TW"] };
export const ALL_TYPES: V.Choice[] = [
  { id: "all", title: "All types" }, { id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" },
];
export const STATUSES: Record<string, string> = {
  RELEASING: "Ongoing", FINISHED: "Completed", HIATUS: "Hiatus", CANCELLED: "Canceled", NOT_YET_RELEASED: "Upcoming",
};
export const PUBLICATION: Record<string, V.Publication> = {
  RELEASING: "releasing", FINISHED: "completed", HIATUS: "hiatus", CANCELLED: "cancelled", NOT_YET_RELEASED: "upcoming",
};
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kids"];
export const SOURCES: Record<string, string> = {
  ORIGINAL: "Original", LIGHT_NOVEL: "Light novel", WEB_NOVEL: "Web novel", NOVEL: "Novel", MANGA: "Manga", COMIC: "Comic", DOUJINSHI: "Doujinshi",
  VIDEO_GAME: "Video game", GAME: "Game", VISUAL_NOVEL: "Visual novel", LIVE_ACTION: "Live action", PICTURE_BOOK: "Picture book",
  MULTIMEDIA_PROJECT: "Multimedia project", OTHER: "Other",
};
export const PERIODS: V.Choice[] = [{ id: "90", title: "3m" }, { id: "180", title: "6m" }, { id: "365", title: "1y" }];

type Variables = Record<string, unknown>;

const runQuery = (query: string, variables: Variables, ctx: V.Context): Promise<any> => sendQuery("AniList", API, query, variables, ctx);
/** Runs a query with the user's login. The app adds the login to this address only, so all other queries stay anonymous. */
export const runQueryAsUser = (query: string, variables: Variables, ctx: V.Context, canWait = false): Promise<any> =>
  sendQuery("AniList", `${API}/?viewer`, query, variables, ctx, canWait);
/** Runs a query and caches the result. The app only caches GET requests, and AniList only accepts POST. */
export const runCachedQuery = (query: string, variables: Variables, cacheSeconds: number, ctx: V.Context): Promise<any> =>
  ctx.memo(`${query} ${JSON.stringify(variables)}`, cacheSeconds, () => runQuery(query, variables, ctx));

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;
/** Whether a series can be shown. Anime and novels can't be read in the app. */
export const isAllowed = (ctx: V.Context) => (m: any) => m && m.type === "MANGA" && m.format !== "NOVEL" && (allowsMature(ctx) || !m.isAdult);

export const ITEM_FIELDS = `id type format title{english romaji native} coverImage{extraLarge} countryOfOrigin genres isAdult tags{name category} status averageScore`;
export const DETAIL_FIELDS = `${ITEM_FIELDS} synonyms description popularity chapters startDate{year}`;

export type Arguments = Parameters<typeof formatArguments>[0];
/** The `media` field of a query with the filters that every list needs. */
export const mediaQuery = (args: Arguments, ctx: V.Context): string =>
  `media(${formatArguments({ type: enumValue("MANGA"), format_not: enumValue("NOVEL"), isAdult: allowsMature(ctx) ? undefined : false, ...args })})`;
export const countriesOfTypes = (types: string[]) => enumValues(types.flatMap((t) => TYPE_COUNTRIES[t] ?? []));
