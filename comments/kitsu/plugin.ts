import type * as V from "../../sdk/vendetta";
import { PAGE } from "../../trackers/kitsu/api";
import { reactionsTo, voted } from "../../trackers/kitsu/mapping";
import { query } from "../../trackers/kitsu/search";
import { record, trackers } from "../../trackers/kitsu/series";

const BEST = "-upVotesCount";

const plugin: V.CommentsPlugin = {
  search: async (words, ctx) => (await query(words, {}, null, ctx)).items,
  links: async (series, ctx) => trackers(await record(series, ctx)).map((l) => l.url),

  async thread(series, _, ctx) {
    const m = await record(series, ctx);
    return { id: `${BEST}/${m.id}`, newest: `-createdAt/${m.id}`, url: `https://kitsu.app/manga/${m.slug}`, count: (await reactionsTo(m.id, BEST, 0, ctx)).count };
  },

  async comments(thread, cursor, ctx) {
    const [sort, series] = thread.split("/") as [string, string];
    const offset = Number(cursor ?? 0);
    const found = await reactionsTo(series, sort, offset, ctx);
    return { comments: found.data.filter((r) => r.reaction?.trim()).map(voted), cursor: found.more ? String(offset + PAGE) : null };
  },
};
export default plugin;
