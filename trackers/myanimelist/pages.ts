import type * as V from "../../sdk/vendetta";
import { type Found, ranking } from "./api";
import { item } from "./mapping";

/** Lists with a page of their own, by the site's rankings. */
const LISTS: Record<string, { title: string; ranking: string; optional?: boolean; fits?: (m: any) => boolean }> = {
  ongoing: { title: "Popular and Ongoing", ranking: "bypopularity", fits: (m) => m.status === "currently_publishing" },
  rated: { title: "Highest Rated", ranking: "all" },
  popular: { title: "Most Popular", ranking: "bypopularity" },
  favorite: { title: "Most Favorited", ranking: "favorite" },
  manhwa: { title: "Top Manhwa", ranking: "manhwa" },
  manhua: { title: "Top Manhua", ranking: "manhua" },
  manga: { title: "Top Manga", ranking: "manga", optional: true },
  oneShots: { title: "Top One-shots", ranking: "oneshots", optional: true },
  doujinshi: { title: "Top Doujinshi", ranking: "doujin", optional: true },
};
const PER_PAGE = 50;
/** How many the ranking on home has. */
const BEST = 5;

const open = (id: string): V.Action => ({ type: "openPage", page: { id: "list", title: LISTS[id]!.title, params: { list: id } } });
const load = async (id: string, offset: number, limit: number, ctx: V.Context): Promise<Found> => {
  const list = LISTS[id]!;
  const { items, more } = await ranking(list.ranking, offset, limit, ctx);
  return { items: items.filter(list.fits ?? (() => true)), more };
};

export function page(ref: V.PageRef): V.Page {
  if (ref.id === "home") return {
    title: "MyAnimeList",
    sections: [
      { id: "history", title: "Continue Reading", component: { type: "series", library: "history" } },
      ...Object.entries(LISTS).map(([id, l]): V.Section => ({ id, title: l.title, optional: l.optional, placeholder: id === "rated" ? "ranking" : "rail", seeAll: open(id) })),
    ],
  };
  const list = ref.id === "list" && LISTS[ref.params?.list ?? ""];
  if (!list) throw new Error(`MyAnimeList has no page called ${ref.id}`);
  return { title: list.title, sections: [{ id: "list", placeholder: "grid", endless: true }] };
}

export async function section(ref: V.PageRef, id: string, _selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  if (id === "list") {
    const offset = Number(cursor ?? 0);
    const { items, more } = await load(ref.params!.list!, offset, PER_PAGE, ctx);
    return { component: { type: "series", layout: "grid", items: items.map((m) => item(m)) }, cursor: more ? String(offset + PER_PAGE) : null };
  }
  if (!(id in LISTS)) throw new Error(`MyAnimeList has no section called ${id}`);
  // Enough of them that some are left after picking.
  const { items } = await load(id, 0, PER_PAGE, ctx);
  if (id === "rated") return { component: { type: "series", layout: "ranking", items: items.slice(0, BEST).map((m) => item(m)) } };
  return { component: { type: "series", items: items.slice(0, 20).map((m) => item(m)), ranked: id !== "ongoing" } };
}
