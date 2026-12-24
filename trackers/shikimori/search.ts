import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { DAY, thisYear } from "../../shared/time";
import { ITEM, KINDS, NO_NOVELS, STATUSES, allowed, ask, mangas, rest } from "./api";
import { detailedItem, named } from "./mapping";
import { genres } from "./pages";
import { say } from "./texts";

const FIRST_YEAR = 1950;

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const t = say(ctx);
  const [known, publishers] = await Promise.all([genres(ctx), rest("publishers", {}, 7 * DAY, ctx)]);
  const byTitle = (a: V.FilterOption, b: V.FilterOption) => (a.group ?? "").localeCompare(b.group ?? "") || a.title.localeCompare(b.title);
  return [
    {
      type: "select", id: "sort", title: t("sort"),
      options: [
        option("", t("bestMatch")), option("popularity", t("byPopularity")), option("ranked", t("byRank")), option("ranked_shiki", t("byShiki")), option("aired_on", t("byDate")),
        option("created_at_desc", t("byAdded")), option("name", t("byName")), option("random", t("byChance")),
      ],
    },
    {
      type: "multiSelect", id: "genres", title: t("genres"), canExclude: true,
      options: known.filter((g) => g.kind !== "demographic").map((g) => option(g.id, named(g, ctx), t(g.kind === "theme" ? "themes" : "genres"))).sort(byTitle),
    },
    { type: "select", id: "demographic", title: t("demographic"), options: [option("", t("any")), ...known.filter((g) => g.kind === "demographic").map((g) => option(g.id, named(g, ctx)))] },
    { type: "multiSelect", id: "type", title: t("type"), canExclude: true, options: KINDS.map((k) => option(k, t(`kind_${k}`))) },
    { type: "multiSelect", id: "status", title: t("status"), canExclude: true, options: STATUSES.map((s) => option(s, t(`status_${s}`))) },
    { type: "range", id: "year", title: t("year"), min: FIRST_YEAR, max: thisYear() + 1 },
    { type: "select", id: "score", title: t("minScore"), options: [option("", t("any")), ...["9", "8", "7", "6", "5"].map((n) => option(n, n))] },
    { type: "multiSelect", id: "publisher", title: t("publisher"), canExclude: true, options: publishers.map((p: any) => option(String(p.id), p.name)).sort(byTitle) },
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  const page = Number(cursor ?? 1);
  const both = (id: string, more?: string) => [more, ...(f.include(id) ?? []), ...(f.exclude(id) ?? []).map((v) => `!${v}`)].filter(Boolean).join(",") || undefined;
  const [from, to] = [f.min("year"), f.max("year")];
  const args = {
    search: text.trim() || undefined,
    order: f.choice("sort") ?? (text.trim() ? undefined : "popularity"),
    genre: both("genres", f.choice("demographic")),
    kind: f.include("type") ? both("type") : [NO_NOVELS, both("type")].filter(Boolean).join(","),
    status: both("status"),
    publisher: both("publisher"),
    season: from || to ? `${from ?? FIRST_YEAR - 50}_${to ?? thisYear() + 5}` : undefined,
    score: f.choice("score") ? Number(f.choice("score")) : undefined,
    limit: 30,
    page,
  };
  const found = (await ask(`{${mangas(args, ctx, `${ITEM} description`)}}`, 600, ctx)).mangas;
  return { items: found.filter(allowed(ctx)).map((m: any) => detailedItem(m, ctx)), cursor: found.length === 30 ? String(page + 1) : null };
}
