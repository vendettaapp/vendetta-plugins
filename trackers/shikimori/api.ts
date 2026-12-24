import type * as V from "../../sdk/vendetta";
import { args as written, name as word, send } from "../../shared/graphql";
import { DAY } from "../../shared/time";

// Written from https://shikimori.io/api/doc and the GraphQL schema behind it, December 2026.
// The site has moved from shikimori.one, which leads here now but not for POST.
export const SITE = "https://shikimori.io";

export const KINDS = ["manga", "manhwa", "manhua", "one_shot", "doujin"] as const;
export const STATUSES = ["ongoing", "released", "anons", "paused", "discontinued"] as const;
export const PUBLICATION: Record<string, V.Publication> = { anons: "upcoming", ongoing: "releasing", released: "completed", paused: "hiatus", discontinued: "cancelled" };
/** Novels are in the same lists. */
export const NO_NOVELS = "!novel,!light_novel";

export const load = (query: string, ctx: V.Context): Promise<any> => send("Shikimori", `${SITE}/api/graphql`, query, undefined, ctx);
/** The site only takes POST for these, which the app doesn't keep by itself. */
export const ask = (query: string, seconds: number, ctx: V.Context): Promise<any> => ctx.memo(query, seconds, () => load(query, ctx));
/** As the reader. The app adds their login to this address only, so everything else stays anonymous. */
export const askSigned = (query: string, ctx: V.Context) => send("Shikimori", `${SITE}/api/graphql?viewer`, query, undefined, ctx);
/** For what GraphQL doesn't have. */
export const rest = (path: string, query: Record<string, string | number>, seconds: number, ctx: V.Context): Promise<any> =>
  ctx.http.json(`${SITE}/api/${path}`, { query, cacheSeconds: seconds });

export const mature = (ctx: V.Context) => ctx.settings.matureContent;
export const isComic = (m: any) => KINDS.includes(m?.kind);
export const allowed = (ctx: V.Context) => (m: any) => isComic(m) && (mature(ctx) || !m.isCensored);

export const ITEM = "id name russian english japanese synonyms kind status score isCensored chapters airedOn{year} poster{main2xUrl} genres{name russian kind}";

/** Only the order is a name to GraphQL. The rest are texts and numbers. */
export const mangas = (args: Record<string, string | number | undefined>, ctx: V.Context, fields = ITEM): string =>
  `mangas(${written({ kind: NO_NOVELS, ...args, order: word(args.order as string | undefined), censored: !mature(ctx) })}){${fields}}`;

/** In the order of the ids, at most 50. */
export async function byIds(ids: string[], ctx: V.Context): Promise<any[]> {
  if (!ids.length) return [];
  const found: any[] = (await ask(`{${mangas({ ids: ids.join(","), limit: 50 }, ctx)}}`, DAY, ctx)).mangas;
  return ids.map((id) => found.find((m) => m.id === id)).filter(allowed(ctx));
}
