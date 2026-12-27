import type * as V from "../../sdk/vendetta";
import { withFallback } from "../../shared/errors";
import { unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";

// API documentation: https://api.mangaupdates.com, completed with observed responses (as of December 2026).
export const API = "https://api.mangaupdates.com/v1";

export const TYPE_COUNTRIES: Record<string, string> = { Manga: "Japan", Manhwa: "Korea", Manhua: "China" };
export const TYPES = [
  "Manga", "Manhwa", "Manhua", "Doujinshi", "OEL", "Filipino", "French", "German", "Indonesian", "Malaysian", "Nordic", "Russian", "Spanish", "Thai",
  "Vietnamese",
];
/** Types that can't be read in the app. */
export const OTHER_TYPES = ["Novel", "Artbook", "Drama CD"];
/** Genres for adults. "Mature" is missing on purpose: the site also uses it for violence and strong language. */
export const MATURE_GENRES = ["Adult", "Hentai", "Lolicon", "Shotacon", "Smut"];
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei"];
/** Matches user categories about sex, which the site doesn't mark in any way. */
const MATURE_CATEGORY =
  /\bsex|sexual|intercourse|fellatio|blow ?job|cunnilingus|hand ?job|foot ?job|paizuri|fingering|masturbat|nakadashi|creampie|penetrat|threesome|orgy|gangbang|breast|big ass|penis|nipple|\brap(e|ed|ist)\b|\bnud(e|ity)|borderline h\b|bondage|bdsm|sadis|sado|masochis|incest|\banal\b|anilingus|\boral\b|dubious consent|prostitut|virgin|netorare|hentai|ahegao|tentacle|fetish|exhibition|voyeur|bukkake|futanari|\bmilf|\blust|pervert|groping|impregnat|position|doggy style|urinat|panchira|undergarment|lingerie|femdom|mind break|uncensored|orgasm|aphrodisiac|squirting|pubic|seduct|teens' love|\bsm\b/i;
export const isCategoryAllowed = (ctx: V.Context) =>
  (category: string) => (allowsMature(ctx) || !MATURE_CATEGORY.test(category)) && !/\banime\b/i.test(category);
export const ALL_TYPES: V.Choice[] = [{ id: "all", title: "All types" }, ...Object.keys(TYPE_COUNTRIES).map((id) => ({ id, title: id }))];
/** The app doesn't show the "all" option, because no selected chip means all. */
export const typeChips: V.Selector = { id: "type", style: "chips", options: ALL_TYPES };
/** The periods with their names in sort orders and in the ranks of a series. */
export const PERIODS: Record<string, [title: string, key: string]> = {
  week: ["Week", "week"], month1: ["Month", "month"], month3: ["3 Months", "three_months"], month6: ["6 Months", "six_months"],
  year: ["Year", "year"],
};
export const periodSelector: V.Selector = { id: "period", options: Object.entries(PERIODS).map(([id, [title]]) => ({ id, title })) };

export const fetchJson = (path: string, cacheSeconds: number, ctx: V.Context): Promise<any> => ctx.http.json(`${API}${path}`, { cacheSeconds });
export const sendJson = (method: string, path: string, body: unknown, ctx: V.Context) =>
  ctx.http.request(`${API}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
export const postJson = async (path: string, body: unknown, ctx: V.Context): Promise<any> => JSON.parse((await sendJson("POST", path, body, ctx)).body);
/** Sends a POST request and caches the response. The app only caches GET requests. */
export const postCached = (path: string, body: unknown, cacheSeconds: number, ctx: V.Context): Promise<any> =>
  ctx.memo(`${path} ${JSON.stringify(body)}`, cacheSeconds, () => postJson(path, body, ctx));

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;
export const genreNames = (s: any): string[] => (s.genres ?? []).map((g: any) => g.genre);
export const isMature = (s: any): boolean => genreNames(s).some((g) => MATURE_GENRES.includes(g));
export const isAllowed = (ctx: V.Context) => (s: any) => !!s && !OTHER_TYPES.includes(s.type) && (allowsMature(ctx) || !isMature(s));
/** Whether a title belongs to a novel. Lists that only contain titles include novels, which always end in "(Novel)". */
export const isNovel = (name?: string) => /\((light |web )?novel\)\s*$/i.test(name ?? "");

/** The API only accepts certain page sizes, and returns at most 10,000 results. */
export const PAGE_SIZE = 25;
export interface SearchPage { list: any[]; next: string | null }
export async function searchSeries(query: Record<string, unknown>, ctx: V.Context, page = 1, cacheSeconds = HOUR): Promise<SearchPage> {
  const pageSize = (query.perpage as number) ?? PAGE_SIZE;
  const response = await postCached("/series/search", {
    perpage: pageSize, page, include_rank_metadata: true, ...query,
    filter_types: unique([...OTHER_TYPES, ...((query.filter_types as string[]) ?? [])]),
    exclude_genre: unique([...(allowsMature(ctx) ? [] : MATURE_GENRES), ...((query.exclude_genre as string[]) ?? [])]),
  }, cacheSeconds, ctx);
  return { list: response.results.map((r: any) => ({ ...r.record, hit_title: r.hit_title })).filter(isAllowed(ctx)), next: page * pageSize < response.total_hits ? String(page + 1) : null };
}
export const typeQuery = (type?: string) => (type && type !== "all" ? { type: [type] } : {});

/** Converts the id in an address, which is written in base 36. Addresses from before 2022 have an older id that the API doesn't know. */
export function parseSeriesId(id: string): string {
  if (/^\d{8,}$/.test(id)) return id;
  if (/^[0-9a-z]{7}$/i.test(id)) return String(parseInt(id, 36));
  throw new Error("MangaUpdates no longer supports this old address. Search for the series instead");
}
export const fetchSeries = (id: string | number, ctx: V.Context, cacheSeconds = HOUR): Promise<any> =>
  fetchJson(`/series/${parseSeriesId(String(id))}`, cacheSeconds, ctx);
/** Fetches each series separately, because many lists only contain ids and titles. Series that can't be shown are left out. */
export const fetchSeriesByIds = async (ids: (string | number)[], ctx: V.Context): Promise<any[]> =>
  (await Promise.all(ids.map((id) => withFallback(fetchSeries(id, ctx, DAY), undefined)))).filter(isAllowed(ctx));
