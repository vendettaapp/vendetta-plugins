import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { optional } from "../../shared/missing";
import { unique } from "../../shared/text";
import { DAY, thisYear } from "../../shared/time";
import { HIDDEN, MATURE, STATUSES, TYPES, allowed, find, mature, next } from "./api";
import { detailedItem, nameOf } from "./mapping";
import { GROUPS, allTypes, genreList } from "./pages";
import { type Text, t } from "./texts";

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const [all, popular] = await Promise.all([
    genreList(ctx),
    // There is no list of magazines, so these are the ones of the most read series.
    optional(find({ sort: ["scored_by:desc"] }, 1, 100, ctx, DAY), { list: [] }),
  ]);
  const magazines = new Map<string, string>(popular.list.flatMap((m: any) => m.magazines).map((g: any) => [g.slug, g.name_en]));
  const sorts: [string, Text][] = [
    ["", "bestMatch"], ["scored_by:desc", "mostPopular"], ["score:desc", "highestRated"], ["native_scored_by:desc", "popularHikka"], ["native_score:desc", "ratedHikka"],
    ["favourited_by:desc", "lovedHikka"], ["created:desc", "latest"], ["updated:desc", "updated"], ["start_date:desc", "newest"], ["start_date:asc", "oldest"],
  ];
  return [
    { type: "select", id: "sort", title: t("sort", ctx), options: sorts.map(([id, name]) => option(id, t(name, ctx))) },
    {
      type: "multiSelect", id: "genres", title: t("genres", ctx), canExclude: true,
      options: GROUPS.flatMap((type) => all.filter((g) => g.type === type).map((g) => option(g.slug, nameOf(g, ctx), t(type, ctx)))),
    },
    ...(mature(ctx) ? [{ type: "note" as const, text: t("hidden", ctx) }] : []),
    { type: "multiSelect", id: "type", title: t("type", ctx), options: allTypes(ctx) },
    { type: "multiSelect", id: "status", title: t("status", ctx), options: STATUSES.map((id) => option(id, t(id, ctx))) },
    { type: "toggle", id: "translated", title: t("ukrainian", ctx) },
    { type: "range", id: "score", title: t("score", ctx), min: 0, max: 10 },
    { type: "range", id: "native", title: t("native", ctx), min: 0, max: 10 },
    { type: "range", id: "year", title: t("year", ctx), min: 1950, max: thisYear() + 1 },
    { type: "multiSelect", id: "magazines", title: t("magazines", ctx), options: [...magazines].map(([slug, name]) => option(slug, name)).sort((a, b) => (a.title < b.title ? -1 : 1)) },
  ];
}

export async function query(words: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  const name = words.trim();
  const included = f.include("genres") ?? [];
  const excluded = (f.exclude("genres") ?? []).map((g) => `-${g}`);
  const between = (id: string) => [f.min(id) ?? null, f.max(id) ?? null];
  const sort = f.choice("sort");
  const isWanted = mature(ctx) && (name || included.some((g) => MATURE.includes(g)));
  const found = await find(
    {
      query: name || undefined,
      sort: sort ? unique([sort, "scored_by:desc"]) : name ? [] : ["scored_by:desc"],
      genres: unique([...included, ...excluded, ...(isWanted ? [] : HIDDEN)]),
      media_type: f.include("type") ?? TYPES,
      status: f.include("status"),
      only_translated: f.on("translated"),
      score: between("score"),
      native_score: between("native"),
      years: between("year"),
      magazines: f.include("magazines"),
    },
    Number(cursor ?? 1), 30, ctx, 600,
  );
  return { items: found.list.filter(allowed(ctx)).map((m: any) => detailedItem(m, ctx)), cursor: next(found) };
}
