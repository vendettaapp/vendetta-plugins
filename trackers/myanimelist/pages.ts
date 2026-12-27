import type * as V from "../../sdk/vendetta";
import { type SearchPage, fetchRanking } from "./api";
import { toSeriesItem } from "./mapping";

/** Lists that have their own page, with the site's ranking that they show. */
const LISTS: Record<string, { title: string; ranking: string; optional?: boolean; isIncluded?: (m: any) => boolean }> = {
  ongoing: { title: "Popular and Ongoing", ranking: "bypopularity", isIncluded: (m) => m.status === "currently_publishing" },
  rated: { title: "Highest Rated", ranking: "all" },
  popular: { title: "Most Popular", ranking: "bypopularity" },
  favorite: { title: "Most Favorited", ranking: "favorite" },
  manhwa: { title: "Top Manhwa", ranking: "manhwa" },
  manhua: { title: "Top Manhua", ranking: "manhua" },
  manga: { title: "Top Manga", ranking: "manga", optional: true },
  oneShots: { title: "Top One-shots", ranking: "oneshots", optional: true },
  doujinshi: { title: "Top Doujinshi", ranking: "doujin", optional: true },
};
/** Lists that leave out many series need larger pages. */
const pageSize = (id: string) => (LISTS[id]!.isIncluded ? 100 : 50);
/** The number of series in the ranking on the home page. */
const HOME_RANKING_SIZE = 5;

const openList = (id: string): V.Action => ({ type: "openPage", page: { id: "list", title: LISTS[id]!.title, params: { list: id } } });
const fetchList = async (id: string, offset: number, ctx: V.Context): Promise<SearchPage> => {
  const list = LISTS[id]!;
  const { items, hasMore: more } = await fetchRanking(list.ranking, offset, pageSize(id), ctx);
  return { items: items.filter(list.isIncluded ?? (() => true)), hasMore: more };
};

export function page(ref: V.PageRef): V.Page {
  if (ref.id === "home") return {
    title: "MyAnimeList",
    sections: [
      { id: "history", title: "Reading History", component: { type: "series", library: "history" } },
      ...Object.entries(LISTS).map(([id, l]): V.Section => ({
        id, title: l.title, optional: l.optional, placeholder: id === "rated" ? "ranking" : "rail", seeAll: openList(id),
      })),
    ],
  };
  const list = ref.id === "list" && LISTS[ref.params?.list ?? ""];
  if (!list) throw new Error(`MyAnimeList has no page called ${ref.id}`);
  return { title: list.title, sections: [{ id: "list", placeholder: "grid", endless: true }] };
}

export async function section(ref: V.PageRef, id: string, _selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  if (id === "list") {
    const offset = Number(cursor ?? 0);
    const list = ref.params!.list!;
    const { items, hasMore: more } = await fetchList(list, offset, ctx);
    return { component: { type: "series", layout: "grid", items: items.map((m) => toSeriesItem(m)) }, cursor: more ? String(offset + pageSize(list)) : null };
  }
  if (!(id in LISTS)) throw new Error(`MyAnimeList has no section called ${id}`);
  // A full page is fetched, because some of the series are filtered out.
  const { items } = await fetchList(id, 0, ctx);
  if (id === "rated") return { component: { type: "series", layout: "ranking", items: items.slice(0, HOME_RANKING_SIZE).map((m) => toSeriesItem(m)) } };
  return { component: { type: "series", items: items.slice(0, 20).map((m) => toSeriesItem(m)), ranked: id !== "ongoing" } };
}
