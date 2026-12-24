import type * as V from "../../sdk/vendetta";
import { HOUR } from "../../shared/time";

// Written from https://hummingbird-me.github.io/api-docs/ and the answers of the API itself, December 2026.
export const API = "https://kitsu.app/api/edge";
/** The most it gives at once. */
export const PAGE = 20;

/** All but novels, which can't be read here. */
export const TYPES: Record<string, string> = { manga: "Manga", manhwa: "Manhwa", manhua: "Manhua", oneshot: "One-shot", doujin: "Doujinshi", oel: "OEL" };
export const COUNTRIES: Record<string, string> = { manga: "Japan", manhwa: "Korea", manhua: "China" };
export const ALL_TYPES: V.Choice[] = [
  { id: "all", title: "All types" }, { id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" },
];
/** "All" isn't shown: no chip means all. */
export const typeChips: V.Selector = { id: "type", style: "chips", options: ALL_TYPES };
export const STATUSES: Record<string, string> = { current: "Ongoing", finished: "Completed", upcoming: "Upcoming", unreleased: "Unreleased", tba: "Announced" };
export const PUBLICATION: Record<string, V.Publication> = { current: "releasing", finished: "completed", upcoming: "upcoming", unreleased: "upcoming", tba: "upcoming" };
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kids"];
/** Kitsu has one tree of categories. These are what other sites call genres. */
export const GENRES = [
  "Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Gender Bender", "Harem", "Historical", "Horror", "Isekai", "Magical Girl", "Martial Arts", "Mecha",
  "Music", "Mystery", "Psychological", "Romance", "School Life", "Science Fiction", "Shoujo Ai", "Shounen Ai", "Slice of Life", "Sports", "Super Power", "Supernatural",
  "Thriller", "Yaoi",
];
export const MATURE_CATEGORIES = ["Ahegao", "Loli", "Netorare", "Tentacle", "Voyeurism"];

export type Query = NonNullable<V.RequestOptions["query"]>;
/** A record of JSON:API with its attributes and what it links to in one. */
export type Item = Record<string, any>;
export interface Answer { data: Item[]; count: number; more: boolean }

export const HEADERS = { accept: "application/vnd.api+json" };

export function unpack(answer: any): Answer {
  const known = new Map<string, Item>();
  const records: any[] = [...(answer.included ?? []), ...[answer.data ?? []].flat()];
  const key = (r: any) => `${r.type}:${r.id}`;
  for (const r of records) known.set(key(r), { ...r.attributes, id: r.id, type: r.type });
  for (const r of records)
    for (const [name, { data }] of Object.entries<any>(r.relationships ?? {}))
      if (data) known.get(key(r))![name] = Array.isArray(data) ? data.map((d) => known.get(key(d))).filter(Boolean) : known.get(key(data));
  return { data: [answer.data ?? []].flat().map((r: any) => known.get(key(r))!), count: answer.meta?.count ?? 0, more: !!answer.links?.next };
}
export const get = async (path: string, query: Query, cacheSeconds: number, ctx: V.Context): Promise<Answer> =>
  unpack(await ctx.http.json(`${API}${path}`, { query, cacheSeconds, headers: HEADERS }));

export const ITEM: Query = {
  include: "categories",
  "fields[categories]": "title",
  "fields[manga]": "titles,canonicalTitle,posterImage,subtype,status,startDate,averageRating,ageRating,categories",
};
export const DETAILS: Query = { ...ITEM, "fields[manga]": `${ITEM["fields[manga]"]},description,userCount,chapterCount` };

export const ofType = (type?: string) => (type && type !== "all" ? type : Object.keys(TYPES).join());
export const find = (query: Query, ctx: V.Context, cacheSeconds = HOUR) =>
  get("/manga", { "filter[subtype]": ofType(), "page[limit]": PAGE, ...ITEM, ...query }, cacheSeconds, ctx);

export const mature = (ctx: V.Context) => ctx.settings.matureContent;
export const allowed = (ctx: V.Context) => (m?: Item) =>
  !!m && m.type === "manga" && m.subtype in TYPES && !/^deleted$/i.test(m.canonicalTitle ?? "") && (mature(ctx) || m.ageRating !== "R18");

/** In the order asked for. */
export const batch = async (ids: string[], ctx: V.Context): Promise<Item[]> => {
  const parts: string[][] = [];
  for (let start = 0; start < ids.length; start += PAGE) parts.push(ids.slice(start, start + PAGE));
  const found = await Promise.all(parts.map((p) => get("/manga", { ...ITEM, "filter[id]": p.join(), "page[limit]": PAGE }, HOUR, ctx)));
  const known = new Map(found.flatMap((f) => f.data).map((m) => [m.id, m]));
  return ids.map((id) => known.get(id)).filter((m) => m !== undefined);
};

/** Trending comes without categories, and says nothing about types. */
export const trending = (ctx: V.Context): Promise<Item[]> =>
  ctx.memo("trending", HOUR, async () => {
    const { data } = await get("/trending/manga", { limit: 40 }, HOUR, ctx);
    return batch(data.map((m) => m.id), ctx);
  });
