import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { languageName } from "../../shared/links";
import { unique } from "../../shared/text";
import { DAY, currentYear } from "../../shared/time";
import { API, DEMOGRAPHICS, STATUS_NAMES, TYPE_NAMES, isAllowed, searchSeries, allowsMature, contentRatings } from "./api";
import { categoryOf, toDetailedItem, genreNames, isGenre } from "./mapping";
import { isTagAllowed } from "./series";

interface TagList { ids: Map<string, number>; genres: V.FilterOption[]; tags: V.FilterOption[] }

/** Fetches all tags. Filters use names, because the app shows them and hides genres by name, but the API needs ids. */
export const fetchTags = (ctx: V.Context) =>
  ctx.memo(`tags:${allowsMature(ctx)}`, DAY, async (): Promise<TagList> => {
    const { data } = await ctx.http.json(`${API}/v1/tags`, { cacheSeconds: 7 * DAY });
    const usable = data.filter((t: any) => t.series_count && !t.merged_with).filter(isTagAllowed(ctx)).sort((a: any, b: any) => b.series_count - a.series_count);
    const ids = new Map<string, number>();
    for (const t of usable) if (!ids.has(t.name)) ids.set(t.name, t.id);
    const compareByTitle = (a: V.FilterOption, b: V.FilterOption) => (a.title < b.title ? -1 : 1);
    return {
      ids,
      genres: usable.filter((t: any) => t.is_genre).map((t: any) => option(t.name, t.name)).sort(compareByTitle),
      // Thousands of rare tags are left out of the filter. Links from a series page still find them.
      tags: usable.filter((t: any) => !isGenre(t) && !t.is_spoiler && t.series_count >= 100).map((t: any) => option(t.name, t.name, categoryOf(t)))
        .sort((a: V.FilterOption, b: V.FilterOption) => (a.group === b.group ? compareByTitle(a, b) : a.group! < b.group! ? -1 : 1)),
    };
  });

const CONTENT = [option("safe", "Safe"), option("suggestive", "Suggestive"), option("erotica", "Erotica"), option("pornographic", "Pornographic")];
const LANGUAGES = ["ja", "ko", "zh", "en", "fr", "de", "es", "es-la", "it", "pt", "pt-br", "pl", "ru", "id", "th", "vi", "tr", "ar"];

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const tags = await fetchTags(ctx);
  const year = currentYear();
  const languages = LANGUAGES.map((code) => option(code, languageName(code)!));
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
    { type: "multiSelect", id: "genres", title: "Genres", canExclude: true, options: tags.genres },
    { type: "multiSelect", id: "tags", title: "Tags", canExclude: true, options: tags.tags },
    { type: "toggle", id: "any", title: "Match any of the genres and tags" },
    { type: "multiSelect", id: "type", title: "Type", options: Object.entries(TYPE_NAMES).map(([id, title]) => option(id, title)) },
    { type: "select", id: "demographic", title: "Demographic", options: [option("", "Any"), ...DEMOGRAPHICS.map((d) => option(d, d))] },
    { type: "multiSelect", id: "status", title: "Status", canExclude: true, options: Object.entries(STATUS_NAMES).map(([id, title]) => option(id, title)) },
    { type: "range", id: "chapters", title: "Chapters", min: 0, max: 1000 },
    { type: "range", id: "volumes", title: "Volumes", min: 0, max: 120 },
    { type: "range", id: "score", title: "Score", min: 0, max: 100, step: 5 },
    { type: "range", id: "year", title: "Year", min: 1950, max: year + 1 },
    { type: "range", id: "finished", title: "Finished in", min: 1950, max: year },
    { type: "text", id: "staff", title: "Author or artist" },
    { type: "text", id: "publisher", title: "Publisher" },
    { type: "select", id: "licensed", title: "Licensed", options: [option("", "Any"), option("true", "Licensed"), option("false", "Not licensed")] },
    { type: "multiSelect", id: "original", title: "Original language", canExclude: true, options: languages },
    { type: "multiSelect", id: "available", title: "Officially available in", canExclude: true, options: languages },
    ...(allowsMature(ctx) ? [{ type: "multiSelect", id: "content", title: "Content rating", options: CONTENT } as const] : []),
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  // Random results need the same seed on every page.
  const [page, seed] = (cursor ?? `1 ${Math.random().toFixed(4)}`).split(" ");
  const tagNames = {
    included: [...(chosen.include("genres") ?? []), ...(chosen.include("tags") ?? [])],
    excluded: [...(chosen.exclude("genres") ?? []), ...(chosen.exclude("tags") ?? [])],
  };
  const demographic = chosen.select("demographic");
  const tagList = tagNames.included.length || tagNames.excluded.length || demographic ? await fetchTags(ctx) : undefined;
  const toTagIds = (list: string[]) => unique(list.map((n) => tagList?.ids.get(n)));
  // Unknown names are sent as they are. The API accepts exact names, but only for included tags.
  const isAny = chosen.toggle("any") && tagNames.included.length > 0;
  const includedTags = unique([...tagNames.included, !isAny && demographic]).map((n) => tagList?.ids.get(n) ?? n);
  // With "any", an included demographic would match on its own, so the other demographics are excluded instead.
  const otherDemographics = isAny && demographic ? DEMOGRAPHICS.filter((d) => d !== demographic) : [];
  const sort = chosen.select("sort") ?? (text.trim() ? undefined : "popularity_asc");
  const toDate = (year: number | undefined, monthAndDay: string) => (year === undefined ? undefined : `${year}-${monthAndDay}`);
  const excludesType = !chosen.include("type");
  const response = await searchSeries({
    q: text.trim() || undefined,
    page: Number(page),
    limit: 30,
    sort_by: sort,
    random_seed: sort === "random" ? seed : undefined,
    type: chosen.include("type"),
    type_not: excludesType ? "novel" : undefined,
    status: chosen.include("status"),
    status_not: chosen.exclude("status"),
    tag: includedTags.length ? includedTags : undefined,
    tag_not: toTagIds([...tagNames.excluded, ...otherDemographics]),
    tag_mode: isAny && includedTags.length > 1 ? "or" : undefined,
    staff: chosen.text("staff"),
    publisher: chosen.text("publisher"),
    is_licensed: chosen.select("licensed"),
    original_language: chosen.include("original"),
    original_language_not: chosen.exclude("original"),
    available_language: chosen.include("available"),
    available_language_not: chosen.exclude("available"),
    chapters_lower: chosen.min("chapters"),
    chapters_upper: chosen.max("chapters"),
    volumes_lower: chosen.min("volumes"),
    volumes_upper: chosen.max("volumes"),
    rating_lower: chosen.min("score"),
    rating_upper: chosen.max("score"),
    published_start_date_lower: toDate(chosen.min("year"), "01-01"),
    published_start_date_upper: toDate(chosen.max("year"), "12-31"),
    published_end_date_lower: toDate(chosen.min("finished"), "01-01"),
    published_end_date_upper: toDate(chosen.max("finished"), "12-31"),
    content_rating: allowsMature(ctx) ? chosen.include("content") : contentRatings(ctx),
  }, ctx, 600);
  return {
    items: response.data.filter(isAllowed(ctx)).filter((s: any) => !otherDemographics.length || genreNames(s).includes(demographic!)).map((s: any) => toDetailedItem(s, ctx)),
    cursor: response.pagination.next ? `${Number(page) + 1} ${seed}` : null,
  };
}
