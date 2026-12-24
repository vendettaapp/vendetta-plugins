import type * as V from "../../sdk/vendetta";
import { optional } from "../../shared/missing";
import { DAY, HOUR } from "../../shared/time";
import type { Word } from "./texts";

// Written from https://bangumi.github.io/api and https://github.com/bangumi/api, December 2026.
export const API = "https://api.bgm.tv/v0";
export const SITE = "https://bangumi.tv";

export const GENRES: Word[] = [
  "恋爱", "战斗", "奇幻", "搞笑", "日常", "校园", "冒险", "异世界", "悬疑", "推理", "科幻", "剧情", "恐怖", "惊悚", "百合", "后宫", "历史", "运动", "音乐", "美食", "职场", "游戏", "穿越", "机战",
  "军事", "现实", "爱情", "都市", "武侠", "仙侠", "玄幻",
];
export const AUDIENCES: Word[] = ["少年", "少女", "青年", "女性", "儿童", "一般向", "BL", "GL", "TL", "乙女", "名著", "无cp"];
export const SOURCES: Word[] = ["原创", "小说改", "游戏改", "动画改", "影视改", "漫画改"];
export const REGIONS: Record<string, Word> = { JP: "日本", KR: "韩国", CN: "中国", TW: "台湾", HK: "香港" };
export const LANGUAGES: Record<string, string> = { JP: "ja", KR: "ko", CN: "zh", TW: "zh-tw", HK: "zh-hk" };

export const mature = (ctx: V.Context) => ctx.settings.matureContent;

/** For what the site only shows to people who signed in. Fails without a login. */
export const signed = <T>(path: string, ctx: V.Context, options: V.RequestOptions = {}): Promise<T> => ctx.http.json(`${API}/${path}`, options);

/** What isn't there may be for adults. The site shows that to people who signed in. */
export async function get(path: string, seconds: number, ctx: V.Context): Promise<any> {
  try {
    return await ctx.http.json(`${API}/${path}`, { cacheSeconds: seconds });
  } catch (e: any) {
    if (e.status !== 404) throw e;
    return signed(`${path}?viewer`, ctx).catch(() => Promise.reject(e));
  }
}

export const PAGE = 20;
export interface Wanted { keyword?: string; sort: string; meta?: string[]; filter?: Record<string, unknown> }
/** Knows how many there are, but not in how many of them are novels. */
export const find = ({ keyword = "", sort, meta, filter }: Wanted, page: number, seconds: number, ctx: V.Context): Promise<{ total: number; data: any[] }> => {
  const ranked = sort === "rank" || sort === "score" ? { rank: [">0"] } : {};
  const body = JSON.stringify({ keyword, sort, filter: { type: [1], ...ranked, ...(meta?.length ? { meta_tags: meta } : {}), ...filter } });
  const options = { method: "POST", headers: { "content-type": "application/json" }, body };
  const query = `limit=${PAGE}&offset=${(page - 1) * PAGE}`;
  return ctx.memo(`${mature(ctx)} ${query} ${body}`, seconds, async () => {
    const open = () => ctx.http.json(`${API}/search/subjects?${query}`, options);
    return mature(ctx) ? signed<any>(`search/subjects?viewer&${query}`, ctx, options).catch(open) : open();
  });
};
/** Everything ranked, also what no editor has tagged. That is many of the best known. */
export const ranking = (page: number, ctx: V.Context): Promise<{ total: number; data: any[] }> =>
  ctx.http.json(`${API}/subjects`, { query: { type: 1, cat: 1001, sort: "rank", limit: PAGE, offset: (page - 1) * PAGE }, cacheSeconds: HOUR });
export const more = (page: number, total: number) => (page * PAGE < total ? String(page + 1) : null);

/**
 * Searching for the tag "漫画" would miss what isn't tagged. Without it, most of a page can be novels and volumes, so the next ones fill it.
 * With other tags it costs nothing, as those need an editor too.
 */
export async function gather(load: (page: number) => Promise<{ total: number; data: any[] }>, first: number, isWanted: (m: any) => boolean): Promise<{ found: any[]; cursor: string | null }> {
  const found: any[] = [];
  let cursor: string | null = String(first);
  for (let page = first; cursor && page < first + 4 && found.length < PAGE / 2; page++) {
    const { data, total } = await load(page);
    found.push(...data.filter(isWanted));
    cursor = more(page, total);
  }
  return { found, cursor };
}

/** Lists of related series say neither what is a novel nor other names, so each is asked for. */
export async function details(ids: number[], ctx: V.Context): Promise<any[]> {
  const found = await Promise.all(ids.map((id) => optional(get(`subjects/${id}`, 30 * DAY, ctx), null)));
  return found.filter(Boolean);
}
