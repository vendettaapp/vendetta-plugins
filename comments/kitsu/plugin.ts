import type * as V from "../../sdk/vendetta";
import { PAGE_SIZE } from "../../trackers/kitsu/api";
import { fetchReactions, toComment } from "../../trackers/kitsu/mapping";
import { query } from "../../trackers/kitsu/search";
import { fetchSeries, trackerLinks } from "../../trackers/kitsu/series";

const BEST_FIRST = "-upVotesCount";

const plugin: V.CommentsPlugin = {
  search: async (searchText, ctx) => (await query(searchText, {}, null, ctx)).items,
  links: async (series, ctx) => trackerLinks(await fetchSeries(series, ctx)).map((l) => l.url),

  async thread(series, _, ctx) {
    const m = await fetchSeries(series, ctx);
    return {
      id: `${BEST_FIRST}/${m.id}`, newest: `-createdAt/${m.id}`, url: `https://kitsu.app/manga/${m.slug}`,
      count: (await fetchReactions(m.id, BEST_FIRST, 0, ctx)).count,
    };
  },

  async comments(thread, cursor, ctx) {
    const [sort, series] = thread.split("/") as [string, string];
    const offset = Number(cursor ?? 0);
    const found = await fetchReactions(series, sort, offset, ctx);
    return { comments: found.data.filter((r) => r.reaction?.trim()).map(toComment), cursor: found.hasMore ? String(offset + PAGE_SIZE) : null };
  },
};
export default plugin;
