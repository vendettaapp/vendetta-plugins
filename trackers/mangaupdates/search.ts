import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { unique } from "../../shared/text";
import { DAY, thisYear } from "../../shared/time";
import { MATURE_GENRES, TYPES, ask, find, get, isFine, mature } from "./api";
import { detailedItem } from "./mapping";

export const genreList = async (ctx: V.Context): Promise<string[]> =>
  (await get("/genres", 7 * DAY, ctx)).map((g: any) => g.genre).filter((g: string) => mature(ctx) || !MATURE_GENRES.includes(g)).sort();

/** Those used the most. There are thousands. */
export const categoryList = (ctx: V.Context): Promise<string[]> =>
  ctx.memo(`categories ${mature(ctx)}`, DAY, async () => {
    const found = await Promise.all([1, 2, 3, 4].map((page) => ask("/categories/search", { orderby: "usage", perpage: 100, page }, DAY, ctx)));
    return found.flatMap((f) => f.results).map((r: any) => r.record.category as string).filter(isFine(ctx));
  });

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const [genres, tags] = await Promise.all([genreList(ctx), categoryList(ctx)]);
  const same = (list: string[]) => list.map((t) => option(t, t));
  return [
    {
      type: "select", id: "sort", title: "Sort by",
      options: [
        option("", "Best match"), option("list_reading", "Most read"), option("rating", "Highest rated"), option("week_pos", "Trending this week"), option("month1_pos", "Trending this month"),
        option("year_pos", "Trending this year"), option("list_wish", "Most wanted"), option("list_complete", "Most completed"), option("list_unfinished", "Most dropped"),
        option("year", "Newest"), option("date_added", "Recently added"), option("title", "Title"),
      ],
    },
    { type: "multiSelect", id: "genres", title: "Genres", options: same(genres), canExclude: true },
    { type: "multiSelect", id: "tags", title: "Tags", options: same([...tags].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))) },
    { type: "multiSelect", id: "type", title: "Type", options: same(TYPES), canExclude: true },
    { type: "select", id: "year", title: "Year", options: [option("", "Any"), ...same(Array.from({ length: thisYear() - 1949 }, (_, ago) => String(thisYear() + 1 - ago)))] },
    {
      type: "multiSelect", id: "translation", title: "Translation",
      options: [option("scanlated", "Completely translated"), option("some_releases", "Has releases"), option("no_releases", "No releases")],
    },
    { type: "select", id: "length", title: "Length", options: [option("", "Any"), option("no_oneshots", "No one-shots"), option("oneshots", "Only one-shots")] },
    { type: "toggle", id: "finished", title: "Finished where it comes from" },
    { type: "select", id: "licensed", title: "Licensed in English", options: [option("", "Any"), option("yes", "Yes"), option("no", "No")] },
    { type: "text", id: "magazine", title: "Magazine" },
    { type: "select", id: "letter", title: "Starts with", options: [option("", "Any"), ...same([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"])] },
    { type: "select", id: "in", title: "Search in", options: [option("", "Titles"), option("description", "Descriptions")] },
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  const words = text.trim() || undefined;
  const only = unique([...(f.include("translation") ?? []), f.choice("length"), f.on("finished") && "completed"]);
  const { list, next } = await find({
    search: words,
    stype: words ? f.choice("in") ?? "title" : undefined,
    // Without a text, the best match is the alphabet.
    orderby: f.choice("sort") ?? (words ? "score" : "list_reading"),
    genre: f.include("genres"), exclude_genre: f.exclude("genres"),
    category: f.include("tags"),
    type: f.include("type"), filter_types: f.exclude("type"),
    year: f.choice("year"), licensed: f.choice("licensed"), pubname: f.text("magazine"), letter: f.choice("letter"),
    filters: only.length ? only : undefined,
  }, ctx, Number(cursor ?? 1), 600);
  return { items: list.map(detailedItem), cursor: next };
}
