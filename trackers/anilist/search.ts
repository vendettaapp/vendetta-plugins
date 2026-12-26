import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { enumValue, enumValues } from "../../shared/graphql";
import { unique } from "../../shared/text";
import { DAY, currentYear } from "../../shared/time";
import { ALL_TYPES, DEMOGRAPHICS, DETAIL_FIELDS, SOURCES, STATUSES, isAllowed, countriesOfTypes, allowsMature, mediaQuery, runCachedQuery } from "./api";
import { toDetailedItem } from "./mapping";
import { isTagAllowed, isGenreAllowed } from "./series";

const CONTENT_FILTER: V.Filter = {
  type: "select", id: "content", title: "Mature content", options: [option("", "Any"), option("true", "Only"), option("false", "None")],
};

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const collections = await runCachedQuery(
    `{GenreCollection MediaTagCollection{name category isAdult isGeneralSpoiler} ExternalLinkSourceCollection(type:STREAMING,mediaType:MANGA){id site language}}`,
    {}, DAY, ctx,
  );
  const formatGroup = (category: string) => category.replace(/(?<!Sci)-/g, " · ");
  const compareByGroup = (a: V.FilterOption, b: V.FilterOption) =>
    (a.group === b.group ? (a.title < b.title ? -1 : 1) : (a.group ?? "") < (b.group ?? "") ? -1 : 1);
  const year = currentYear();
  return [
    {
      type: "select", id: "sort", title: "Sort by",
      options: [
        option("", "Best match"), option("POPULARITY_DESC", "Most popular"), option("SCORE_DESC", "Highest rated"), option("TRENDING_DESC", "Trending"),
        option("FAVOURITES_DESC", "Most favorited"), option("ID_DESC", "Latest"), option("START_DATE_DESC", "Newest"), option("START_DATE", "Oldest"),
        option("END_DATE_DESC", "Recently finished"), option("CHAPTERS_DESC", "Most chapters"), option("VOLUMES_DESC", "Most volumes"), option("TITLE_ENGLISH", "Title"),
      ],
    },
    {
      type: "multiSelect", id: "genres", title: "Genres", canExclude: true,
      options: collections.GenreCollection.filter(isGenreAllowed(ctx)).map((g: string) => option(g, g)),
    },
    {
      type: "multiSelect", id: "tags", title: "Tags", canExclude: true,
      options: collections.MediaTagCollection.filter((t: any) => t.category !== "Demographic" && !t.isGeneralSpoiler && isTagAllowed(ctx)(t))
        .map((t: any) => option(t.name, t.name, formatGroup(t.category))).sort(compareByGroup),
    },
    { type: "multiSelect", id: "type", title: "Type", options: ALL_TYPES.slice(1) },
    { type: "select", id: "format", title: "Format", options: [option("", "Any"), option("MANGA", "Series"), option("ONE_SHOT", "One-shot")] },
    { type: "select", id: "demographic", title: "Demographic", options: [option("", "Any"), ...DEMOGRAPHICS.map((d) => option(d, d))] },
    { type: "multiSelect", id: "status", title: "Status", canExclude: true, options: Object.entries(STATUSES).map(([id, title]) => option(id, title)) },
    { type: "range", id: "chapters", title: "Chapters", min: 0, max: 1000 },
    { type: "range", id: "volumes", title: "Volumes", min: 0, max: 120 },
    { type: "range", id: "score", title: "Score", min: 0, max: 100, step: 5 },
    { type: "range", id: "year", title: "Year", min: 1950, max: year + 1 },
    { type: "range", id: "finished", title: "Finished in", min: 1950, max: year },
    { type: "multiSelect", id: "source", title: "Source", options: Object.entries(SOURCES).map(([id, title]) => option(id, title)) },
    {
      type: "multiSelect", id: "site", title: "Officially available on",
      options: collections.ExternalLinkSourceCollection.map((s: any) => option(String(s.id), s.site, s.language ?? "Other")).sort(compareByGroup),
    },
    ...(allowsMature(ctx) ? [CONTENT_FILTER] : []),
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const page = Number(cursor ?? 1);
  // AniList's bounds are exclusive.
  const exclusiveMin = (n?: number) => (n === undefined ? undefined : n - 1);
  const exclusiveMax = (n?: number) => (n === undefined ? undefined : n + 1);
  // Dates are numbers such as 20260318, with zeros for unknown parts.
  const afterYearStart = (year?: number) => (year === undefined ? undefined : Number(`${year - 1}1231`));
  const beforeYearEnd = (year?: number) => (year === undefined ? undefined : Number(`${year + 1}0000`));
  const nonEmptyList = (list?: (string | undefined)[]) => (list?.some(Boolean) ? unique(list) : undefined);
  const siteIds = (chosen.include("site") ?? []).map(Number).filter(Number.isInteger);
  const args = {
    search: text.trim() || undefined,
    sort: enumValue(chosen.select("sort") ?? (text.trim() ? "SEARCH_MATCH" : "POPULARITY_DESC")),
    genre_in: nonEmptyList(chosen.include("genres")),
    genre_not_in: nonEmptyList(chosen.exclude("genres")),
    tag_in: nonEmptyList([...(chosen.include("tags") ?? []), chosen.select("demographic")]),
    tag_not_in: nonEmptyList(chosen.exclude("tags")),
    countryOfOrigin_in: countriesOfTypes(chosen.include("type") ?? []),
    format: enumValue(chosen.select("format")),
    status_in: enumValues(chosen.include("status")),
    status_not_in: enumValues(chosen.exclude("status")),
    chapters_greater: exclusiveMin(chosen.min("chapters")),
    chapters_lesser: exclusiveMax(chosen.max("chapters")),
    volumes_greater: exclusiveMin(chosen.min("volumes")),
    volumes_lesser: exclusiveMax(chosen.max("volumes")),
    averageScore_greater: exclusiveMin(chosen.min("score")),
    averageScore_lesser: exclusiveMax(chosen.max("score")),
    startDate_greater: afterYearStart(chosen.min("year")),
    startDate_lesser: beforeYearEnd(chosen.max("year")),
    endDate_greater: afterYearStart(chosen.min("finished")),
    endDate_lesser: beforeYearEnd(chosen.max("finished")),
    source_in: enumValues(chosen.include("source")),
    licensedById_in: siteIds.length ? siteIds : undefined,
    isAdult: !allowsMature(ctx) ? false : chosen.select("content") ? chosen.select("content") === "true" : undefined,
  };
  const results = (await runCachedQuery(
    `query($page:Int){Page(page:$page,perPage:30){pageInfo{hasNextPage} ${mediaQuery(args, ctx)}{${DETAIL_FIELDS}}}}`, { page }, 600, ctx,
  )).Page;
  return { items: results.media.filter(isAllowed(ctx)).map(toDetailedItem), cursor: results.pageInfo.hasNextPage ? String(page + 1) : null };
}
