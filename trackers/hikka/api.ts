import type * as V from "../../sdk/vendetta";
import { HOUR } from "../../shared/time";
import type { TextKey } from "./texts";

// API documentation: https://api.hikka.io/docs (as of December 2026).
export const API = "https://api.hikka.io";
export const SITE = "https://hikka.io";

/** The types to request. The manga catalogue contains a few novels, so every request names the types. */
export const TYPES: TextKey[] = ["manga", "manhwa", "manhua", "one_shot", "doujin"];
export const STATUSES: TextKey[] = ["ongoing", "finished", "paused", "discontinued", "announced"];
export const PUBLICATION: Record<string, V.Publication> = {
  ongoing: "releasing", finished: "completed", paused: "hiatus", discontinued: "cancelled", announced: "upcoming",
};
export const MATURE_GENRES = ["hentai", "erotica"];

export const fetchJson = (path: string, cacheSeconds: number, ctx: V.Context): Promise<any> => ctx.http.json(`${API}${path}`, { cacheSeconds });
export const postJson = (path: string, body: unknown, ctx: V.Context): Promise<any> =>
  ctx.http.json(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** Sends a POST request and caches the response. The app only caches GET requests. Responses contain all languages, so the cache key doesn't. */
export const postCached = (path: string, body: unknown, cacheSeconds: number, ctx: V.Context): Promise<any> =>
  ctx.memo(`${path} ${JSON.stringify(body)}`, cacheSeconds, () => postJson(path, body, ctx));

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;
const genreSlugs = (m: any): string[] => (m.genres ?? []).map((g: any) => g.slug);
/** Whether a series is for adults. Hikka's own `nsfw` flag also covers suggestive series. */
export const isMature = (m: any) => genreSlugs(m).some((g) => MATURE_GENRES.includes(g));
export const isAllowed = (ctx: V.Context) => (m: any) => m?.data_type === "manga" && TYPES.includes(m.media_type) && (allowsMature(ctx) || !isMature(m));

export const EXCLUDED_MATURE_GENRES = MATURE_GENRES.map((g) => `-${g}`);
export const searchSeries = (body: Record<string, unknown>, page: number, pageSize: number, ctx: V.Context, cacheSeconds = HOUR) =>
  // Without a genre filter, Hikka would leave out suggestive series too.
  postCached(`/manga?page=${page}&size=${pageSize}`, { media_type: TYPES, genres: EXCLUDED_MATURE_GENRES, ...body }, cacheSeconds, ctx);
export const nextPage = ({ pagination }: any): string | null => (pagination.page < pagination.pages ? String(pagination.page + 1) : null);

export const fetchSeries = (slug: string, ctx: V.Context) => fetchJson(`/manga/${encodeURIComponent(slug)}`, HOUR, ctx);
