import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { currentYear } from "../../shared/time";
import { DEMOGRAPHICS, DETAIL_FIELDS, GENRES, MATURE_GENRES, STATUS_NAMES, TYPE_NAMES, isTooShort, searchSeries, fetchRanking } from "./api";
import { displayTitle, genreNames, otherTitles, toDetailedItem, yearOf } from "./mapping";

const PAGE_SIZE = 50;
/** The site can't filter, so with filters the largest pages of the API are fetched, up to four of them. */
const FILTERED_PAGE_SIZES = { search: 100, ranking: 500 };
const MAX_FILTERED_PAGES = 4;
/** The types that have their own ranking on the site. */
const RANKINGS: Record<string, string> = { manga: "manga", manhwa: "manhwa", manhua: "manhua", one_shot: "oneshots", doujinshi: "doujin" };

export function filters(ctx: V.Context): V.Filter[] {
  const isAllowed = (genre: string) => ctx.settings.matureContent || !MATURE_GENRES.includes(genre);
  return [
    { type: "note", text: "MyAnimeList can only search by title. The other filters are applied to its results." },
    {
      type: "select", id: "sort", title: "Sort by (without search text)",
      options: [option("", "Most popular"), option("rated", "Highest rated"), option("favorite", "Most favorited")],
    },
    {
      type: "multiSelect", id: "genres", title: "Genres", canExclude: true,
      options: Object.entries(GENRES).flatMap(([group, names]) => names.filter(isAllowed).map((name) => option(name, name, group))),
    },
    { type: "select", id: "type", title: "Type", options: [option("", "Any"), ...Object.keys(RANKINGS).map((id) => option(id, TYPE_NAMES[id]!))] },
    { type: "select", id: "demographic", title: "Demographic", options: [option("", "Any"), ...DEMOGRAPHICS.map((d) => option(d, d))] },
    // Series that haven't started aren't in the rankings.
    {
      type: "select", id: "status", title: "Status",
      options: [option("", "Any"), ...Object.entries(STATUS_NAMES).filter(([id]) => id !== "not_yet_published").map(([id, title]) => option(id, title))],
    },
    { type: "range", id: "score", title: "Score", min: 0, max: 10 },
    { type: "range", id: "year", title: "Year", min: 1950, max: currentYear() + 1 },
  ];
}

/** Returns the tests that a series has to pass. */
function testsFor(chosen: ReturnType<typeof readFilters>): ((m: any) => boolean)[] {
  const tests: ((m: any) => boolean)[] = [];
  const [type, status, demographic] = [chosen.select("type"), chosen.select("status"), chosen.select("demographic")];
  const [included, excluded] = [chosen.include("genres"), chosen.exclude("genres")];
  if (type) tests.push((m) => m.media_type === type);
  if (status) tests.push((m) => m.status === status);
  if (demographic) tests.push((m) => genreNames(m).includes(demographic));
  if (included) tests.push((m) => included.every((g) => genreNames(m).includes(g)));
  if (excluded) tests.push((m) => !excluded.some((g) => genreNames(m).includes(g)));
  // Series without a score or a year become NaN, which is never in a range.
  for (const [id, valueOf] of [["score", (m: any) => m.mean], ["year", (m: any) => yearOf(m.start_date)]] as const) {
    const [min, max] = [chosen.min(id), chosen.max(id)];
    if (min !== undefined || max !== undefined) tests.push((m) => Number(valueOf(m)) >= (min ?? 0) && Number(valueOf(m)) <= (max ?? Infinity));
  }
  return tests;
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const [type, sort] = [chosen.select("type"), chosen.select("sort")];
  const tests = testsFor(chosen);
  const hasText = Boolean(text.trim());
  // Such a short text also finds many series without it.
  if (hasText && isTooShort(text)) tests.push((m) => [displayTitle(m), ...otherTitles(m)].some((t) => t.toLowerCase().includes(text.trim().toLowerCase())));
  const pageSize = tests.length ? FILTERED_PAGE_SIZES[hasText ? "search" : "ranking"] : PAGE_SIZE;
  // The rankings of all types contain few manhwa and hardly any manhua. The rankings of one type are sorted by score, so each page is sorted here.
  const ownRanking = type && (sort === "rated" || type !== "manga") ? RANKINGS[type] : undefined;
  const sortField = ownRanking && !hasText && sort !== "rated" ? (sort === "favorite" ? "num_favorites" : "num_list_users") : undefined;
  const ranking = ownRanking ?? (sort === "rated" ? "all" : sort ?? "bypopularity");

  // A filtered page of the site can fill several pages here.
  let [offset = 0, start = 0] = (cursor ?? "").split(":").map(Number);
  for (;;) {
    const page = hasText ? await searchSeries(text, offset, pageSize, ctx) : await fetchRanking(ranking, offset, pageSize, ctx, DETAIL_FIELDS);
    const matching = page.items.filter((m) => tests.every((test) => test(m)));
    if (sortField) matching.sort((a, b) => (b[sortField] ?? 0) - (a[sortField] ?? 0));
    const items = matching.slice(start, start + PAGE_SIZE).map(toDetailedItem);
    if (start + PAGE_SIZE < matching.length) return { items, cursor: `${offset}:${start + PAGE_SIZE}` };
    [offset, start] = [offset + pageSize, 0];
    // Without an end, the app would go through the whole ranking for a rare combination.
    const isCutOff = page.hasMore && tests.length > 0 && offset >= pageSize * MAX_FILTERED_PAGES;
    if (isCutOff) return { items, cursor: null, note: `MyAnimeList can't filter, so only its first ${offset} ${hasText ? "results" : "series"} were checked.` };
    if (items.length || !page.hasMore) return { items, cursor: page.hasMore ? String(offset) : null };
  }
}
