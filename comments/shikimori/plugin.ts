import type * as V from "../../sdk/vendetta";
import { TRACKER_SITES } from "../../shared/links";
import { HOUR, toIsoTime } from "../../shared/time";
import { runCachedQuery, fetchRest } from "../../trackers/shikimori/api";
import { bbcodeToMarkdown } from "../../trackers/shikimori/mapping";
import { query } from "../../trackers/shikimori/search";
import { translator } from "../../trackers/shikimori/texts";

/** The API returns one item more than requested if there is another page. It only sorts by newest. */
const PAGE_SIZE = 20;

const fetchManga = async (series: string, ctx: V.Context): Promise<any> =>
  (await runCachedQuery(`{mangas(ids:"${Number(series)}",censored:false){malId url topic{id commentsCount} externalLinks{url}}}`, HOUR, ctx)).mangas[0];

const plugin: V.CommentsPlugin = {
  search: async (searchText, ctx) => (await query(searchText, {}, null, ctx)).items,

  async links(series, ctx) {
    const manga = await fetchManga(series, ctx);
    return [...(manga?.malId ? [TRACKER_SITES.my_anime_list[1](String(manga.malId))] : []), ...(manga?.externalLinks ?? []).map((l: any) => l.url)];
  },

  async thread(series, _, ctx) {
    const manga = await fetchManga(series, ctx);
    return manga?.topic ? { id: String(manga.topic.id), url: manga.url, count: manga.topic.commentsCount } : null;
  },

  async comments(thread, cursor, ctx) {
    const page = Number(cursor ?? 1);
    const found: any[] = await fetchRest("comments", { commentable_id: Number(thread), commentable_type: "Topic", desc: 1, limit: PAGE_SIZE, page }, 300, ctx);
    const comments = found.slice(0, PAGE_SIZE)
      .map((c): V.Comment => ({
        author: c.user?.nickname ?? translator(ctx)("someone"), avatar: c.user?.image?.x80, text: bbcodeToMarkdown(c.body ?? ""),
        createdAt: toIsoTime(c.created_at),
      }))
      .filter((c) => c.text);
    return { comments, cursor: found.length > PAGE_SIZE ? String(page + 1) : null };
  },
};
export default plugin;
