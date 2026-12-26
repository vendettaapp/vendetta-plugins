import type * as V from "../../sdk/vendetta";
import { TRACKER_SITES } from "../../shared/links";
import { toIsoTime } from "../../shared/time";
import { SITE, fetchSeries, nextPage, postCached } from "../../trackers/hikka/api";
import { toMarkdown, toVotes } from "../../trackers/hikka/mapping";
import { query } from "../../trackers/hikka/search";
import { translate } from "../../trackers/hikka/texts";

const plugin: V.CommentsPlugin = {
  search: async (searchText, ctx) => (await query(searchText, {}, null, ctx)).items,

  async links(series, ctx) {
    const manga = await fetchSeries(series, ctx);
    return [...(manga.external ?? []).map((e: any) => e.url), ...(manga.mal_id ? [TRACKER_SITES.my_anime_list[1](String(manga.mal_id))] : [])];
  },

  async thread(series, _, ctx) {
    const manga = await fetchSeries(series, ctx);
    // The comment count includes reviews, which are subtracted here.
    const reviews = Object.values<number>(manga.review_stats ?? {}).reduce((sum, n) => sum + n, 0);
    return {
      id: `best/${manga.slug}`, newest: `new/${manga.slug}`, url: `${SITE}/manga/${manga.slug}`,
      count: Math.max(0, (manga.comments_count ?? 0) - reviews),
    };
  },

  async comments(thread, cursor, ctx) {
    const [order, slug] = thread.split("/") as [string, string];
    const sort = order === "new" ? ["created:desc"] : ["vote_score:desc", "created:desc"];
    const found = await postCached(
      `/comments/manga/${encodeURIComponent(slug)}/list?page=${Number(cursor ?? 1)}&size=15`, { comment_type: "comment", sort }, 300, ctx,
    );
    const comments = found.list.filter((c: any) => c.text && !c.hidden).map((c: any): V.Comment => ({
      author: c.author?.username ?? translate("someone", ctx), avatar: c.author?.avatar ?? undefined, text: toMarkdown(c.text), createdAt: toIsoTime(c.created), depth: Math.max(0, c.depth - 1), ...toVotes(c.vote_score),
    }));
    return { comments, cursor: nextPage(found) };
  },
};
export default plugin;
