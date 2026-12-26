import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { unique } from "../../shared/text";
import { DAY, currentYear } from "../../shared/time";
import { MATURE_GENRES, TYPES, postCached, searchSeries, fetchJson, isCategoryAllowed, allowsMature } from "./api";
import { toDetailedItem } from "./mapping";

export const fetchGenreNames = async (ctx: V.Context): Promise<string[]> =>
  (await fetchJson("/genres", 7 * DAY, ctx)).map((g: any) => g.genre).filter((g: string) => allowsMature(ctx) || !MATURE_GENRES.includes(g)).sort();

/** Fetches the most used categories. There are thousands in total. */
export const fetchCategories = (ctx: V.Context): Promise<string[]> =>
  ctx.memo(`categories ${allowsMature(ctx)}`, DAY, async () => {
    const pages = await Promise.all([1, 2, 3, 4].map((page) => postCached("/categories/search", { orderby: "usage", perpage: 100, page }, DAY, ctx)));
    return pages.flatMap((f) => f.results).map((r: any) => r.record.category as string).filter(isCategoryAllowed(ctx));
  });

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const [genres, tags] = await Promise.all([fetchGenreNames(ctx), fetchCategories(ctx)]);
  const toOptions = (list: string[]) => list.map((t) => option(t, t));
  return [
    {
      type: "select", id: "sort", title: "Sort by",
      options: [
        option("", "Best match"), option("list_reading", "Most read"), option("rating", "Highest rated"), option("week_pos", "Trending this week"), option("month1_pos", "Trending this month"),
        option("year_pos", "Trending this year"), option("list_wish", "Most wanted"), option("list_complete", "Most completed"), option("list_unfinished", "Most dropped"),
        option("year", "Newest"), option("date_added", "Recently added"), option("title", "Title"),
      ],
    },
    { type: "multiSelect", id: "genres", title: "Genres", options: toOptions(genres), canExclude: true },
    { type: "multiSelect", id: "tags", title: "Tags", options: toOptions([...tags].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))) },
    { type: "multiSelect", id: "type", title: "Type", options: toOptions(TYPES), canExclude: true },
    {
      type: "select", id: "year", title: "Year",
      options: [option("", "Any"), ...toOptions(Array.from({ length: currentYear() - 1949 }, (_, ago) => String(currentYear() + 1 - ago)))],
    },
    {
      type: "multiSelect", id: "translation", title: "Translation",
      options: [option("scanlated", "Fully translated"), option("some_releases", "Has releases"), option("no_releases", "No releases")],
    },
    {
      type: "select", id: "length", title: "Length",
      options: [option("", "Any"), option("no_oneshots", "No one-shots"), option("oneshots", "Only one-shots")],
    },
    { type: "toggle", id: "finished", title: "Completed in country of origin" },
    { type: "select", id: "licensed", title: "Licensed in English", options: [option("", "Any"), option("yes", "Yes"), option("no", "No")] },
    { type: "text", id: "magazine", title: "Magazine" },
    { type: "select", id: "letter", title: "Starts with", options: [option("", "Any"), ...toOptions([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"])] },
    { type: "select", id: "in", title: "Search in", options: [option("", "Titles"), option("description", "Descriptions")] },
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const searchText = text.trim() || undefined;
  const extraFilters = unique([...(chosen.include("translation") ?? []), chosen.select("length"), chosen.toggle("finished") && "completed"]);
  const { list, next } = await searchSeries({
    search: searchText,
    stype: searchText ? chosen.select("in") ?? "title" : undefined,
    // Without a search text, sorting by score would be alphabetical.
    orderby: chosen.select("sort") ?? (searchText ? "score" : "list_reading"),
    genre: chosen.include("genres"), exclude_genre: chosen.exclude("genres"),
    category: chosen.include("tags"),
    type: chosen.include("type"), filter_types: chosen.exclude("type"),
    year: chosen.select("year"), licensed: chosen.select("licensed"), pubname: chosen.text("magazine"), letter: chosen.select("letter"),
    filters: extraFilters.length ? extraFilters : undefined,
  }, ctx, Number(cursor ?? 1), 600);
  return { items: list.map(toDetailedItem), cursor: next };
}
