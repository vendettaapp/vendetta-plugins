import type * as V from "../../sdk/vendetta";
import { readFilters, option } from "../../shared/filters";
import { unique } from "../../shared/text";
import { currentYear } from "../../shared/time";
import { AUDIENCES, GENRES, REGIONS, SOURCES, type SearchOptions, searchSeries, collectPages, allowsMature } from "./api";
import { isAllowed, toDetailedItem, isVolume } from "./mapping";
import { type TextKey, translator } from "./texts";

const VOTE_COUNTS = ["10", "50", "100", "500", "1000"];

export function filters(ctx: V.Context): V.Filter[] {
  const translate = translator(ctx);
  const selectFilter = (id: string, title: TextKey, tags: TextKey[]): V.Filter => ({
    type: "select", id, title: translate(title), options: [option("", translate("any")), ...tags.map((w) => option(w, translate(w)))],
  });
  return [
    {
      type: "select", id: "sort", title: translate("sort"),
      options: [
        option("", translate("bestMatch")), option("heat", translate("byHeat")), option("rank", translate("byRank")),
        option("score", translate("byScore")),
      ],
    },
    // The option ids below are the site's own tags.
    selectFilter("format", "系列", ["系列", "单行本"]),
    selectFilter("source", "source", SOURCES),
    { type: "multiSelect", id: "genres", title: translate("genres"), options: GENRES.map((g) => option(g, translate(g))) },
    selectFilter("audience", "audience", AUDIENCES),
    selectFilter("region", "region", Object.values(REGIONS)),
    selectFilter("status", "progress", ["连载中", "已完结"]),
    { type: "range", id: "year", title: translate("time"), min: 1950, max: currentYear() + 1 },
    { type: "range", id: "score", title: translate("score"), min: 0, max: 10, step: 0.5 },
    { type: "select", id: "votes", title: translate("votes"), options: [option("", translate("any")), ...VOTE_COUNTS.map((n) => option(n, `≥ ${n}`))] },
    { type: "text", id: "tag", title: translate("userTag") },
    { type: "toggle", id: "volumes", title: translate("withVolumes") },
    ...(allowsMature(ctx) ? [{
      type: "select" as const, id: "content", title: translate("mature"),
      options: [option("", translate("any")), option("true", translate("only")), option("false", translate("none"))],
    }] : []),
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const chosen = readFilters(values);
  const keyword = text.trim();
  const metaTags = unique<string>([
    ...(chosen.include("genres") ?? []), chosen.select("audience"), chosen.select("region"), chosen.select("status"), chosen.select("source"),
    chosen.select("format"),
  ]);
  const bounds = (lower: string | undefined, upper: string | undefined) => { const list = unique([lower, upper]); return list.length ? list : undefined; };
  const [fromYear, toYear] = [chosen.min("year"), chosen.max("year")];
  const [minScore, maxScore] = [chosen.min("score"), chosen.max("score")];
  const filter = {
    tag: chosen.text("tag")?.split(/[,，、]/).map((s) => s.trim()).filter(Boolean),
    air_date: bounds(fromYear === undefined ? undefined : `>=${fromYear}-01-01`, toYear === undefined ? undefined : `<${toYear + 1}-01-01`),
    rating: bounds(minScore ? `>=${minScore}` : undefined, maxScore === undefined || maxScore === 10 ? undefined : `<=${maxScore}`),
    rating_count: chosen.select("votes") ? [`>=${chosen.select("votes")}`] : undefined,
    nsfw: allowsMature(ctx) && chosen.select("content") ? chosen.select("content") === "true" : undefined,
  };
  const options: SearchOptions = {
    keyword, sort: chosen.select("sort") ?? (keyword ? "match" : "heat"), metaTags: keyword || !metaTags.length ? metaTags : ["漫画", ...metaTags],
    filter,
  };
  const { series: results, cursor: nextCursor } = await collectPages(
    (page) => searchSeries(options, page, 600, ctx), Number(cursor ?? 1), (m) => isAllowed(ctx)(m) && (chosen.toggle("volumes") || !isVolume(m)),
  );
  return { items: results.map((m) => toDetailedItem(m, ctx)), cursor: nextCursor };
}
