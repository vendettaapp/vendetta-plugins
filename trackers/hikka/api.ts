import type * as V from "../../sdk/vendetta";
import { HOUR } from "../../shared/time";
import type { Text } from "./texts";

// Written from https://api.hikka.io/docs, December 2026.
export const API = "https://api.hikka.io";
export const SITE = "https://hikka.io";

/** Its manga catalogue has a few novels in it, so requests always name the types. */
export const TYPES: Text[] = ["manga", "manhwa", "manhua", "one_shot", "doujin"];
export const STATUSES: Text[] = ["ongoing", "finished", "paused", "discontinued", "announced"];
export const PUBLICATION: Record<string, V.Publication> = { ongoing: "releasing", finished: "completed", paused: "hiatus", discontinued: "cancelled", announced: "upcoming" };
export const MATURE = ["hentai", "erotica"];

export const get = (path: string, seconds: number, ctx: V.Context): Promise<any> => ctx.http.json(`${API}${path}`, { cacheSeconds: seconds });
export const post = (path: string, body: unknown, ctx: V.Context): Promise<any> =>
  ctx.http.json(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** Its lists only take POST, which the app doesn't keep by itself. Answers have all languages, so these keys need no setting. */
export const remembered = (path: string, body: unknown, seconds: number, ctx: V.Context): Promise<any> =>
  ctx.memo(`${path} ${JSON.stringify(body)}`, seconds, () => post(path, body, ctx));

export const mature = (ctx: V.Context) => ctx.settings.matureContent;
const slugs = (m: any): string[] => (m.genres ?? []).map((g: any) => g.slug);
/** Its own `nsfw` also counts what is only suggestive. */
export const isMature = (m: any) => slugs(m).some((g) => MATURE.includes(g));
export const allowed = (ctx: V.Context) => (m: any) => m?.data_type === "manga" && TYPES.includes(m.media_type) && (mature(ctx) || !isMature(m));

export const HIDDEN = MATURE.map((g) => `-${g}`);
export const find = (body: Record<string, unknown>, page: number, size: number, ctx: V.Context, seconds = HOUR) =>
  // Without any genre, Hikka would leave out everything suggestive too.
  remembered(`/manga?page=${page}&size=${size}`, { media_type: TYPES, genres: HIDDEN, ...body }, seconds, ctx);
export const next = ({ pagination }: any): string | null => (pagination.page < pagination.pages ? String(pagination.page + 1) : null);

export const info = (slug: string, ctx: V.Context) => get(`/manga/${encodeURIComponent(slug)}`, HOUR, ctx);
