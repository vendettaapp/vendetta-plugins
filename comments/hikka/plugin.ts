import type * as V from "../../sdk/vendetta";
import { TRACKERS } from "../../shared/links";
import { isoTime } from "../../shared/time";
import { SITE, info, next, remembered } from "../../trackers/hikka/api";
import { text, votes } from "../../trackers/hikka/mapping";
import { query } from "../../trackers/hikka/search";
import { t } from "../../trackers/hikka/texts";

const plugin: V.CommentsPlugin = {
  search: async (words, ctx) => (await query(words, {}, null, ctx)).items,

  async links(series, ctx) {
    const m = await info(series, ctx);
    return [...(m.external ?? []).map((e: any) => e.url), ...(m.mal_id ? [TRACKERS.my_anime_list[1](String(m.mal_id))] : [])];
  },

  async thread(series, _, ctx) {
    const m = await info(series, ctx);
    // The number has reviews in it.
    const reviews = Object.values<number>(m.review_stats ?? {}).reduce((sum, n) => sum + n, 0);
    return { id: `best/${m.slug}`, newest: `new/${m.slug}`, url: `${SITE}/manga/${m.slug}`, count: Math.max(0, (m.comments_count ?? 0) - reviews) };
  },

  async comments(thread, cursor, ctx) {
    const [order, slug] = thread.split("/") as [string, string];
    const sort = order === "new" ? ["created:desc"] : ["vote_score:desc", "created:desc"];
    const found = await remembered(`/comments/manga/${encodeURIComponent(slug)}/list?page=${Number(cursor ?? 1)}&size=15`, { comment_type: "comment", sort }, 300, ctx);
    const comments = found.list.filter((c: any) => c.text && !c.hidden).map((c: any): V.Comment => ({
      author: c.author?.username ?? t("someone", ctx), avatar: c.author?.avatar ?? undefined, text: text(c.text), createdAt: isoTime(c.created), depth: Math.max(0, c.depth - 1), ...votes(c.vote_score),
    }));
    return { comments, cursor: next(found) };
  },
};
export default plugin;
