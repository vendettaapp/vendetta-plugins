import type * as V from "../../sdk/vendetta";
import { TRACKERS } from "../../shared/links";
import { HOUR, isoTime } from "../../shared/time";
import { ask, rest } from "../../trackers/shikimori/api";
import { bbcode } from "../../trackers/shikimori/mapping";
import { query } from "../../trackers/shikimori/search";
import { say } from "../../trackers/shikimori/texts";

/** One more than a page has says that there are more. The site only has the newest first. */
const PAGE = 20;

const find = async (series: string, ctx: V.Context): Promise<any> =>
  (await ask(`{mangas(ids:"${Number(series)}",censored:false){malId url topic{id commentsCount} externalLinks{url}}}`, HOUR, ctx)).mangas[0];

const plugin: V.CommentsPlugin = {
  search: async (words, ctx) => (await query(words, {}, null, ctx)).items,

  async links(series, ctx) {
    const m = await find(series, ctx);
    return [...(m?.malId ? [TRACKERS.my_anime_list[1](String(m.malId))] : []), ...(m?.externalLinks ?? []).map((l: any) => l.url)];
  },

  async thread(series, _, ctx) {
    const m = await find(series, ctx);
    return m?.topic ? { id: String(m.topic.id), url: m.url, count: m.topic.commentsCount } : null;
  },

  async comments(thread, cursor, ctx) {
    const page = Number(cursor ?? 1);
    const found: any[] = await rest("comments", { commentable_id: Number(thread), commentable_type: "Topic", desc: 1, limit: PAGE, page }, 300, ctx);
    const comments = found.slice(0, PAGE)
      .map((c): V.Comment => ({ author: c.user?.nickname ?? say(ctx)("someone"), avatar: c.user?.image?.x80, text: bbcode(c.body ?? ""), createdAt: isoTime(c.created_at) }))
      .filter((c) => c.text);
    return { comments, cursor: found.length > PAGE ? String(page + 1) : null };
  },
};
export default plugin;
