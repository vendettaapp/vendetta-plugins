import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { language } from "../../shared/links";
import { unique } from "../../shared/text";
import { DAY, thisYear } from "../../shared/time";
import { API, DEMOGRAPHICS, STATUSES, TYPES, allowed, find, mature, ratings } from "./api";
import { categoryOf, detailedItem, genres, isGenre } from "./mapping";
import { isFine } from "./series";

interface Tags { ids: Map<string, number>; genres: V.FilterOption[]; tags: V.FilterOption[] }

/** The filters know tags by name, because the app shows those and matches hidden genres by them. MangaBaka wants numbers. */
export const tagList = (ctx: V.Context) =>
  ctx.memo(`tags:${mature(ctx)}`, DAY, async (): Promise<Tags> => {
    const { data } = await ctx.http.json(`${API}/v1/tags`, { cacheSeconds: 7 * DAY });
    const usable = data.filter((t: any) => t.series_count && !t.merged_with).filter(isFine(ctx)).sort((a: any, b: any) => b.series_count - a.series_count);
    const ids = new Map<string, number>();
    for (const t of usable) if (!ids.has(t.name)) ids.set(t.name, t.id);
    const byName = (a: V.FilterOption, b: V.FilterOption) => (a.title < b.title ? -1 : 1);
    return {
      ids,
      genres: usable.filter((t: any) => t.is_genre).map((t: any) => option(t.name, t.name)).sort(byName),
      // Thousands of others are on a handful of series each. They still work where a series links to them.
      tags: usable.filter((t: any) => !isGenre(t) && !t.is_spoiler && t.series_count >= 100).map((t: any) => option(t.name, t.name, categoryOf(t)))
        .sort((a: V.FilterOption, b: V.FilterOption) => (a.group === b.group ? byName(a, b) : a.group! < b.group! ? -1 : 1)),
    };
  });

const CONTENT = [option("safe", "Safe"), option("suggestive", "Suggestive"), option("erotica", "Erotica"), option("pornographic", "Pornographic")];
const LANGUAGES = ["ja", "ko", "zh", "en", "fr", "de", "es", "es-la", "it", "pt", "pt-br", "pl", "ru", "id", "th", "vi", "tr", "ar"];

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const known = await tagList(ctx);
  const now = thisYear();
  const languages = LANGUAGES.map((code) => option(code, language(code)!));
  return [
    {
      type: "select", id: "sort", title: "Sort by",
      options: [
        option("", "Best match"), option("popularity_asc", "Most popular"), option("score_desc", "Highest rated"), option("trending_7d", "Trending this week"),
        option("trending_30d", "Trending this month"), option("latest", "Latest"), option("published_start_date_desc", "Newest"), option("published_start_date_asc", "Oldest"),
        option("published_end_date_desc", "Recently finished"), option("chapters_desc", "Most chapters"), option("chapters_asc", "Fewest chapters"),
        option("volumes_desc", "Most volumes"), option("volumes_asc", "Fewest volumes"), option("random", "Random"),
      ],
    },
    { type: "multiSelect", id: "genres", title: "Genres", canExclude: true, options: known.genres },
    { type: "multiSelect", id: "tags", title: "Tags", canExclude: true, options: known.tags },
    { type: "toggle", id: "any", title: "Any of these genres and tags" },
    { type: "multiSelect", id: "type", title: "Type", options: Object.entries(TYPES).map(([id, title]) => option(id, title)) },
    { type: "select", id: "demographic", title: "Demographic", options: [option("", "Any"), ...DEMOGRAPHICS.map((d) => option(d, d))] },
    { type: "multiSelect", id: "status", title: "Status", canExclude: true, options: Object.entries(STATUSES).map(([id, title]) => option(id, title)) },
    { type: "range", id: "chapters", title: "Chapters", min: 0, max: 1000 },
    { type: "range", id: "volumes", title: "Volumes", min: 0, max: 120 },
    { type: "range", id: "score", title: "Score", min: 0, max: 100, step: 5 },
    { type: "range", id: "year", title: "Year", min: 1950, max: now + 1 },
    { type: "range", id: "finished", title: "Finished in", min: 1950, max: now },
    { type: "text", id: "staff", title: "Author or artist" },
    { type: "text", id: "publisher", title: "Publisher" },
    { type: "select", id: "licensed", title: "Licensed", options: [option("", "Any"), option("true", "Licensed"), option("false", "Not licensed")] },
    { type: "multiSelect", id: "original", title: "Original language", canExclude: true, options: languages },
    { type: "multiSelect", id: "available", title: "Officially available in", canExclude: true, options: languages },
    ...(mature(ctx) ? [{ type: "multiSelect", id: "content", title: "Content rating", options: CONTENT } as const] : []),
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  // Random results need the same seed on every page.
  const [page, seed] = (cursor ?? `1 ${Math.random().toFixed(4)}`).split(" ");
  const names = { with: [...(f.include("genres") ?? []), ...(f.include("tags") ?? [])], without: [...(f.exclude("genres") ?? []), ...(f.exclude("tags") ?? [])] };
  const demographic = f.choice("demographic");
  const known = names.with.length || names.without.length || demographic ? await tagList(ctx) : undefined;
  const ids = (list: string[]) => unique(list.map((n) => known?.ids.get(n)));
  // MangaBaka takes names as well, though only exact ones and only to include.
  const isAny = f.on("any") && names.with.length > 0;
  const wanted = unique([...names.with, !isAny && demographic]).map((n) => known?.ids.get(n) ?? n);
  // With "any", a demographic would be one more that is enough, so rule out the others instead.
  const others = isAny && demographic ? DEMOGRAPHICS.filter((d) => d !== demographic) : [];
  const sort = f.choice("sort") ?? (text.trim() ? undefined : "popularity_asc");
  const day = (year: number | undefined, end: string) => (year === undefined ? undefined : `${year}-${end}`);
  const excludesType = !f.include("type");
  const found = await find({
    q: text.trim() || undefined,
    page: Number(page),
    limit: 30,
    sort_by: sort,
    random_seed: sort === "random" ? seed : undefined,
    type: f.include("type"),
    type_not: excludesType ? "novel" : undefined,
    status: f.include("status"),
    status_not: f.exclude("status"),
    tag: wanted.length ? wanted : undefined,
    tag_not: ids([...names.without, ...others]),
    tag_mode: isAny && wanted.length > 1 ? "or" : undefined,
    staff: f.text("staff"),
    publisher: f.text("publisher"),
    is_licensed: f.choice("licensed"),
    original_language: f.include("original"),
    original_language_not: f.exclude("original"),
    available_language: f.include("available"),
    available_language_not: f.exclude("available"),
    chapters_lower: f.min("chapters"),
    chapters_upper: f.max("chapters"),
    volumes_lower: f.min("volumes"),
    volumes_upper: f.max("volumes"),
    rating_lower: f.min("score"),
    rating_upper: f.max("score"),
    published_start_date_lower: day(f.min("year"), "01-01"),
    published_start_date_upper: day(f.max("year"), "12-31"),
    published_end_date_lower: day(f.min("finished"), "01-01"),
    published_end_date_upper: day(f.max("finished"), "12-31"),
    content_rating: mature(ctx) ? f.include("content") : ratings(ctx),
  }, ctx, 600);
  return {
    items: found.data.filter(allowed(ctx)).filter((s: any) => !others.length || genres(s).includes(demographic!)).map((s: any) => detailedItem(s, ctx)),
    cursor: found.pagination.next ? `${Number(page) + 1} ${seed}` : null,
  };
}
