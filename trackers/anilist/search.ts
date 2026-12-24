import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { name, names } from "../../shared/graphql";
import { unique } from "../../shared/text";
import { DAY, thisYear } from "../../shared/time";
import { ALL_TYPES, DEMOGRAPHICS, DETAILS, SOURCES, STATUSES, allowed, countries, mature, media, remembered } from "./api";
import { detailedItem } from "./mapping";
import { isFine, isFineGenre } from "./series";

const CONTENT: V.Filter = { type: "select", id: "content", title: "Mature content", options: [option("", "Any"), option("true", "Only"), option("false", "None")] };

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const known = await remembered(
    `{GenreCollection MediaTagCollection{name category isAdult isGeneralSpoiler} ExternalLinkSourceCollection(type:STREAMING,mediaType:MANGA){id site language}}`,
    {}, DAY, ctx,
  );
  const groups = (category: string) => category.replace(/(?<!Sci)-/g, " · ");
  const byGroup = (a: V.FilterOption, b: V.FilterOption) => (a.group === b.group ? (a.title < b.title ? -1 : 1) : (a.group ?? "") < (b.group ?? "") ? -1 : 1);
  const now = thisYear();
  return [
    {
      type: "select", id: "sort", title: "Sort by",
      options: [
        option("", "Best match"), option("POPULARITY_DESC", "Most popular"), option("SCORE_DESC", "Highest rated"), option("TRENDING_DESC", "Trending"),
        option("FAVOURITES_DESC", "Most loved"), option("ID_DESC", "Latest"), option("START_DATE_DESC", "Newest"), option("START_DATE", "Oldest"),
        option("END_DATE_DESC", "Recently finished"), option("CHAPTERS_DESC", "Most chapters"), option("VOLUMES_DESC", "Most volumes"), option("TITLE_ENGLISH", "Title"),
      ],
    },
    { type: "multiSelect", id: "genres", title: "Genres", canExclude: true, options: known.GenreCollection.filter(isFineGenre(ctx)).map((g: string) => option(g, g)) },
    {
      type: "multiSelect", id: "tags", title: "Tags", canExclude: true,
      options: known.MediaTagCollection.filter((t: any) => t.category !== "Demographic" && !t.isGeneralSpoiler && isFine(ctx)(t))
        .map((t: any) => option(t.name, t.name, groups(t.category))).sort(byGroup),
    },
    { type: "multiSelect", id: "type", title: "Type", options: ALL_TYPES.slice(1) },
    { type: "select", id: "format", title: "Format", options: [option("", "Any"), option("MANGA", "Series"), option("ONE_SHOT", "One-shot")] },
    { type: "select", id: "demographic", title: "Demographic", options: [option("", "Any"), ...DEMOGRAPHICS.map((d) => option(d, d))] },
    { type: "multiSelect", id: "status", title: "Status", canExclude: true, options: Object.entries(STATUSES).map(([id, title]) => option(id, title)) },
    { type: "range", id: "chapters", title: "Chapters", min: 0, max: 1000 },
    { type: "range", id: "volumes", title: "Volumes", min: 0, max: 120 },
    { type: "range", id: "score", title: "Score", min: 0, max: 100, step: 5 },
    { type: "range", id: "year", title: "Year", min: 1950, max: now + 1 },
    { type: "range", id: "finished", title: "Finished in", min: 1950, max: now },
    { type: "multiSelect", id: "source", title: "Source", options: Object.entries(SOURCES).map(([id, title]) => option(id, title)) },
    {
      type: "multiSelect", id: "site", title: "Officially available on",
      options: known.ExternalLinkSourceCollection.map((s: any) => option(String(s.id), s.site, s.language ?? "Other")).sort(byGroup),
    },
    ...(mature(ctx) ? [CONTENT] : []),
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  const page = Number(cursor ?? 1);
  // The bounds themselves aren't part of what AniList finds.
  const above = (n?: number) => (n === undefined ? undefined : n - 1);
  const below = (n?: number) => (n === undefined ? undefined : n + 1);
  // Its dates are numbers such as 20260318, with zeros for what isn't known.
  const from = (year?: number) => (year === undefined ? undefined : Number(`${year - 1}1231`));
  const to = (year?: number) => (year === undefined ? undefined : Number(`${year + 1}0000`));
  const texts = (list?: (string | undefined)[]) => (list?.some(Boolean) ? unique(list) : undefined);
  const sites = (f.include("site") ?? []).map(Number).filter(Number.isInteger);
  const args = {
    search: text.trim() || undefined,
    sort: name(f.choice("sort") ?? (text.trim() ? "SEARCH_MATCH" : "POPULARITY_DESC")),
    genre_in: texts(f.include("genres")),
    genre_not_in: texts(f.exclude("genres")),
    tag_in: texts([...(f.include("tags") ?? []), f.choice("demographic")]),
    tag_not_in: texts(f.exclude("tags")),
    countryOfOrigin_in: countries(f.include("type") ?? []),
    format: name(f.choice("format")),
    status_in: names(f.include("status")),
    status_not_in: names(f.exclude("status")),
    chapters_greater: above(f.min("chapters")),
    chapters_lesser: below(f.max("chapters")),
    volumes_greater: above(f.min("volumes")),
    volumes_lesser: below(f.max("volumes")),
    averageScore_greater: above(f.min("score")),
    averageScore_lesser: below(f.max("score")),
    startDate_greater: from(f.min("year")),
    startDate_lesser: to(f.max("year")),
    endDate_greater: from(f.min("finished")),
    endDate_lesser: to(f.max("finished")),
    source_in: names(f.include("source")),
    licensedById_in: sites.length ? sites : undefined,
    isAdult: !mature(ctx) ? false : f.choice("content") ? f.choice("content") === "true" : undefined,
  };
  const found = (await remembered(`query($page:Int){Page(page:$page,perPage:30){pageInfo{hasNextPage} ${media(args, ctx)}{${DETAILS}}}}`, { page }, 600, ctx)).Page;
  return { items: found.media.filter(allowed(ctx)).map(detailedItem), cursor: found.pageInfo.hasNextPage ? String(page + 1) : null };
}
