import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { unique } from "../../shared/text";
import { thisYear } from "../../shared/time";
import { AUDIENCES, GENRES, REGIONS, SOURCES, type Wanted, find, gather, mature } from "./api";
import { allowed, detailedItem, isVolume } from "./mapping";
import { type Word, say } from "./texts";

const VOTES = ["10", "50", "100", "500", "1000"];

export function filters(ctx: V.Context): V.Filter[] {
  const t = say(ctx);
  const choice = (id: string, title: Word, list: Word[]): V.Filter => ({ type: "select", id, title: t(title), options: [option("", t("any")), ...list.map((w) => option(w, t(w)))] });
  return [
    { type: "select", id: "sort", title: t("sort"), options: [option("", t("bestMatch")), option("heat", t("byHeat")), option("rank", t("byRank")), option("score", t("byScore"))] },
    // From here on as the site has them.
    choice("format", "系列", ["系列", "单行本"]),
    choice("source", "source", SOURCES),
    { type: "multiSelect", id: "genres", title: t("genres"), options: GENRES.map((g) => option(g, t(g))) },
    choice("audience", "audience", AUDIENCES),
    choice("region", "region", Object.values(REGIONS)),
    choice("status", "progress", ["连载中", "已完结"]),
    { type: "range", id: "year", title: t("time"), min: 1950, max: thisYear() + 1 },
    { type: "range", id: "score", title: t("score"), min: 0, max: 10, step: 0.5 },
    { type: "select", id: "votes", title: t("votes"), options: [option("", t("any")), ...VOTES.map((n) => option(n, `≥ ${n}`))] },
    { type: "text", id: "tag", title: t("userTag") },
    { type: "toggle", id: "volumes", title: t("withVolumes") },
    ...(mature(ctx) ? [{ type: "select" as const, id: "content", title: t("mature"), options: [option("", t("any")), option("true", t("only")), option("false", t("none"))] }] : []),
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  const keyword = text.trim();
  const meta = unique<string>([...(f.include("genres") ?? []), f.choice("audience"), f.choice("region"), f.choice("status"), f.choice("source"), f.choice("format")]);
  const between = (low: string | undefined, high: string | undefined) => { const list = unique([low, high]); return list.length ? list : undefined; };
  const [from, to] = [f.min("year"), f.max("year")];
  const [least, most] = [f.min("score"), f.max("score")];
  const filter = {
    tag: f.text("tag")?.split(/[,，、]/).map((s) => s.trim()).filter(Boolean),
    air_date: between(from === undefined ? undefined : `>=${from}-01-01`, to === undefined ? undefined : `<${to + 1}-01-01`),
    rating: between(least ? `>=${least}` : undefined, most === undefined || most === 10 ? undefined : `<=${most}`),
    rating_count: f.choice("votes") ? [`>=${f.choice("votes")}`] : undefined,
    nsfw: mature(ctx) && f.choice("content") ? f.choice("content") === "true" : undefined,
  };
  const wanted: Wanted = { keyword, sort: f.choice("sort") ?? (keyword ? "match" : "heat"), meta: keyword || !meta.length ? meta : ["漫画", ...meta], filter };
  const { found, cursor: next } = await gather((page) => find(wanted, page, 600, ctx), Number(cursor ?? 1), (m) => allowed(ctx)(m) && (f.on("volumes") || !isVolume(m)));
  return { items: found.map((m) => detailedItem(m, ctx)), cursor: next };
}
