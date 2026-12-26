import type * as V from "../../sdk/vendetta";
import { formatArguments, enumValue, sendQuery } from "../../shared/graphql";
import { DAY } from "../../shared/time";

// API documentation: https://shikimori.io/api/doc and the GraphQL schema (as of December 2026).
// The old domain shikimori.one redirects here, but not for POST requests.
export const SITE = "https://shikimori.io";

export const TYPES = ["manga", "manhwa", "manhua", "one_shot", "doujin"] as const;
export const STATUSES = ["ongoing", "released", "anons", "paused", "discontinued"] as const;
export const PUBLICATION: Record<string, V.Publication> = {
  anons: "upcoming", ongoing: "releasing", released: "completed", paused: "hiatus", discontinued: "cancelled",
};
/** Excludes novels, which are in the same catalogue. */
export const NO_NOVELS = "!novel,!light_novel";

export const runQuery = (query: string, ctx: V.Context): Promise<any> => sendQuery("Shikimori", `${SITE}/api/graphql`, query, undefined, ctx);
/** Runs a query and caches the result. The app only caches GET requests, and the API only accepts POST. */
export const runCachedQuery = (query: string, cacheSeconds: number, ctx: V.Context): Promise<any> => ctx.memo(query, cacheSeconds, () => runQuery(query, ctx));
/** Runs a query with the user's login. The app adds the login to this address only, so all other queries stay anonymous. */
export const runQueryAsUser = (query: string, ctx: V.Context) => sendQuery("Shikimori", `${SITE}/api/graphql?viewer`, query, undefined, ctx);
/** Fetches from the REST API what GraphQL doesn't offer. */
export const fetchRest = (path: string, query: Record<string, string | number>, cacheSeconds: number, ctx: V.Context): Promise<any> =>
  ctx.http.json(`${SITE}/api/${path}`, { query, cacheSeconds });

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;
export const isComic = (m: any) => TYPES.includes(m?.kind);
export const isAllowed = (ctx: V.Context) => (m: any) => isComic(m) && (allowsMature(ctx) || !m.isCensored);

export const ITEM_FIELDS = "id name russian english japanese synonyms kind status score isCensored chapters airedOn{year} poster{main2xUrl} genres{name russian kind}";

/** The `mangas` field of a query. Only `order` is an enum value, the other arguments are strings and numbers. */
export const mangasQuery = (args: Record<string, string | number | undefined>, ctx: V.Context, fields = ITEM_FIELDS): string =>
  `mangas(${formatArguments({ kind: NO_NOVELS, ...args, order: enumValue(args.order as string | undefined), censored: !allowsMature(ctx) })}){${fields}}`;

/** Fetches up to 50 series in the order of the given ids. */
export async function fetchSeriesByIds(ids: string[], ctx: V.Context): Promise<any[]> {
  if (!ids.length) return [];
  const response: any[] = (await runCachedQuery(`{${mangasQuery({ ids: ids.join(","), limit: 50 }, ctx)}}`, DAY, ctx)).mangas;
  return ids.map((id) => response.find((m) => m.id === id)).filter(isAllowed(ctx));
}
