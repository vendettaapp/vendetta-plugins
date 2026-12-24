import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { compact } from "../../shared/numbers";
import { unique } from "../../shared/text";
import { DAY, thisYear } from "../../shared/time";
import { DEMOGRAPHICS, DETAILS, GENRES, type Item, PAGE, STATUSES, TYPES, allowed, find, get, mature, ofType } from "./api";
import { detailedItem } from "./mapping";
import { isFine } from "./series";

export const slug = (title: string) => title.toLowerCase().replace(/ /g, "-");

export const categoryList = (ctx: V.Context) =>
  ctx.memo(`categories:${mature(ctx)}`, DAY, async () => {
    const { data } = await get("/categories", { "page[limit]": 400, sort: "title", include: "parent", "fields[categories]": "title,slug,nsfw,totalMediaCount,parent" }, 7 * DAY, ctx);
    const usable = data.filter((c) => c.totalMediaCount > 1 && isFine(ctx)(c));
    // "Elements › Action › Martial Arts" belongs to Action, and "Elements › Vampire" to Elements.
    const group = (c: Item): string => {
      const path = [c.title];
      for (let p = c.parent; p && path.length < 8; p = p.parent) path.unshift(p.title);
      return path.length === 1 ? "Characters and More" : path.length === 2 ? path[0]! : path[1]!;
    };
    const byGroup = (a: V.FilterOption, b: V.FilterOption) => (a.group === b.group ? (a.title < b.title ? -1 : 1) : a.group! < b.group! ? -1 : 1);
    return {
      genres: usable.filter((c) => GENRES.includes(c.title)).map((c) => ({ ...option(c.slug, c.title), size: c.totalMediaCount as number, count: compact(c.totalMediaCount) })),
      tags: usable.filter((c) => !GENRES.includes(c.title) && !DEMOGRAPHICS.includes(c.title)).map((c) => option(c.slug, c.title, group(c))).sort(byGroup),
    };
  });

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const known = await categoryList(ctx);
  return [
    {
      type: "select", id: "sort", title: "Sort by",
      options: [
        option("", "Best match"), option("popularityRank", "Most popular"), option("ratingRank", "Highest rated"), option("-favoritesCount", "Most loved"),
        option("-startDate", "Newest"), option("startDate", "Oldest"), option("-chapterCount", "Most chapters"),
      ],
    },
    { type: "multiSelect", id: "genres", title: "Genres", options: known.genres.map((g) => option(g.id, g.title)) },
    { type: "multiSelect", id: "tags", title: "Tags", options: known.tags },
    { type: "multiSelect", id: "type", title: "Type", options: Object.entries(TYPES).map(([id, title]) => option(id, title)) },
    { type: "select", id: "demographic", title: "Demographic", options: [option("", "Any"), ...DEMOGRAPHICS.map((d) => option(slug(d), d))] },
    { type: "multiSelect", id: "status", title: "Status", options: Object.entries(STATUSES).map(([id, title]) => option(id, title)) },
    { type: "range", id: "chapters", title: "Chapters", min: 0, max: 1000 },
    { type: "range", id: "score", title: "Score", min: 0, max: 100, step: 5 },
    { type: "range", id: "year", title: "Year", min: 1950, max: thisYear() + 1 },
    { type: "select", id: "readers", title: "Readers", options: [option("", "Any"), option("100..", "100 or more"), option("1000..", "1,000 or more"), option("10000..", "10,000 or more"), option("..100", "100 or fewer")] },
  ];
}

const range = (min?: number, max?: number) => (min === undefined && max === undefined ? undefined : `${min ?? ""}..${max ?? ""}`);

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  const offset = Number(cursor ?? 0);
  const found = await find({
    ...DETAILS,
    "filter[text]": text.trim() || undefined,
    // Without a sort, a text is matched as well as possible.
    sort: f.choice("sort") ?? (text.trim() ? undefined : "popularityRank"),
    "filter[categories]": unique([...(f.include("genres") ?? []), ...(f.include("tags") ?? []), f.choice("demographic")]).join() || undefined,
    "filter[subtype]": f.include("type")?.join() ?? ofType(),
    "filter[status]": f.include("status")?.join(),
    "filter[chapterCount]": range(f.min("chapters"), f.max("chapters")),
    "filter[averageRating]": range(f.min("score"), f.max("score")),
    "filter[year]": range(f.min("year"), f.max("year")),
    "filter[userCount]": f.choice("readers"),
    "page[offset]": offset,
  }, ctx, 600);
  return { items: found.data.filter(allowed(ctx)).map(detailedItem), cursor: found.more ? String(offset + PAGE) : null };
}
