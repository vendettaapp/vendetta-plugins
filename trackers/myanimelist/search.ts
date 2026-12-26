import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { DETAIL_FIELDS, STATUS_NAMES, TYPE_NAMES, searchSeries, fetchRanking } from "./api";
import { toDetailedItem } from "./mapping";

const PAGE_SIZE = 50;
/** The types that have their own ranking on the site. */
export const RANKINGS: Record<string, string> = { manga: "manga", manhwa: "manhwa", manhua: "manhua", one_shot: "oneshots", doujinshi: "doujin" };

export function filters(): V.Filter[] {
  return [
    { type: "note", text: "MyAnimeList can only search by title. The other filters are applied to its results." },
    {
      type: "select", id: "sort", title: "Sort by (without search text)",
      options: [option("", "Most popular"), option("rated", "Highest rated"), option("favorite", "Most favorited")],
    },
    { type: "select", id: "type", title: "Type", options: [option("", "Any"), ...Object.entries(TYPE_NAMES).map(([id, title]) => option(id, title))] },
    { type: "select", id: "status", title: "Status", options: [option("", "Any"), ...Object.entries(STATUS_NAMES).map(([id, title]) => option(id, title))] },
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const [type, status, sort] = [chosen.select("type"), chosen.select("status"), chosen.select("sort")];
  const ranking = sort === "rated" ? (type && RANKINGS[type]) || "all" : sort ?? "bypopularity";
  const matches = (m: any) => (!type || m.media_type === type) && (!status || m.status === status);
  // Filters are applied here, so up to four pages are fetched until something matches.
  let offset = Number(cursor ?? 0);
  for (let tries = 1; ; tries++) {
    const { items, hasMore: more } = text.trim()
      ? await searchSeries(text, offset, PAGE_SIZE, ctx)
      : await fetchRanking(ranking, offset, PAGE_SIZE, ctx, DETAIL_FIELDS);
    offset += PAGE_SIZE;
    const matching = items.filter(matches);
    if (matching.length || !more || tries === 4) return { items: matching.map(toDetailedItem), cursor: more ? String(offset) : null };
  }
}
