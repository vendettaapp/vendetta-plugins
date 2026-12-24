import type * as V from "../../sdk/vendetta";
import { hideSpoilers, unhtml } from "../../shared/text";
import { PAGE, ask, record } from "../../trackers/mangaupdates/api";
import { readDescription } from "../../trackers/mangaupdates/description";
import { time } from "../../trackers/mangaupdates/mapping";
import { query } from "../../trackers/mangaupdates/search";

const plugin: V.CommentsPlugin = {
  search: async (words, ctx) => (await query(words, {}, null, ctx)).items,
  links: async (series, ctx) => readDescription((await record(series, ctx)).description ?? "").links.map((l) => l.url),

  async thread(series, _, ctx) {
    const s = await record(series, ctx);
    return { id: `useful/${s.series_id}`, newest: `time_added/${s.series_id}`, url: s.url };
  },

  async comments(thread, cursor, ctx) {
    const [method, series] = thread.split("/") as [string, string];
    const page = Number(cursor ?? 1);
    const found = await ask(`/series/${series}/comments/search`, { method, perpage: PAGE, page }, 300, ctx);
    const comments = found.results.filter(({ record: c }: any) => c.content?.trim()).map(({ record: c, metadata }: any): V.Comment => ({
      author: c.author?.user_info?.username ?? "Someone", avatar: c.author?.user_info?.avatar?.url ?? undefined, title: c.subject ? unhtml(c.subject) : undefined,
      text: hideSpoilers(unhtml(c.content)), score: metadata?.author_series_rating ? `${metadata.author_series_rating}/10` : undefined, createdAt: time(c.time_added), likes: c.useful ?? undefined,
    }));
    return { comments, cursor: page * PAGE < found.total_hits ? String(page + 1) : null };
  },
};
export default plugin;
