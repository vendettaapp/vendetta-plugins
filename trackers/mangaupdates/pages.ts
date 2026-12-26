import type * as V from "../../sdk/vendetta";
import { include } from "../../shared/filters";
import { compact } from "../../shared/numbers";
import { relationKind } from "../../shared/relations";
import { unhtml, unique } from "../../shared/text";
import { DAY, HOUR, date, thisYear } from "../../shared/time";
import { type Found, ALL_TYPES, COUNTRIES, DEMOGRAPHICS, PAGE, ask, find, get, isMature, isNovel, lookUp, ofType, period, record, typeChips } from "./api";
import { image, item, kind, place, readers, thumbnail, time } from "./mapping";
import { categoryList, genreList } from "./search";
import { related, suggestions } from "./series";

const years: () => V.Selector = () => ({ id: "year", options: [0, 1, 2].map((ago) => String(thisYear() - ago)).map((id) => ({ id, title: id })) });

/** Rankings with a page of their own. */
const RANKINGS: Record<string, { title: string; subtitle: string; icon: V.Icon; selector?: () => V.Selector; query: (choice?: string) => Record<string, unknown> }> = {
  trending: { title: "Most Active", subtitle: "What readers look at the most", icon: "flame", selector: () => period, query: (p = "week") => ({ orderby: `${p}_pos` }) },
  newcomers: { title: "Popular New Series", subtitle: "By the year they started", icon: "sparkles", selector: years, query: (y = String(thisYear())) => ({ orderby: "list_reading", year: y }) },
  popular: { title: "Most Read", subtitle: "On the most reading lists", icon: "crown", query: () => ({ orderby: "list_reading" }) },
  rated: { title: "Highest Rated", subtitle: "By the scores of readers", icon: "star", query: () => ({ orderby: "rating" }) },
  wished: { title: "Most Wanted", subtitle: "On the most wish lists", icon: "heart", query: () => ({ orderby: "list_wish" }) },
  finished: { title: "Completely Translated", subtitle: "Ready to read to the end", icon: "check", query: () => ({ orderby: "list_complete", filters: ["scanlated", "no_oneshots"] }) },
  oneshots: { title: "One-shots", subtitle: "Read in one sitting", icon: "book", query: () => ({ orderby: "list_complete", filters: ["oneshots"] }) },
};
/** Short periods have series in them that only a handful of people follow. */
async function rank(type: string, choice: string | undefined, of: string | undefined, page: number, ctx: V.Context): Promise<Found> {
  const isShort = type === "trending" && choice !== "year";
  const found = await find({ ...RANKINGS[type]!.query(choice), ...ofType(of), perpage: isShort ? 50 : PAGE }, ctx, page);
  if (!isShort) return found;
  const list = found.list.filter((s) => readers(s) >= 100);
  return { list, next: list.length ? found.next : null };
}
/** With places, moves and scores, for those where these are what it is about. */
const rankedItem = (type: string, choice?: string) => (s: any): V.SeriesItem =>
  item(s, {
    originalTitle: undefined,
    change: type === "trending" ? place(s, choice ?? "week")?.change : undefined,
    note: type === "trending" ? kind(s) : `${compact(type === "wished" ? s.rank?.lists?.wish ?? 0 : readers(s))} ${type === "wished" ? "want to read it" : "readers"}`,
  });
const IS_RANKED = ["trending", "popular", "rated", "wished"];
const rankingPage = (type: string, of?: string): V.Action => ({ type: "openPage", page: { id: "ranking", title: RANKINGS[type]!.title, params: { type, ...(of ? { of } : {}) } } });
const typePage = (type: string): V.Action => ({ type: "openPage", page: { id: "type", title: type, params: { type } } });
const rankingSection = (type: string, extra: Partial<V.Section> = {}): V.Section => {
  const { title, selector } = RANKINGS[type]!;
  return { id: type, title, selectors: selector ? [selector()] : undefined, seeAll: rankingPage(type), placeholder: "rail", ...extra };
};
const everything = (extra: Partial<V.Section>): V.Section => ({ id: "all", title: "All Series", placeholder: "grid", endless: true, ...extra });

export function page(ref: V.PageRef): V.Page {
  switch (ref.id) {
    case "home":
      return {
        title: "MangaUpdates",
        sections: [
          { id: "followed", title: "New Chapters from Your Library", component: { type: "series", library: "newChapters" } },
          { id: "history", title: "Reading History", component: { type: "series", library: "history" } },
          { id: "latest", title: "New Releases", seeAll: { type: "openPage", page: { id: "releases", title: "Releases" } }, placeholder: "updates" },
          { id: "added", title: "New Series", placeholder: "rail" },
          rankingSection("trending", { placeholder: "ranking" }),
          rankingSection("rated"),
          rankingSection("newcomers", { optional: true }),
          rankingSection("popular", { optional: true }),
          rankingSection("wished", { optional: true }),
          rankingSection("finished", { optional: true }),
          { id: "types", title: "Explore by Type", placeholder: { type: "collections", layout: "tiles" }, optional: true },
          { id: "genres", title: "Genres", placeholder: { type: "chips" }, optional: true },
          everything({ selectors: [typeChips], optional: true }),
        ],
      };
    case "browse":
      return {
        title: "Browse",
        sections: [
          { id: "types", title: "Explore by Type", placeholder: { type: "collections", layout: "tiles" } },
          {
            id: "charts", title: "Charts",
            component: { type: "links", groups: [{ links: Object.entries(RANKINGS).map(([type, r]) => ({ title: r.title, subtitle: r.subtitle, icon: r.icon, action: rankingPage(type) })) }] },
          },
          { id: "genres", title: "Genres", placeholder: { type: "chips" } },
          { id: "readers", title: "Made For", component: { type: "chips", groups: [{ chips: DEMOGRAPHICS.map((d) => ({ text: d, action: include("genres", d) })) }] } },
          { id: "tags", title: "Popular Tags", placeholder: { type: "chips" } },
        ],
      };
    case "releases":
      return { title: "Releases", sections: [{ id: "releases", placeholder: "updates", endless: true }] };
    case "group":
      return { title: ref.title, sections: [{ id: "group", placeholder: "updates", endless: true }] };
    case "type": {
      const type = ref.params!.type!;
      const ranked = (id: string) => rankingSection(id, { seeAll: rankingPage(id, type) });
      return { title: type, sections: [...["trending", "popular", "newcomers", "rated", "finished"].map(ranked), everything({})] };
    }
    case "ranking": {
      const selector = RANKINGS[ref.params?.type ?? ""]?.selector;
      return {
        title: ref.title,
        sections: [{ id: "ranking", selectors: [...(selector ? [selector()] : []), { id: "type", style: "menu", options: ALL_TYPES, selected: ref.params?.of }], placeholder: IS_RANKED.includes(ref.params?.type ?? "") ? "ranking" : "grid", endless: true }],
      };
    }
    case "person":
    case "publisher":
      return { title: ref.title, sections: [{ id: ref.id, placeholder: "grid", endless: true }], follow: ref.id === "person" ? "person" : undefined };
  }
  throw new Error(`MangaUpdates has no page called ${ref.id}`);
}

const chapterOf = (r: any): string | undefined => [r.volume && `Vol. ${r.volume}`, r.chapter && `Ch. ${r.chapter}`].filter(Boolean).join(" ") || undefined;

const groups = (r: any, ctx: V.Context): V.Chip[] =>
  (ctx.settings.hidesGroups ? [] : r.groups ?? []).map((g: any) => ({ text: unhtml(g.name), action: g.group_id ? { type: "openPage", page: { id: "group", title: unhtml(g.name), params: { id: String(g.group_id) } } } : undefined }));

/** One line for each series, with its newest chapter. The cursor has the page, and the series that were already there. */
async function releases(query: Record<string, unknown>, cursor: string | null, ctx: V.Context, most = PAGE): Promise<{ items: V.SeriesItem[]; cursor: string | null }> {
  let [page, before] = [Number(cursor?.split(" ")[0] ?? 1), cursor?.split(" ")[1]];
  const seen = new Set((before ?? "").split(",").filter(Boolean));
  const items: V.SeriesItem[] = [];
  let more = true;
  // Novels and mature series are among them, so there may be nothing to show at first.
  for (let tries = 0; tries < 3 && more && items.length < 5; tries++, page++) {
    const found = await ask("/releases/search", { include_metadata: true, orderby: "time", perpage: PAGE, page, ...query }, HOUR / 4, ctx);
    const newest = new Map<string, any>();
    for (const { record: r, metadata } of found.results) {
      const id = metadata?.series?.series_id;
      if (!id || newest.size >= most || seen.has(String(id)) || isNovel(r.title) || isNovel(metadata.series.title)) continue;
      seen.add(String(id));
      newest.set(String(id), r);
    }
    for (const s of await lookUp([...newest.keys()], ctx)) {
      const r = newest.get(String(s.series_id));
      items.push(item(s, { chapter: chapterOf(r), updatedAt: time(r.time_added), by: groups(r, ctx) }));
    }
    more = page * PAGE < found.total_hits;
  }
  return { items, cursor: more ? `${page} ${[...seen].join()}` : null };
}

/** Pages of series of which only the numbers and names are known. */
async function named(list: any[], cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const known = [...new Map(list.filter((s) => !isNovel(s.title)).map((s) => [s.series_id, s])).values()];
  let start = Number(cursor ?? 0);
  const items: V.SeriesItem[] = [];
  for (; start < known.length && items.length < 10; start += 15) items.push(...(await lookUp(known.slice(start, start + 15).map((s) => s.series_id), ctx)).map((s) => item(s)));
  return { component: { type: "series", layout: "grid", items }, cursor: start < known.length ? String(start) : null };
}

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const type = ref.id === "type" ? ref.params!.type : selected.type;
  const rail = (list: any[], ranked = false): V.SectionContent => ({ component: { type: "series", items: list.slice(0, 20).map((s) => item(s)), ranked } });
  const grid = ({ list, next }: Found): V.SectionContent => ({ component: { type: "series", layout: "grid", items: list.map((s) => item(s)) }, cursor: next });
  const nothing = (title: string, icon: V.Icon): V.SectionContent => ({ component: { type: "text", layout: "page", title, icon } });
  const [name, series = ""] = id.split(":");
  switch (name) {
    case "trending":
      return { component: { type: "series", layout: "ranking", items: (await rank(name, selected.period, type, 1, ctx)).list.slice(0, 5).map(rankedItem(name, selected.period)) } };
    case "newcomers":
    case "popular":
    case "rated":
    case "wished":
    case "finished":
      return rail((await rank(name, selected.year, type, 1, ctx)).list, IS_RANKED.includes(name));
    case "ranking": {
      const of = ref.params?.type ?? "";
      if (!RANKINGS[of]) break;
      const found = await rank(of, selected.period ?? selected.year, selected.type ?? ref.params?.of, page, ctx);
      return IS_RANKED.includes(of) ? { component: { type: "series", layout: "ranking", items: found.list.map(rankedItem(of, selected.period)) }, cursor: found.next } : grid(found);
    }
    case "added":
      // New entries often have no cover yet.
      return rail((await find({ orderby: "date_added", perpage: 50, ...ofType(type) }, ctx, 1, HOUR / 2)).list.filter(image));
    case "all":
      return grid(await find({ orderby: "list_reading", ...ofType(type) }, ctx, page));
    case "latest": {
      const { items } = await releases({}, null, ctx, 8);
      return { component: { type: "series", layout: "updates", days: true, items } };
    }
    case "releases":
      if (!series) {
        const found = await releases({}, cursor, ctx);
        return { component: { type: "series", layout: "updates", days: true, items: found.items }, cursor: found.cursor };
      } else {
        const found = await ask("/releases/search", { search: series, search_type: "series", orderby: "date", perpage: PAGE, page }, HOUR / 4, ctx);
        if (!found.results.length) return nothing("No Releases Yet", "calendar");
        const rows = found.results.map(({ record: r }: any): V.MetadataRow => ({
          label: chapterOf(r) ?? "Release",
          chips: ctx.settings.hidesGroups
            ? [{ text: r.release_date ? date(r.release_date) : "Released" }]
            : (groups(r, ctx).length ? groups(r, ctx) : [{ text: "Unknown group" }]).map((g, i) => ({ ...g, detail: i || !r.release_date ? undefined : date(r.release_date) })),
        }));
        return { component: { type: "facts", rows }, cursor: page * PAGE < found.total_hits ? String(page + 1) : null };
      }
    case "group": {
      const found = await releases({ group_id: Number(ref.params!.id) }, cursor, ctx);
      return { component: { type: "series", layout: "updates", days: true, items: found.items }, cursor: found.cursor };
    }
    case "types": {
      const items = await Promise.all(Object.entries(COUNTRIES).map(async ([type, country]): Promise<V.Collection> => {
        const { list } = await find({ orderby: "list_reading", type: [type] }, ctx, 1, DAY);
        return { title: type, subtitle: `From ${country}`, covers: unique<string>(list.filter((s) => !isMature(s)).slice(0, 7).map(thumbnail)), action: typePage(type) };
      }));
      return { component: { type: "collections", layout: "tiles", items } };
    }
    case "genres":
      return { component: { type: "chips", groups: [{ chips: (await genreList(ctx)).filter((g) => !DEMOGRAPHICS.includes(g)).map((g) => ({ text: g, action: include("genres", g) })) }] } };
    case "tags":
      return { component: { type: "chips", groups: [{ chips: (await categoryList(ctx)).slice(0, 40).map((c) => ({ text: c, action: include("tags", c) })) }] } };
    case "person":
      return named((await ask(`/authors/${encodeURIComponent(ref.params!.id!)}/series`, { orderby: "year" }, DAY, ctx)).series_list, cursor, ctx);
    case "publisher": {
      const { series_list } = await get(`/publishers/${encodeURIComponent(ref.params!.id!)}/series`, DAY, ctx);
      return named([...series_list].sort((a: any, b: any) => (Number(b.year) || 0) - (Number(a.year) || 0)), cursor, ctx);
    }
    case "related": {
      const relations = related(await record(series, ctx));
      const relation = new Map(relations.map((r) => [r.related_series_id, r.relation_type]));
      const items = (await lookUp([...relation.keys()].slice(0, 24), ctx)).map((s) => item(s, { relation: relation.get(s.series_id), relationKind: relationKind(relation.get(s.series_id)) }));
      return items.length ? { component: { type: "series", items } } : nothing("Nothing to Show", "book");
    }
    case "recommended":
    case "alike": {
      const chosen = suggestions(await record(series, ctx))[name].slice(0, 12);
      const votes = new Map(chosen.map((r) => [r.series_id, r.weight]));
      const items = (await lookUp([...votes.keys()], ctx)).map((s) => item(s, name === "recommended" && votes.get(s.series_id) ? { note: `${votes.get(s.series_id)} votes`, votes: votes.get(s.series_id) } : {}));
      return items.length ? { component: { type: "series", items } } : nothing("Nothing to Show", "book");
    }
  }
  throw new Error(`MangaUpdates has no section called ${id}`);
}
