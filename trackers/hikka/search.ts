import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { withFallback } from "../../shared/errors";
import { unique } from "../../shared/text";
import { DAY, currentYear } from "../../shared/time";
import { EXCLUDED_MATURE_GENRES, MATURE_GENRES, STATUSES, TYPES, isAllowed, searchSeries, allowsMature, nextPage } from "./api";
import { toDetailedItem, displayName } from "./mapping";
import { GENRE_GROUPS, allTypes, fetchGenres } from "./pages";
import { type TextKey, translate } from "./texts";

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const [genres, popularSeries] = await Promise.all([
    fetchGenres(ctx),
    // The API has no list of magazines, so the magazines of the most read series are offered.
    withFallback(searchSeries({ sort: ["scored_by:desc"] }, 1, 100, ctx, DAY), { list: [] }),
  ]);
  const magazines = new Map<string, string>(popularSeries.list.flatMap((m: any) => m.magazines).map((g: any) => [g.slug, g.name_en]));
  const sorts: [string, TextKey][] = [
    ["", "bestMatch"], ["scored_by:desc", "mostPopular"], ["score:desc", "highestRated"], ["native_scored_by:desc", "popularHikka"], ["native_score:desc", "ratedHikka"],
    ["favourited_by:desc", "lovedHikka"], ["created:desc", "latest"], ["updated:desc", "updated"], ["start_date:desc", "newest"], ["start_date:asc", "oldest"],
  ];
  return [
    { type: "select", id: "sort", title: translate("sort", ctx), options: sorts.map(([id, name]) => option(id, translate(name, ctx))) },
    {
      type: "multiSelect", id: "genres", title: translate("genres", ctx), canExclude: true,
      options: GENRE_GROUPS.flatMap((type) => genres.filter((g) => g.type === type).map((g) => option(g.slug, displayName(g, ctx), translate(type, ctx)))),
    },
    ...(allowsMature(ctx) ? [{ type: "note" as const, text: translate("hidden", ctx) }] : []),
    { type: "multiSelect", id: "type", title: translate("type", ctx), options: allTypes(ctx) },
    { type: "multiSelect", id: "status", title: translate("status", ctx), options: STATUSES.map((id) => option(id, translate(id, ctx))) },
    { type: "toggle", id: "translated", title: translate("ukrainian", ctx) },
    { type: "range", id: "score", title: translate("score", ctx), min: 0, max: 10 },
    { type: "range", id: "native", title: translate("native", ctx), min: 0, max: 10 },
    { type: "range", id: "year", title: translate("year", ctx), min: 1950, max: currentYear() + 1 },
    {
      type: "multiSelect", id: "magazines", title: translate("magazines", ctx),
      options: [...magazines].map(([slug, name]) => option(slug, name)).sort((a, b) => (a.title < b.title ? -1 : 1)),
    },
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const searchText = text.trim();
  const included = chosen.include("genres") ?? [];
  const excluded = (chosen.exclude("genres") ?? []).map((g) => `-${g}`);
  const rangeOf = (id: string) => [chosen.min(id) ?? null, chosen.max(id) ?? null];
  const sort = chosen.select("sort");
  const includesMature = allowsMature(ctx) && (searchText || included.some((g) => MATURE_GENRES.includes(g)));
  const response = await searchSeries(
    {
      query: searchText || undefined,
      sort: sort ? unique([sort, "scored_by:desc"]) : searchText ? [] : ["scored_by:desc"],
      genres: unique([...included, ...excluded, ...(includesMature ? [] : EXCLUDED_MATURE_GENRES)]),
      media_type: chosen.include("type") ?? TYPES,
      status: chosen.include("status"),
      only_translated: chosen.toggle("translated"),
      score: rangeOf("score"),
      native_score: rangeOf("native"),
      years: rangeOf("year"),
      magazines: chosen.include("magazines"),
    },
    Number(cursor ?? 1), 30, ctx, 600,
  );
  return { items: response.list.filter(isAllowed(ctx)).map((m: any) => toDetailedItem(m, ctx)), cursor: nextPage(response) };
}
