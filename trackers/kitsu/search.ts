import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { formatCompact } from "../../shared/numbers";
import { unique } from "../../shared/text";
import { DAY, currentYear } from "../../shared/time";
import { DEMOGRAPHICS, DETAILS_QUERY, GENRES, type Resource, PAGE_SIZE, STATUSES, TYPES, isAllowed, searchSeries, fetchResources, allowsMature, subtypeFilter } from "./api";
import { toDetailedItem } from "./mapping";
import { isCategoryAllowed } from "./series";

export const toSlug = (title: string) => title.toLowerCase().replace(/ /g, "-");

export const fetchCategories = (ctx: V.Context) =>
  ctx.memo(`categories:${allowsMature(ctx)}`, DAY, async () => {
    const { data } = await fetchResources(
      "/categories", { "page[limit]": 400, sort: "title", include: "parent", "fields[categories]": "title,slug,nsfw,totalMediaCount,parent" },
      7 * DAY, ctx,
    );
    const usable = data.filter((c) => c.totalMediaCount > 1 && isCategoryAllowed(ctx)(c));
    // "Elements › Action › Martial Arts" belongs to the group Action, and "Elements › Vampire" to Elements.
    const groupOf = (c: Resource): string => {
      const path = [c.title];
      for (let p = c.parent; p && path.length < 8; p = p.parent) path.unshift(p.title);
      return path.length === 1 ? "Other" : path.length === 2 ? path[0]! : path[1]!;
    };
    const compareByGroup = (a: V.FilterOption, b: V.FilterOption) => (a.group === b.group ? (a.title < b.title ? -1 : 1) : a.group! < b.group! ? -1 : 1);
    return {
      genres: usable.filter((c) => GENRES.includes(c.title)).map((c) => ({
        ...option(c.slug, c.title), size: c.totalMediaCount as number, count: formatCompact(c.totalMediaCount),
      })),
      tags: usable.filter((c) => !GENRES.includes(c.title) && !DEMOGRAPHICS.includes(c.title)).map((c) => option(c.slug, c.title, groupOf(c))).sort(compareByGroup),
    };
  });

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const categories = await fetchCategories(ctx);
  return [
    {
      type: "select", id: "sort", title: "Sort by",
      options: [
        option("", "Best match"), option("popularityRank", "Most popular"), option("ratingRank", "Highest rated"), option("-favoritesCount", "Most favorited"),
        option("-startDate", "Newest"), option("startDate", "Oldest"), option("-chapterCount", "Most chapters"),
      ],
    },
    { type: "multiSelect", id: "genres", title: "Genres", options: categories.genres.map((g) => option(g.id, g.title)) },
    { type: "multiSelect", id: "tags", title: "Tags", options: categories.tags },
    { type: "multiSelect", id: "type", title: "Type", options: Object.entries(TYPES).map(([id, title]) => option(id, title)) },
    { type: "select", id: "demographic", title: "Demographic", options: [option("", "Any"), ...DEMOGRAPHICS.map((d) => option(toSlug(d), d))] },
    { type: "multiSelect", id: "status", title: "Status", options: Object.entries(STATUSES).map(([id, title]) => option(id, title)) },
    { type: "range", id: "chapters", title: "Chapters", min: 0, max: 1000 },
    { type: "range", id: "score", title: "Score", min: 0, max: 100, step: 5 },
    { type: "range", id: "year", title: "Year", min: 1950, max: currentYear() + 1 },
    {
      type: "select", id: "readers", title: "Readers",
      options: [
        option("", "Any"), option("100..", "100 or more"), option("1000..", "1,000 or more"), option("10000..", "10,000 or more"),
        option("..100", "100 or fewer"),
      ],
    },
  ];
}

const formatRange = (min?: number, max?: number) => (min === undefined && max === undefined ? undefined : `${min ?? ""}..${max ?? ""}`);

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const offset = Number(cursor ?? 0);
  const response = await searchSeries({
    ...DETAILS_QUERY,
    "filter[text]": text.trim() || undefined,
    // Without a sort order, Kitsu sorts text searches by best match.
    sort: chosen.select("sort") ?? (text.trim() ? undefined : "popularityRank"),
    "filter[categories]": unique([...(chosen.include("genres") ?? []), ...(chosen.include("tags") ?? []), chosen.select("demographic")]).join() || undefined,
    "filter[subtype]": chosen.include("type")?.join() ?? subtypeFilter(),
    "filter[status]": chosen.include("status")?.join(),
    "filter[chapterCount]": formatRange(chosen.min("chapters"), chosen.max("chapters")),
    "filter[averageRating]": formatRange(chosen.min("score"), chosen.max("score")),
    "filter[year]": formatRange(chosen.min("year"), chosen.max("year")),
    "filter[userCount]": chosen.select("readers"),
    "page[offset]": offset,
  }, ctx, 600);
  return { items: response.data.filter(isAllowed(ctx)).map(toDetailedItem), cursor: response.hasMore ? String(offset + PAGE_SIZE) : null };
}
