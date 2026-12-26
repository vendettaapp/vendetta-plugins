import type * as V from "../../sdk/vendetta";
import { DAY, HOUR } from "../../shared/time";
import { auth } from "./manifest.json";

// Written from https://myanimelist.net/apiconfig/references/api/v2 and .../authorization, December 2026.
// Every request needs the client ID of the app, also those without a login. While it is empty, build.ts leaves this plugin out.
export const API = "https://api.myanimelist.net/v2";
export const SITE = "https://myanimelist.net";

/** All but novels, which can't be read here. */
export const TYPES: Record<string, string> = { manga: "Manga", manhwa: "Manhwa", manhua: "Manhua", one_shot: "One-shot", doujinshi: "Doujinshi", oel: "OEL" };
export const STATUSES: Record<string, string> = {
  currently_publishing: "Ongoing", finished: "Completed", on_hiatus: "Hiatus", discontinued: "Cancelled", not_yet_published: "Upcoming",
};
export const PUBLICATION: Record<string, V.Publication> = {
  currently_publishing: "releasing", finished: "completed", on_hiatus: "hiatus", discontinued: "cancelled", not_yet_published: "upcoming",
};
export const DEMOGRAPHICS = ["Shounen", "Shoujo", "Seinen", "Josei", "Kids"];

export const ITEM = "alternative_titles,media_type,status,mean,genres,nsfw,start_date";
export const DETAILS = `${ITEM},synopsis,num_chapters,num_list_users`;

export type Query = NonNullable<V.RequestOptions["query"]>;
/** `nsfw` only stops the site from leaving things out by itself, some of which isn't for adults only. `allowed` sorts those out. */
export const get = (path: string, query: Query, cacheSeconds: number, ctx: V.Context): Promise<any> =>
  ctx.http.json(`${API}${path}`, { query: { ...query, nsfw: true }, cacheSeconds, headers: { "x-mal-client-id": auth.clientId } });

export const isComic = (m: any): boolean => m?.media_type in TYPES;
export const isMature = (m: any): boolean => m.nsfw === "black" || (m.genres ?? []).some((g: any) => g.name === "Hentai");
export const allowed = (ctx: V.Context) => (m: any): boolean => isComic(m) && (ctx.settings.matureContent || !isMature(m));

export interface Found { items: any[]; more: boolean }
const found = (answer: any, ctx: V.Context): Found => ({ items: answer.data.map((d: any) => d.node).filter(allowed(ctx)), more: Boolean(answer.paging?.next) });

/** One of the site's rankings, from the place `offset`. */
export const ranking = async (type: string, offset: number, limit: number, ctx: V.Context, fields = ITEM): Promise<Found> =>
  found(await get("/manga/ranking", { ranking_type: type, limit, offset, fields }, 6 * HOUR, ctx), ctx);
/** The site takes 3 to 64 letters. */
export const find = async (text: string, offset: number, limit: number, ctx: V.Context): Promise<Found> => {
  const q = [...text.trim()].slice(0, 64).join("");
  return q.length < 3 ? { items: [], more: false } : found(await get("/manga", { q, limit, offset, fields: DETAILS }, DAY, ctx), ctx);
};
