import type * as V from "../../sdk/vendetta";
import { DAY, HOUR } from "../../shared/time";

// Written from https://mangabaka.org/api.json and https://mangabaka.org/developers, December 2026.
export const API = "https://api.mangabaka.org";

export const TYPES: Record<string, string> = { manga: "Manga", manhwa: "Manhwa", manhua: "Manhua", oel: "OEL", other: "Other" };
/** Where each type comes from. */
export const COUNTRIES: Record<string, string> = { manga: "Japan", manhwa: "Korea", manhua: "China" };
export const STATUSES: Record<string, string> = { releasing: "Ongoing", completed: "Completed", hiatus: "Hiatus", cancelled: "Cancelled", upcoming: "Upcoming" };
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kodomo"];
/** MangaBaka's rating of a series can be milder than its genres. "Mature" is no genre there, and on a third of what is popular. */
export const MATURE_TAGS = ["Adult", "Hentai", "Smut"];
export const isMature = (s: any): boolean => ["erotica", "pornographic"].includes(s.content_rating) || (s.tags ?? []).some((t: any) => t.is_genre && MATURE_TAGS.includes(t.name));
export const ALL_TYPES: V.Choice[] = [
  { id: "all", title: "All types" }, { id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" },
];
/** "All" isn't shown: no chip means all. */
export const typeChips: V.Selector = { id: "type", style: "chips", options: ALL_TYPES };
const DAYS: Record<string, string> = { "7": "7d", "30": "1m", "90": "3m", "180": "6m", "365": "1y" };
export const days = (...ids: string[]): V.Choice[] => ids.map((id) => ({ id, title: DAYS[id]! }));

// The engine writes numbers without separators.
export const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

export const mature = (ctx: V.Context) => ctx.settings.matureContent;
export const ratings = (ctx: V.Context) => (mature(ctx) ? undefined : ["safe", "suggestive"]);
/** Novels can't be read here, so they are left out everywhere. */
export const allowed = (ctx: V.Context) => (s: any) =>
  s && s.type !== "novel" && (s.state ?? "active") === "active" && !s.title?.startsWith("unknown title") && (mature(ctx) || !isMature(s));

export const get = (path: string, query: V.RequestOptions["query"], cacheSeconds: number, ctx: V.Context) => ctx.http.json(`${API}${path}`, { query, cacheSeconds });

/** `full` brings the tags, which hold the genres. */
export const find = (query: V.RequestOptions["query"], ctx: V.Context, cacheSeconds = HOUR) =>
  get("/v2/series/search", { type_not: "novel", content_rating: ratings(ctx), schema: "full", limit: 20, ...query }, cacheSeconds, ctx);

/** At most 50 at once. In no particular order. */
export const batch = async (ids: number[], ctx: V.Context): Promise<any[]> =>
  ids.length ? (await get("/v2/series/batch", { id: ids, schema: "full" }, DAY, ctx)).data : [];
