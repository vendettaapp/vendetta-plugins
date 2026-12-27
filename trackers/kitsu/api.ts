import type * as V from "../../sdk/vendetta";
import { HOUR } from "../../shared/time";

// API documentation: https://hummingbird-me.github.io/api-docs/, completed with observed responses (as of December 2026).
export const API = "https://kitsu.app/api/edge";
/** The largest page size that the API allows. */
export const PAGE_SIZE = 20;

/** All types except novels, which can't be read in the app. */
export const TYPES: Record<string, string> = { manga: "Manga", manhwa: "Manhwa", manhua: "Manhua", oneshot: "One-shot", doujin: "Doujinshi", oel: "OEL" };
export const COUNTRIES: Record<string, string> = { manga: "Japan", manhwa: "Korea", manhua: "China" };
export const ALL_TYPES: V.Choice[] = [
  { id: "all", title: "All types" }, { id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" },
];
/** The app doesn't show the "all" option, because no selected chip means all. */
export const typeChips: V.Selector = { id: "type", style: "chips", options: ALL_TYPES };
export const STATUSES: Record<string, string> = { current: "Ongoing", finished: "Completed", upcoming: "Upcoming", unreleased: "Unreleased", tba: "Announced" };
export const PUBLICATION: Record<string, V.Publication> = {
  current: "releasing", finished: "completed", upcoming: "upcoming", unreleased: "upcoming", tba: "upcoming",
};
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kids"];
/** The categories that other sites call genres. Kitsu only has one tree of categories. */
export const GENRES = [
  "Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Gender Bender", "Harem", "Historical", "Horror", "Isekai", "Magical Girl", "Martial Arts", "Mecha",
  "Music", "Mystery", "Psychological", "Romance", "School Life", "Science Fiction", "Shoujo Ai", "Shounen Ai", "Slice of Life", "Sports", "Super Power", "Supernatural",
  "Thriller", "Yaoi",
];
export const MATURE_CATEGORIES = ["Ahegao", "Loli", "Netorare", "Tentacle", "Voyeurism"];

export type Query = NonNullable<V.RequestOptions["query"]>;
/** A JSON:API resource with its attributes and relationships merged into one object. */
export type Resource = Record<string, any>;
export interface ResourcePage { data: Resource[]; count: number; hasMore: boolean }

export const HEADERS = { accept: "application/vnd.api+json" };

export function flattenResources(answer: any): ResourcePage {
  const resourcesByKey = new Map<string, Resource>();
  const records: any[] = [...(answer.included ?? []), ...[answer.data ?? []].flat()];
  const key = (r: any) => `${r.type}:${r.id}`;
  for (const r of records) resourcesByKey.set(key(r), { ...r.attributes, id: r.id, type: r.type });
  for (const record of records)
    for (const [name, { data }] of Object.entries<any>(record.relationships ?? {}))
      if (data) resourcesByKey.get(key(record))![name] = Array.isArray(data)
        ? data.map((d) => resourcesByKey.get(key(d))).filter(Boolean)
        : resourcesByKey.get(key(data));
  return { data: [answer.data ?? []].flat().map((r: any) => resourcesByKey.get(key(r))!), count: answer.meta?.count ?? 0, hasMore: !!answer.links?.next };
}
export const fetchResources = async (path: string, query: Query, cacheSeconds: number, ctx: V.Context): Promise<ResourcePage> =>
  flattenResources(await ctx.http.json(`${API}${path}`, { query, cacheSeconds, headers: HEADERS }));

export const ITEM_QUERY: Query = {
  include: "categories",
  "fields[categories]": "title",
  "fields[manga]": "titles,canonicalTitle,posterImage,subtype,status,startDate,averageRating,ageRating,categories",
};
export const DETAILS_QUERY: Query = { ...ITEM_QUERY, "fields[manga]": `${ITEM_QUERY["fields[manga]"]},abbreviatedTitles,description,userCount,chapterCount` };

export const subtypeFilter = (type?: string) => (type && type !== "all" ? type : Object.keys(TYPES).join());
export const searchSeries = (query: Query, ctx: V.Context, cacheSeconds = HOUR) =>
  fetchResources("/manga", { "filter[subtype]": subtypeFilter(), "page[limit]": PAGE_SIZE, ...ITEM_QUERY, ...query }, cacheSeconds, ctx);

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;
export const isAllowed = (ctx: V.Context) => (m?: Resource) =>
  !!m && m.type === "manga" && m.subtype in TYPES && !/^deleted$/i.test(m.canonicalTitle ?? "") && (allowsMature(ctx) || m.ageRating !== "R18");

/** Fetches series in the order of the given ids. */
export const fetchSeriesByIds = async (ids: string[], ctx: V.Context): Promise<Resource[]> => {
  const chunks: string[][] = [];
  for (let start = 0; start < ids.length; start += PAGE_SIZE) chunks.push(ids.slice(start, start + PAGE_SIZE));
  const pages = await Promise.all(chunks.map((p) => fetchResources("/manga", { ...ITEM_QUERY, "filter[id]": p.join(), "page[limit]": PAGE_SIZE }, HOUR, ctx)));
  const seriesById = new Map(pages.flatMap((f) => f.data).map((m) => [m.id, m]));
  return ids.map((id) => seriesById.get(id)).filter((m) => m !== undefined);
};

/** Fetches the trending series. The endpoint returns neither categories nor types, so the series are fetched again by id. */
export const fetchTrending = (ctx: V.Context): Promise<Resource[]> =>
  ctx.memo("trending", HOUR, async () => {
    const { data } = await fetchResources("/trending/manga", { limit: 40 }, HOUR, ctx);
    return fetchSeriesByIds(data.map((m) => m.id), ctx);
  });
