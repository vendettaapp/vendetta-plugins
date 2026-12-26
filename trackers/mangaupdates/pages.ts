import type * as V from "../../sdk/vendetta";
import { openSearchIncluding } from "../../shared/filters";
import { formatCompact } from "../../shared/numbers";
import { toRelationKind } from "../../shared/relations";
import { htmlToMarkdown, unique } from "../../shared/text";
import { DAY, HOUR, formatDate, currentYear } from "../../shared/time";
import { type SearchPage, ALL_TYPES, TYPE_COUNTRIES, DEMOGRAPHICS, PAGE_SIZE, postCached, searchSeries, fetchJson, isMature, isNovel, fetchSeriesByIds, typeQuery, periodSelector, fetchSeries, typeChips } from "./api";
import { coverUrl, toSeriesItem, typeLabel, findRank, readerCount, thumbnailUrl, toTime } from "./mapping";
import { fetchCategories, fetchGenreNames } from "./search";
import { relatedSeries, toSuggestions } from "./series";

const yearSelector: () => V.Selector = () => ({ id: "year", options: [0, 1, 2].map((ago) => String(currentYear() - ago)).map((id) => ({ id, title: id })) });

/** Rankings that have their own page. */
const RANKINGS: Record<string, { title: string; subtitle: string; icon: V.Icon; selector?: () => V.Selector; query: (period?: string) => Record<string, unknown> }> = {
  trending: {
    title: "Most Active", subtitle: "By number of views", icon: "flame", selector: () => periodSelector,
    query: (p = "week") => ({ orderby: `${p}_pos` }),
  },
  newcomers: {
    title: "Popular New Series", subtitle: "By start year", icon: "sparkles", selector: yearSelector,
    query: (y = String(currentYear())) => ({ orderby: "list_reading", year: y }),
  },
  popular: { title: "Most Read", subtitle: "By number of readers", icon: "crown", query: () => ({ orderby: "list_reading" }) },
  rated: { title: "Highest Rated", subtitle: "By the scores of readers", icon: "star", query: () => ({ orderby: "rating" }) },
  wished: { title: "Most Wanted", subtitle: "By number of wish lists", icon: "heart", query: () => ({ orderby: "list_wish" }) },
  finished: {
    title: "Fully Translated", subtitle: "Ready to read to the end", icon: "check",
    query: () => ({ orderby: "list_complete", filters: ["scanlated", "no_oneshots"] }),
  },
  oneshots: { title: "One-shots", subtitle: "Series with a single chapter", icon: "book", query: () => ({ orderby: "list_complete", filters: ["oneshots"] }) },
};
/** Fetches a ranking. Short periods also contain series with only a handful of readers, which are left out. */
async function fetchRanking(type: string, period: string | undefined, seriesType: string | undefined, page: number, ctx: V.Context): Promise<SearchPage> {
  const isShort = type === "trending" && period !== "year";
  const response = await searchSeries({ ...RANKINGS[type]!.query(period), ...typeQuery(seriesType), perpage: isShort ? 50 : PAGE_SIZE }, ctx, page);
  if (!isShort) return response;
  const series = response.list.filter((s) => readerCount(s) >= 100);
  return { list: series, next: series.length ? response.next : null };
}
/** A series with its rank change and score, depending on the ranking. */
const toRankedItem = (type: string, period?: string) => (s: any): V.SeriesItem =>
  toSeriesItem(s, {
    originalTitle: undefined,
    change: type === "trending" ? findRank(s, period ?? "week")?.change : undefined,
    note: type === "trending"
      ? typeLabel(s)
      : `${formatCompact(type === "wished" ? s.rank?.lists?.wish ?? 0 : readerCount(s))} ${type === "wished" ? "want to read it" : "readers"}`,
  });
const RANKED = ["trending", "popular", "rated", "wished"];
const openRanking = (type: string, seriesType?: string): V.Action => ({
  type: "openPage", page: { id: "ranking", title: RANKINGS[type]!.title, params: { type, ...(seriesType ? { of: seriesType } : {}) } },
});
const openType = (type: string): V.Action => ({ type: "openPage", page: { id: "type", title: type, params: { type } } });
const rankingSection = (type: string, extra: Partial<V.Section> = {}): V.Section => {
  const { title, selector } = RANKINGS[type]!;
  return { id: type, title, selectors: selector ? [selector()] : undefined, seeAll: openRanking(type), placeholder: "rail", ...extra };
};
const allSeriesSection = (extra: Partial<V.Section>): V.Section => ({ id: "all", title: "All Series", placeholder: "grid", endless: true, ...extra });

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
          allSeriesSection({ selectors: [typeChips], optional: true }),
        ],
      };
    case "browse":
      return {
        title: "Browse",
        sections: [
          { id: "types", title: "Explore by Type", placeholder: { type: "collections", layout: "tiles" } },
          {
            id: "charts", title: "Charts",
            component: {
              type: "links",
              groups: [{ links: Object.entries(RANKINGS).map(([type, r]) => ({
                title: r.title, subtitle: r.subtitle, icon: r.icon, action: openRanking(type),
              })) }],
            },
          },
          { id: "genres", title: "Genres", placeholder: { type: "chips" } },
          {
            id: "readers", title: "Demographics",
            component: { type: "chips", groups: [{ chips: DEMOGRAPHICS.map((d) => ({ text: d, action: openSearchIncluding("genres", d) })) }] },
          },
          { id: "tags", title: "Popular Tags", placeholder: { type: "chips" } },
        ],
      };
    case "releases":
      return { title: "Releases", sections: [{ id: "releases", placeholder: "updates", endless: true }] };
    case "group":
      return { title: ref.title, sections: [{ id: "group", placeholder: "updates", endless: true }] };
    case "type": {
      const type = ref.params!.type!;
      const rankingOfType = (id: string) => rankingSection(id, { seeAll: openRanking(id, type) });
      return { title: type, sections: [...["trending", "popular", "newcomers", "rated", "finished"].map(rankingOfType), allSeriesSection({})] };
    }
    case "ranking": {
      const selector = RANKINGS[ref.params?.type ?? ""]?.selector;
      return {
        title: ref.title,
        sections: [{
          id: "ranking", selectors: [...(selector ? [selector()] : []), { id: "type", style: "menu", options: ALL_TYPES, selected: ref.params?.of }],
          placeholder: RANKED.includes(ref.params?.type ?? "") ? "ranking" : "grid", endless: true,
        }],
      };
    }
    case "person":
    case "publisher":
      return { title: ref.title, sections: [{ id: ref.id, placeholder: "grid", endless: true }], follow: ref.id === "person" ? "person" : undefined };
  }
  throw new Error(`MangaUpdates has no page called ${ref.id}`);
}

const formatRelease = (r: any): string | undefined => [r.volume && `Vol. ${r.volume}`, r.chapter && `Ch. ${r.chapter}`].filter(Boolean).join(" ") || undefined;

const toGroupChips = (r: any, ctx: V.Context): V.Chip[] =>
  (ctx.settings.hidesGroups ? [] : r.groups ?? []).map((g: any) => ({
    text: htmlToMarkdown(g.name),
    action: g.group_id ? { type: "openPage", page: { id: "group", title: htmlToMarkdown(g.name), params: { id: String(g.group_id) } } } : undefined,
  }));

/** Fetches releases, one entry per series with its newest chapter. The cursor contains the page and the series that were already listed. */
async function fetchReleases(query: Record<string, unknown>, cursor: string | null, ctx: V.Context, maxItems = PAGE_SIZE): Promise<{ items: V.SeriesItem[]; cursor: string | null }> {
  let [page, shownBefore] = [Number(cursor?.split(" ")[0] ?? 1), cursor?.split(" ")[1]];
  const shownIds = new Set((shownBefore ?? "").split(",").filter(Boolean));
  const items: V.SeriesItem[] = [];
  let hasMore = true;
  // Novels and mature series are filtered out, so up to three pages are fetched until enough releases remain.
  for (let tries = 0; tries < 3 && hasMore && items.length < 5; tries++, page++) {
    const response = await postCached("/releases/search", { include_metadata: true, orderby: "time", perpage: PAGE_SIZE, page, ...query }, HOUR / 4, ctx);
    const newestBySeries = new Map<string, any>();
    for (const { record: r, metadata } of response.results) {
      const id = metadata?.series?.series_id;
      if (!id || newestBySeries.size >= maxItems || shownIds.has(String(id)) || isNovel(r.title) || isNovel(metadata.series.title)) continue;
      shownIds.add(String(id));
      newestBySeries.set(String(id), r);
    }
    for (const s of await fetchSeriesByIds([...newestBySeries.keys()], ctx)) {
      const r = newestBySeries.get(String(s.series_id));
      items.push(toSeriesItem(s, { chapter: formatRelease(r), updatedAt: toTime(r.time_added), by: toGroupChips(r, ctx) }));
    }
    hasMore = page * PAGE_SIZE < response.total_hits;
  }
  return { items, cursor: hasMore ? `${page} ${[...shownIds].join()}` : null };
}

/** Fetches a page of series from a list that only contains ids and titles. */
async function fetchSeriesGrid(seriesList: any[], cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const uniqueSeries = [...new Map(seriesList.filter((s) => !isNovel(s.title)).map((s) => [s.series_id, s])).values()];
  let offset = Number(cursor ?? 0);
  const items: V.SeriesItem[] = [];
  for (; offset < uniqueSeries.length && items.length < 10; offset += 15) items.push(...(await fetchSeriesByIds(uniqueSeries.slice(offset, offset + 15).map((s) => s.series_id), ctx)).map((s) => toSeriesItem(s)));
  return { component: { type: "series", layout: "grid", items }, cursor: offset < uniqueSeries.length ? String(offset) : null };
}

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const type = ref.id === "type" ? ref.params!.type : selected.type;
  const toRail = (list: any[], ranked = false): V.SectionContent => ({ component: {
    type: "series", items: list.slice(0, 20).map((s) => toSeriesItem(s)), ranked,
  } });
  const toGrid = ({ list, next }: SearchPage): V.SectionContent => ({
    component: { type: "series", layout: "grid", items: list.map((s) => toSeriesItem(s)) }, cursor: next,
  });
  const emptySection = (title: string, icon: V.Icon): V.SectionContent => ({ component: { type: "text", layout: "page", title, icon } });
  const [name, argument = ""] = id.split(":");
  switch (name) {
    case "trending":
      return { component: {
        type: "series", layout: "ranking",
        items: (await fetchRanking(name, selected.period, type, 1, ctx)).list.slice(0, 5).map(toRankedItem(name, selected.period)),
      } };
    case "newcomers":
    case "popular":
    case "rated":
    case "wished":
    case "finished":
      return toRail((await fetchRanking(name, selected.year, type, 1, ctx)).list, RANKED.includes(name));
    case "ranking": {
      const rankingType = ref.params?.type ?? "";
      if (!RANKINGS[rankingType]) break;
      const response = await fetchRanking(rankingType, selected.period ?? selected.year, selected.type ?? ref.params?.of, page, ctx);
      return RANKED.includes(rankingType)
        ? { component: { type: "series", layout: "ranking", items: response.list.map(toRankedItem(rankingType, selected.period)) }, cursor: response.next }
        : toGrid(response);
    }
    case "added":
      // New entries often have no cover yet.
      return toRail((await searchSeries({ orderby: "date_added", perpage: 50, ...typeQuery(type) }, ctx, 1, HOUR / 2)).list.filter(coverUrl));
    case "all":
      return toGrid(await searchSeries({ orderby: "list_reading", ...typeQuery(type) }, ctx, page));
    case "latest": {
      const { items } = await fetchReleases({}, null, ctx, 8);
      return { component: { type: "series", layout: "updates", days: true, items } };
    }
    case "releases":
      if (!argument) {
        const response = await fetchReleases({}, cursor, ctx);
        return { component: { type: "series", layout: "updates", days: true, items: response.items }, cursor: response.cursor };
      } else {
        const response = await postCached(
          "/releases/search", { search: argument, search_type: "series", orderby: "date", perpage: PAGE_SIZE, page }, HOUR / 4, ctx,
        );
        if (!response.results.length) return emptySection("No Releases Yet", "calendar");
        const rows = response.results.map(({ record: r }: any): V.MetadataRow => ({
          label: formatRelease(r) ?? "Release",
          chips: ctx.settings.hidesGroups
            ? [{ text: r.release_date ? formatDate(r.release_date) : "Released" }]
            : (toGroupChips(r, ctx).length ? toGroupChips(r, ctx) : [{ text: "Unknown group" }]).map((g, i) => ({
              ...g, detail: i || !r.release_date ? undefined : formatDate(r.release_date),
            })),
        }));
        return { component: { type: "facts", rows }, cursor: page * PAGE_SIZE < response.total_hits ? String(page + 1) : null };
      }
    case "group": {
      const response = await fetchReleases({ group_id: Number(ref.params!.id) }, cursor, ctx);
      return { component: { type: "series", layout: "updates", days: true, items: response.items }, cursor: response.cursor };
    }
    case "types": {
      const items = await Promise.all(Object.entries(TYPE_COUNTRIES).map(async ([type, country]): Promise<V.Collection> => {
        const { list } = await searchSeries({ orderby: "list_reading", type: [type] }, ctx, 1, DAY);
        return {
          title: type, subtitle: `From ${country}`, covers: unique<string>(list.filter((s) => !isMature(s)).slice(0, 7).map(thumbnailUrl)),
          action: openType(type),
        };
      }));
      return { component: { type: "collections", layout: "tiles", items } };
    }
    case "genres":
      return { component: {
        type: "chips",
        groups: [{ chips: (await fetchGenreNames(ctx)).filter((g) => !DEMOGRAPHICS.includes(g)).map((g) => ({ text: g, action: openSearchIncluding("genres", g) })) }],
      } };
    case "tags":
      return { component: {
        type: "chips",
        groups: [{ chips: (await fetchCategories(ctx)).slice(0, 40).map((c) => ({ text: c, action: openSearchIncluding("tags", c) })) }],
      } };
    case "person":
      return fetchSeriesGrid(
        (await postCached(`/authors/${encodeURIComponent(ref.params!.id!)}/series`, { orderby: "year" }, DAY, ctx)).series_list, cursor, ctx,
      );
    case "publisher": {
      const { series_list } = await fetchJson(`/publishers/${encodeURIComponent(ref.params!.id!)}/series`, DAY, ctx);
      return fetchSeriesGrid([...series_list].sort((a: any, b: any) => (Number(b.year) || 0) - (Number(a.year) || 0)), cursor, ctx);
    }
    case "related": {
      const relations = relatedSeries(await fetchSeries(argument, ctx));
      const relationById = new Map(relations.map((r) => [r.related_series_id, r.relation_type]));
      const items = (await fetchSeriesByIds([...relationById.keys()].slice(0, 24), ctx)).map((s) => toSeriesItem(
        s, { relation: relationById.get(s.series_id), relationKind: toRelationKind(relationById.get(s.series_id)) },
      ));
      return items.length ? { component: { type: "series", items } } : emptySection("Nothing to Show", "book");
    }
    case "recommended":
    case "alike": {
      const suggested = toSuggestions(await fetchSeries(argument, ctx))[name].slice(0, 12);
      const votesById = new Map(suggested.map((r) => [r.series_id, r.weight]));
      const items = (await fetchSeriesByIds([...votesById.keys()], ctx)).map((s) => toSeriesItem(
        s,
        name === "recommended" && votesById.get(s.series_id) ? { note: `${votesById.get(s.series_id)} votes`, votes: votesById.get(s.series_id) } : {},
      ));
      return items.length ? { component: { type: "series", items } } : emptySection("Nothing to Show", "book");
    }
  }
  throw new Error(`MangaUpdates has no section called ${id}`);
}
