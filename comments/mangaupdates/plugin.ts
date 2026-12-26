import type * as V from "../../sdk/vendetta";
import { convertSpoilerQuotes, htmlToMarkdown } from "../../shared/text";
import { PAGE_SIZE, postCached, fetchSeries } from "../../trackers/mangaupdates/api";
import { readDescription } from "../../trackers/mangaupdates/description";
import { toTime } from "../../trackers/mangaupdates/mapping";
import { query } from "../../trackers/mangaupdates/search";

const plugin: V.CommentsPlugin = {
  search: async (searchText, ctx) => (await query(searchText, {}, null, ctx)).items,
  links: async (series, ctx) => readDescription((await fetchSeries(series, ctx)).description ?? "").links.map((l) => l.url),

  async thread(series, _, ctx) {
    const s = await fetchSeries(series, ctx);
    return { id: `useful/${s.series_id}`, newest: `time_added/${s.series_id}`, url: s.url };
  },

  async comments(thread, cursor, ctx) {
    const [method, series] = thread.split("/") as [string, string];
    const page = Number(cursor ?? 1);
    const found = await postCached(`/series/${series}/comments/search`, { method, perpage: PAGE_SIZE, page }, 300, ctx);
    const comments = found.results.filter(({ record: c }: any) => c.content?.trim()).map(({ record: c, metadata }: any): V.Comment => ({
      author: c.author?.user_info?.username ?? "Someone", avatar: c.author?.user_info?.avatar?.url ?? undefined, title: c.subject ? htmlToMarkdown(c.subject) : undefined,
      text: convertSpoilerQuotes(htmlToMarkdown(c.content)), score: metadata?.author_series_rating ? `${metadata.author_series_rating}/10` : undefined, createdAt: toTime(c.time_added), likes: c.useful ?? undefined,
    }));
    return { comments, cursor: page * PAGE_SIZE < found.total_hits ? String(page + 1) : null };
  },
};
export default plugin;
