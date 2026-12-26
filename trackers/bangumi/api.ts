import type * as V from "../../sdk/vendetta";
import { withFallback } from "../../shared/errors";
import { DAY, HOUR } from "../../shared/time";
import type { TextKey } from "./texts";

// API documentation: https://bangumi.github.io/api and https://github.com/bangumi/api (as of December 2026).
export const API = "https://api.bgm.tv/v0";
export const SITE = "https://bangumi.tv";

export const GENRES: TextKey[] = [
  "恋爱", "战斗", "奇幻", "搞笑", "日常", "校园", "冒险", "异世界", "悬疑", "推理", "科幻", "剧情", "恐怖", "惊悚", "百合", "后宫", "历史", "运动", "音乐", "美食", "职场", "游戏", "穿越", "机战",
  "军事", "现实", "爱情", "都市", "武侠", "仙侠", "玄幻",
];
export const AUDIENCES: TextKey[] = ["少年", "少女", "青年", "女性", "儿童", "一般向", "BL", "GL", "TL", "乙女", "名著", "无cp"];
export const SOURCES: TextKey[] = ["原创", "小说改", "游戏改", "动画改", "影视改", "漫画改"];
export const REGIONS: Record<string, TextKey> = { JP: "日本", KR: "韩国", CN: "中国", TW: "台湾", HK: "香港" };
export const LANGUAGES: Record<string, string> = { JP: "ja", KR: "ko", CN: "zh", TW: "zh-tw", HK: "zh-hk" };

export const allowsMature = (ctx: V.Context) => ctx.settings.matureContent;

/** Fetches with the user's login, and fails without one. */
export const fetchAsUser = <T>(path: string, ctx: V.Context, options: V.RequestOptions = {}): Promise<T> => ctx.http.json(`${API}/${path}`, options);

/** Fetches without a login first. A 404 can mean that the entry is for adults, which Bangumi only shows to signed-in users. */
export async function fetchJson(path: string, cacheSeconds: number, ctx: V.Context): Promise<any> {
  try {
    return await ctx.http.json(`${API}/${path}`, { cacheSeconds });
  } catch (e: any) {
    if (e.status !== 404) throw e;
    return fetchAsUser(`${path}?viewer`, ctx).catch(() => Promise.reject(e));
  }
}

export const PAGE_SIZE = 20;
export interface SearchOptions { keyword?: string; sort: string; metaTags?: string[]; filter?: Record<string, unknown> }
/** Searches for books. `total` includes novels, which the API can't exclude. */
export const searchSeries = ({ keyword = "", sort, metaTags, filter }: SearchOptions, page: number, cacheSeconds: number, ctx: V.Context): Promise<{ total: number; data: any[] }> => {
  const rankFilter = sort === "rank" || sort === "score" ? { rank: [">0"] } : {};
  const body = JSON.stringify({ keyword, sort, filter: { type: [1], ...rankFilter, ...(metaTags?.length ? { meta_tags: metaTags } : {}), ...filter } });
  const options = { method: "POST", headers: { "content-type": "application/json" }, body };
  const query = `limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`;
  return ctx.memo(`${allowsMature(ctx)} ${query} ${body}`, cacheSeconds, async () => {
    const searchPublic = () => ctx.http.json(`${API}/search/subjects?${query}`, options);
    return allowsMature(ctx) ? fetchAsUser<any>(`search/subjects?viewer&${query}`, ctx, options).catch(searchPublic) : searchPublic();
  });
};
/** Fetches the ranking without filtering by tag, because many popular series have no editor's tag. */
export const fetchRanking = (page: number, ctx: V.Context): Promise<{ total: number; data: any[] }> =>
  ctx.http.json(`${API}/subjects`, { query: { type: 1, cat: 1001, sort: "rank", limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }, cacheSeconds: HOUR });
export const nextPage = (page: number, total: number) => (page * PAGE_SIZE < total ? String(page + 1) : null);

/**
 * Fetches pages until enough series can be shown. Searching for the tag "漫画" would miss series without tags,
 * and without that tag most of a page can be novels and volumes.
 */
export async function collectPages(fetchPage: (page: number) => Promise<{ total: number; data: any[] }>, firstPage: number, canShow: (m: any) => boolean): Promise<{ series: any[]; cursor: string | null }> {
  const series: any[] = [];
  let cursor: string | null = String(firstPage);
  for (let page = firstPage; cursor && page < firstPage + 4 && series.length < PAGE_SIZE / 2; page++) {
    const { data, total } = await fetchPage(page);
    series.push(...data.filter(canShow));
    cursor = nextPage(page, total);
  }
  return { series, cursor };
}

/** Fetches each series separately, because lists of related series contain neither the format nor other titles. */
export async function fetchSeriesByIds(ids: number[], ctx: V.Context): Promise<any[]> {
  const series = await Promise.all(ids.map((id) => withFallback(fetchJson(`subjects/${id}`, 30 * DAY, ctx), null)));
  return series.filter(Boolean);
}
