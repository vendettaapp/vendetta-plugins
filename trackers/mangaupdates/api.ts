import type * as V from "../../sdk/vendetta";
import { optional } from "../../shared/missing";
import { unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";

// Written from https://api.mangaupdates.com and the answers of the API itself, December 2026.
export const API = "https://api.mangaupdates.com/v1";

export const COUNTRIES: Record<string, string> = { Manga: "Japan", Manhwa: "Korea", Manhua: "China" };
export const TYPES = ["Manga", "Manhwa", "Manhua", "Doujinshi", "OEL", "Filipino", "French", "German", "Indonesian", "Malaysian", "Nordic", "Russian", "Spanish", "Thai", "Vietnamese"];
/** What can't be read here. */
export const OTHER_TYPES = ["Novel", "Artbook", "Drama CD"];
/** Not "Mature": that is for violence and strong language too here. */
export const MATURE_GENRES = ["Adult", "Hentai", "Lolicon", "Shotacon", "Smut"];
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei"];
/** Nothing marks the categories of readers that are only about sex. */
const MATURE_CATEGORY =
  /\bsex|sexual|intercourse|fellatio|blow ?job|cunnilingus|hand ?job|foot ?job|paizuri|fingering|masturbat|nakadashi|creampie|penetrat|threesome|orgy|gangbang|breast|big ass|penis|nipple|\brap(e|ed|ist)\b|\bnud(e|ity)|borderline h\b|bondage|bdsm|sadis|sado|masochis|incest|\banal\b|anilingus|\boral\b|dubious consent|prostitut|virgin|netorare|hentai|ahegao|tentacle|fetish|exhibition|voyeur|bukkake|futanari|\bmilf|\blust|pervert|groping|impregnat|position|doggy style|urinat|panchira|undergarment|lingerie|femdom|mind break|uncensored|orgasm|aphrodisiac|squirting|pubic|seduct|teens' love|\bsm\b/i;
export const isFine = (ctx: V.Context) => (category: string) => (mature(ctx) || !MATURE_CATEGORY.test(category)) && !/\banime\b/i.test(category);
export const ALL_TYPES: V.Choice[] = [{ id: "all", title: "All types" }, ...Object.keys(COUNTRIES).map((id) => ({ id, title: id }))];
/** "All" isn't shown: no chip means all. */
export const typeChips: V.Selector = { id: "type", style: "chips", options: ALL_TYPES };
/** How they are called when sorting, and in the ranks of a series. */
export const PERIODS: Record<string, [title: string, key: string]> = { week: ["Week", "week"], month1: ["Month", "month"], month3: ["3 Months", "three_months"], month6: ["6 Months", "six_months"], year: ["Year", "year"] };
export const period: V.Selector = { id: "period", options: Object.entries(PERIODS).map(([id, [title]]) => ({ id, title })) };

export const get = (path: string, cacheSeconds: number, ctx: V.Context): Promise<any> => ctx.http.json(`${API}${path}`, { cacheSeconds });
export const send = (method: string, path: string, body: unknown, ctx: V.Context) =>
  ctx.http.request(`${API}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
export const post = async (path: string, body: unknown, ctx: V.Context): Promise<any> => JSON.parse((await send("POST", path, body, ctx)).body);
/** Lists are only given to POST, which the app doesn't keep by itself. */
export const ask = (path: string, body: unknown, seconds: number, ctx: V.Context): Promise<any> => ctx.memo(`${path} ${JSON.stringify(body)}`, seconds, () => post(path, body, ctx));

export const mature = (ctx: V.Context) => ctx.settings.matureContent;
export const genreNames = (s: any): string[] => (s.genres ?? []).map((g: any) => g.genre);
export const isMature = (s: any): boolean => genreNames(s).some((g) => MATURE_GENRES.includes(g));
export const allowed = (ctx: V.Context) => (s: any) => !!s && !OTHER_TYPES.includes(s.type) && (mature(ctx) || !isMature(s));
/** Lists with nothing but names have novels too. Those are all called "… (Novel)". */
export const isNovel = (name?: string) => /\((light |web )?novel\)\s*$/i.test(name ?? "");

/** It only takes a few sizes of pages, and gives 10,000 series at most. */
export const PAGE = 25;
export interface Found { list: any[]; next: string | null }
export async function find(query: Record<string, unknown>, ctx: V.Context, page = 1, seconds = HOUR): Promise<Found> {
  const size = (query.perpage as number) ?? PAGE;
  const answer = await ask("/series/search", {
    perpage: size, page, include_rank_metadata: true, ...query,
    filter_types: unique([...OTHER_TYPES, ...((query.filter_types as string[]) ?? [])]),
    exclude_genre: unique([...(mature(ctx) ? [] : MATURE_GENRES), ...((query.exclude_genre as string[]) ?? [])]),
  }, seconds, ctx);
  return { list: answer.results.map((r: any) => r.record).filter(allowed(ctx)), next: page * size < answer.total_hits ? String(page + 1) : null };
}
export const ofType = (type?: string) => (type && type !== "all" ? { type: [type] } : {});

/** Its number is in the address in another way of counting. Addresses from before 2022 have an older number, which the API doesn't know. */
export function numberOf(id: string): string {
  if (/^\d{8,}$/.test(id)) return id;
  if (/^[0-9a-z]{7}$/i.test(id)) return String(parseInt(id, 36));
  throw new Error("MangaUpdates doesn't know this old address. Search for the series instead");
}
export const record = (id: string | number, ctx: V.Context, seconds = HOUR): Promise<any> => get(`/series/${numberOf(String(id))}`, seconds, ctx);
/** Many lists only have numbers and names. Leaves out what can't be shown. */
export const lookUp = async (ids: (string | number)[], ctx: V.Context): Promise<any[]> =>
  (await Promise.all(ids.map((id) => optional(record(id, ctx, DAY), undefined)))).filter(allowed(ctx));
