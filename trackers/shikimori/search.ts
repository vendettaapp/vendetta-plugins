import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { DAY, currentYear } from "../../shared/time";
import { ITEM_FIELDS, TYPES, NO_NOVELS, STATUSES, isAllowed, runCachedQuery, mangasQuery, fetchRest } from "./api";
import { toDetailedItem, localName } from "./mapping";
import { fetchGenres } from "./pages";
import { translator } from "./texts";

const FIRST_YEAR = 1950;

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const translate = translator(ctx);
  const [genres, publishers] = await Promise.all([fetchGenres(ctx), fetchRest("publishers", {}, 7 * DAY, ctx)]);
  const compareByTitle = (a: V.FilterOption, b: V.FilterOption) => (a.group ?? "").localeCompare(b.group ?? "") || a.title.localeCompare(b.title);
  return [
    {
      type: "select", id: "sort", title: translate("sort"),
      options: [
        option("", translate("bestMatch")), option("popularity", translate("byPopularity")), option("ranked", translate("byRank")), option("ranked_shiki", translate("byShiki")), option("aired_on", translate("byDate")),
        option("created_at_desc", translate("byAdded")), option("name", translate("byName")), option("random", translate("byChance")),
      ],
    },
    {
      type: "multiSelect", id: "genres", title: translate("genres"), canExclude: true,
      options: genres.filter((g) => g.kind !== "demographic").map((g) => option(
        g.id, localName(g, ctx), translate(g.kind === "theme" ? "themes" : "genres"),
      )).sort(compareByTitle),
    },
    {
      type: "select", id: "demographic", title: translate("demographic"),
      options: [option("", translate("any")), ...genres.filter((g) => g.kind === "demographic").map((g) => option(g.id, localName(g, ctx)))],
    },
    { type: "multiSelect", id: "type", title: translate("type"), canExclude: true, options: TYPES.map((k) => option(k, translate(`kind_${k}`))) },
    { type: "multiSelect", id: "status", title: translate("status"), canExclude: true, options: STATUSES.map((s) => option(s, translate(`status_${s}`))) },
    { type: "range", id: "year", title: translate("year"), min: FIRST_YEAR, max: currentYear() + 1 },
    {
      type: "select", id: "score", title: translate("minScore"),
      options: [option("", translate("any")), ...["9", "8", "7", "6", "5"].map((n) => option(n, n))],
    },
    {
      type: "multiSelect", id: "publisher", title: translate("publisher"), canExclude: true,
      options: publishers.map((p: any) => option(String(p.id), p.name)).sort(compareByTitle),
    },
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const page = Number(cursor ?? 1);
  const formatFilter = (id: string, extraValue?: string) =>
    [extraValue, ...(chosen.include(id) ?? []), ...(chosen.exclude(id) ?? []).map((v) => `!${v}`)].filter(Boolean).join(",") || undefined;
  const [fromYear, toYear] = [chosen.min("year"), chosen.max("year")];
  const args = {
    search: text.trim() || undefined,
    order: chosen.select("sort") ?? (text.trim() ? undefined : "popularity"),
    genre: formatFilter("genres", chosen.select("demographic")),
    kind: chosen.include("type") ? formatFilter("type") : [NO_NOVELS, formatFilter("type")].filter(Boolean).join(","),
    status: formatFilter("status"),
    publisher: formatFilter("publisher"),
    season: fromYear || toYear ? `${fromYear ?? FIRST_YEAR - 50}_${toYear ?? currentYear() + 5}` : undefined,
    score: chosen.select("score") ? Number(chosen.select("score")) : undefined,
    limit: 30,
    page,
  };
  const series = (await runCachedQuery(`{${mangasQuery(args, ctx, `${ITEM_FIELDS} description`)}}`, 600, ctx)).mangas;
  return { items: series.filter(isAllowed(ctx)).map((m: any) => toDetailedItem(m, ctx)), cursor: series.length === 30 ? String(page + 1) : null };
}
