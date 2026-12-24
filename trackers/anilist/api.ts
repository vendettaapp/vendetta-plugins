import type * as V from "../../sdk/vendetta";
import { args as written, name, names, send } from "../../shared/graphql";

// Written from https://docs.anilist.co and the API's own schema, December 2026.
const API = "https://graphql.anilist.co";

export const COUNTRIES: Record<string, string> = { JP: "Manga", KR: "Manhwa", CN: "Manhua", TW: "Manhua" };
export const LANGUAGES: Record<string, string> = { JP: "ja", KR: "ko", CN: "zh", TW: "zh-tw" };
const TYPES: Record<string, string[]> = { manga: ["JP"], manhwa: ["KR"], manhua: ["CN", "TW"] };
export const ALL_TYPES: V.Choice[] = [
  { id: "all", title: "All types" }, { id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" },
];
export const STATUSES: Record<string, string> = { RELEASING: "Ongoing", FINISHED: "Completed", HIATUS: "Hiatus", CANCELLED: "Cancelled", NOT_YET_RELEASED: "Upcoming" };
export const PUBLICATION: Record<string, V.Publication> = { RELEASING: "releasing", FINISHED: "completed", HIATUS: "hiatus", CANCELLED: "cancelled", NOT_YET_RELEASED: "upcoming" };
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kids"];
export const SOURCES: Record<string, string> = {
  ORIGINAL: "Original", LIGHT_NOVEL: "Light novel", WEB_NOVEL: "Web novel", NOVEL: "Novel", MANGA: "Manga", COMIC: "Comic", DOUJINSHI: "Doujinshi",
  VIDEO_GAME: "Video game", GAME: "Game", VISUAL_NOVEL: "Visual novel", LIVE_ACTION: "Live action", PICTURE_BOOK: "Picture book",
  MULTIMEDIA_PROJECT: "Multimedia project", OTHER: "Other",
};
export const PERIODS: V.Choice[] = [{ id: "90", title: "3m" }, { id: "180", title: "6m" }, { id: "365", title: "1y" }];

type Variables = Record<string, unknown>;

const ask = (query: string, variables: Variables, ctx: V.Context): Promise<any> => send("AniList", API, query, variables, ctx);
/** As the reader. The app adds their login to this address only, so everything else stays anonymous. */
export const askSigned = (query: string, variables: Variables, ctx: V.Context): Promise<any> => send("AniList", `${API}/?viewer`, query, variables, ctx);
/** AniList only takes POST, which the app doesn't keep by itself. */
export const remembered = (query: string, variables: Variables, seconds: number, ctx: V.Context): Promise<any> =>
  ctx.memo(`${query} ${JSON.stringify(variables)}`, seconds, () => ask(query, variables, ctx));

export const mature = (ctx: V.Context) => ctx.settings.matureContent;
/** Anime and novels can't be read here, so they are left out everywhere. */
export const allowed = (ctx: V.Context) => (m: any) => m && m.type === "MANGA" && m.format !== "NOVEL" && (mature(ctx) || !m.isAdult);

export const ITEM = `id type format title{english romaji native} coverImage{extraLarge} countryOfOrigin genres isAdult tags{name category}`;
export const DETAILS = `${ITEM} description averageScore popularity chapters status startDate{year}`;

export type Arguments = Parameters<typeof written>[0];
/** The arguments of `media`. */
export const media = (args: Arguments, ctx: V.Context): string => `media(${written({ type: name("MANGA"), format_not: name("NOVEL"), isAdult: mature(ctx) ? undefined : false, ...args })})`;
export const countries = (types: string[]) => names(types.flatMap((t) => TYPES[t] ?? []));
