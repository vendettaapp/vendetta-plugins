import type * as V from "../../sdk/vendetta";
import { DAY, HOUR } from "../../shared/time";

// API documentation: https://mangabaka.org/api.json and https://mangabaka.org/developers (as of December 2026).
export const API = "https://api.mangabaka.org";

export const TYPE_NAMES: Record<string, string> = { manga: "Manga", manhwa: "Manhwa", manhua: "Manhua", oel: "OEL", other: "Other" };
export const TYPE_COUNTRIES: Record<string, string> = { manga: "Japan", manhwa: "Korea", manhua: "China" };
export const STATUS_NAMES: Record<string, string> = {
  releasing: "Ongoing", completed: "Completed", hiatus: "Hiatus", cancelled: "Cancelled", upcoming: "Upcoming",
};
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kodomo"];
/** Genres for adults, which count even if the content rating is milder. "Mature" is only a tag, and a third of the popular series have it. */
export const MATURE_TAGS = ["Adult", "Hentai", "Smut"];
export const isMature = (s: any): boolean =>
  ["erotica", "pornographic"].includes(s.content_rating) || (s.tags ?? []).some((t: any) => t.is_genre && MATURE_TAGS.includes(t.name));
export const ALL_TYPES: V.Choice[] = [
  { id: "all", title: "All types" }, { id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" },
];
/** The app doesn't show the "all" option, because no selected chip means all. */
export const typeChips: V.Selector = { id: "type", style: "chips", options: ALL_TYPES };
const PERIOD_NAMES: Record<string, string> = { "7": "7d", "30": "1m", "90": "3m", "180": "6m", "365": "1y" };
export const periodOptions = (...ids: string[]): V.Choice[] => ids.map((id) => ({ id, title: PERIOD_NAMES[id]! }));

// The JavaScript engine has no localized number formats.
export const formatThousands = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;
export const contentRatings = (ctx: V.Context) => (allowsMature(ctx) ? undefined : ["safe", "suggestive"]);
/** Whether a series can be shown. Novels can't be read in the app. */
export const isAllowed = (ctx: V.Context) => (s: any) =>
  s && s.type !== "novel" && (s.state ?? "active") === "active" && !s.title?.startsWith("unknown title") && (allowsMature(ctx) || !isMature(s));

export const fetchJson = (path: string, query: V.RequestOptions["query"], cacheSeconds: number, ctx: V.Context) =>
  ctx.http.json(`${API}${path}`, { query, cacheSeconds });

/** Searches for series. The `full` schema is needed for the tags, which include the genres. */
export const searchSeries = (query: V.RequestOptions["query"], ctx: V.Context, cacheSeconds = HOUR) =>
  fetchJson("/v2/series/search", { type_not: "novel", content_rating: contentRatings(ctx), schema: "full", limit: 20, ...query }, cacheSeconds, ctx);

/** Fetches up to 50 series. The API returns them in no particular order. */
export const fetchSeriesByIds = async (ids: number[], ctx: V.Context): Promise<any[]> =>
  ids.length ? (await fetchJson("/v2/series/batch", { id: ids, schema: "full" }, DAY, ctx)).data : [];
