import type * as V from "../../sdk/vendetta";
import { openSearchIncluding, openSearch } from "../../shared/filters";
import { countryOfLanguage, languageCode } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { formatCompact } from "../../shared/numbers";
import { unique } from "../../shared/text";
import { DAY, HOUR, formatDate, isoDate } from "../../shared/time";
import { ALL_TYPES, TYPE_COUNTRIES, DEMOGRAPHICS, TYPE_NAMES, isAllowed, fetchSeriesByIds, periodOptions, searchSeries, fetchJson, isMature, contentRatings, formatThousands, typeChips } from "./api";
import { positionsGained, imageUrl, toSeriesItem, toStackCard, openType } from "./mapping";
import { fetchTags } from "./search";
import { covers, fetchVolumeRows } from "./series";

/** Rankings that have their own page. */
const RANKINGS: Record<string, { title: string; subtitle: string; icon: V.Icon; days?: string[]; query: (days: string) => V.RequestOptions["query"] }> = {
  trending: { title: "Trending", subtitle: "By number of new readers", icon: "flame", days: ["7", "30"], query: (d) => ({ sort_by: `trending_${d}d` }) },
  newcomers: {
    title: "Popular New Series", subtitle: "Started recently", icon: "sparkles", days: ["90", "180", "365"],
    query: (d) => ({ sort_by: "popularity_asc", published_start_date_lower: isoDate(Number(d)) }),
  },
  popular: { title: "Most Popular", subtitle: "By number of users", icon: "crown", query: () => ({ sort_by: "popularity_asc" }) },
  rated: { title: "Highest Rated", subtitle: "By combined score of several sites", icon: "star", query: () => ({ sort_by: "score_desc" }) },
  finished: {
    title: "Recently Completed", subtitle: "All chapters are out", icon: "check",
    // Without a minimum number of chapters, the list would mostly contain one-shots.
    query: () => ({ sort_by: "published_end_date_desc", status: "completed", published_end_date_upper: isoDate(), chapters_lower: 10 }),
  },
};

const openRanking = (type: string, seriesType?: string): V.Action =>
  ({ type: "openPage", page: { id: "ranking", title: RANKINGS[type]!.title, params: { type, ...(seriesType ? { of: seriesType } : {}) } } });
const rankingSection = (type: string, selectors: V.Selector[], placeholder: V.Section["placeholder"] = "rail"): V.Section =>
  ({ id: type, title: RANKINGS[type]!.title, subtitle: RANKINGS[type]!.subtitle, selectors, seeAll: openRanking(type), placeholder });
/** The endless list at the end of a page. */
const allSeriesSection = (extra: Partial<V.Section>): V.Section => ({ id: "all", title: "All Series", placeholder: "grid", endless: true, ...extra });

const DECADES = [2020, 2010, 2000, 1990, 1980, 1970];

export async function page(ref: V.PageRef, ctx: V.Context): Promise<V.Page> {
  switch (ref.id) {
    case "home":
      return {
        title: "MangaBaka",
        sections: [
          { id: "followed", title: "New Chapters from Your Library", component: { type: "series", library: "newChapters" } },
          { id: "history", title: "Reading History", component: { type: "series", library: "history" } },
          rankingSection("trending", [typeChips]),
          { id: "types", title: "Explore by Type", placeholder: { type: "collections", layout: "tiles" } },
          rankingSection("newcomers", [typeChips]),
          rankingSection("popular", [typeChips], "columns"),
          {
            id: "stacks", title: "Stacks", subtitle: "Lists made by users",
            seeAll: { type: "openPage", page: { id: "stacks", title: "Stacks" } }, placeholder: { type: "collections" },
          },
          {
            id: "rising", title: "Rising in Libraries", subtitle: "Added more often than usual",
            selectors: [{ id: "days", options: periodOptions("7", "30", "90") }], placeholder: "rail",
          },
          rankingSection("rated", [typeChips]),
          { id: "gems", title: "Hidden Gems", subtitle: "Highly rated, but little known", placeholder: "rail" },
          { id: "latest", title: "New on MangaBaka", subtitle: "Recently added series", placeholder: "rail", optional: true },
          rankingSection("finished", [typeChips]),
          { ...rankingSection("trending", [typeChips]), id: "spotlight", title: "Spotlight", subtitle: undefined, placeholder: "focus", optional: true },
          { id: "upcoming-days", title: "Volumes Coming Soon", placeholder: "rail", optional: true },
          { id: "pulse", title: "Community Pulse", subtitle: "Statistics of MangaBaka", placeholder: { type: "numbers", layout: "boxes" }, optional: true },
          { id: "news", title: "Manga News", subtitle: "From Anime News Network", placeholder: { type: "links", layout: "articles" }, optional: true },
          allSeriesSection({ selectors: [typeChips], optional: true }),
        ],
      };
    case "browse":
      return {
        title: "Browse",
        sections: [
          {
            id: "ways",
            component: {
              type: "chips", layout: "row",
              items: [
                { text: "Surprise Me", icon: "shuffle", action: openSearch({ sort: { type: "select", value: "random" } }) },
                { text: "Trending", icon: "flame", action: openRanking("trending") },
                { text: "Stacks", icon: "stack", action: { type: "openPage", page: { id: "stacks", title: "Stacks" } } },
                { text: "Coming Soon", icon: "calendar", action: { type: "openPage", page: { id: "releases", title: "Releases" } } },
              ],
            },
          },
          { id: "types", title: "Explore by Type", placeholder: { type: "collections", layout: "tiles" } },
          {
            id: "charts",
            title: "Charts",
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
            component: {
              type: "chips",
              groups: [{ chips: DEMOGRAPHICS.map((d) => ({ text: d, action: openSearch({ demographic: { type: "select", value: d } }) })) }],
            },
          },
          {
            id: "decades",
            title: "Decades",
            component: {
              type: "chips",
              groups: [{
                chips: DECADES.map((from) => ({
                  text: `${from}s`,
                  action: openSearch({ sort: { type: "select", value: "popularity_asc" }, year: { type: "range", min: from, max: from + 9 } }),
                })),
              }],
            },
          },
        ],
      };
    case "type": {
      const type = ref.params!.type!;
      const count = (await withFallback<any>(searchSeries({ type, limit: 6, sort_by: "popularity_asc" }, ctx, DAY), undefined))?.pagination?.count;
      const rankingOfType = (id: string, placeholder: V.Section["placeholder"] = "rail"): V.Section => ({
        ...rankingSection(id, [], placeholder), seeAll: openRanking(id, type),
      });
      return {
        title: TYPE_NAMES[type],
        sections: [
          {
            id: "about",
            component: {
              type: "text", layout: "box", icon: "book",
              title: count ? `${formatThousands(count)} series` : TYPE_NAMES[type],
              text: {
                manga: "Comics from Japan, read from right to left.", manhwa: "Comics from Korea, mostly in colour and read from top to bottom.",
                manhua: "Comics from China, Hong Kong and Taiwan, mostly read from top to bottom.",
              }[type] ?? "",
            },
          },
          rankingOfType("trending"),
          rankingOfType("popular", "columns"),
          rankingOfType("newcomers"),
          rankingOfType("rated"),
          allSeriesSection({}),
        ],
      };
    }
    case "releases":
      return {
        title: "Releases",
        sections: [{
          id: "upcoming", title: "Upcoming Volumes", subtitle: "Announced by publishers", selectors: [typeChips], placeholder: "updates",
          endless: true,
        }],
      };
    case "ranking": {
      const periods = RANKINGS[ref.params?.type ?? ""]?.days;
      return {
        title: ref.title,
        sections: [{
          id: "ranking",
          selectors: [
            ...(periods ? [{ id: "days", options: periodOptions(...periods) }] : []),
            { id: "type", style: "menu", options: ALL_TYPES, selected: ref.params?.of },
          ],
          placeholder: "grid",
          endless: true,
        }],
      };
    }
    case "stacks":
      return {
        title: "Stacks",
        sections: [{
          id: "all-stacks",
          selectors: [{ id: "sort", options: [{ id: "vote_count_desc", title: "Best" }, { id: "updated_at_desc", title: "Newest" }] }],
          placeholder: { type: "collections", layout: "grid" }, endless: true,
        }],
      };
    case "person":
    case "stack":
      return { title: ref.title, sections: [{ id: ref.id, placeholder: "grid", endless: true }], follow: ref.id === "person" ? "person" : undefined };
  }
  throw new Error(`MangaBaka has no page called ${ref.id}`);
}

const nextPage = (data: any): string | null => (data.pagination?.next ? String(data.pagination.page + 1) : null);
const toGrid = (data: any, ctx: V.Context, canShow: (s: any) => boolean = isAllowed(ctx)): V.SectionContent => ({
  component: { type: "series", layout: "grid", items: data.data.filter(canShow).map((s: any) => toSeriesItem(s, ctx)) },
  cursor: nextPage(data),
});
const typeQuery = (selected?: string) => (selected && selected !== "all" ? { type: selected } : {});

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const toRail = (list: any[], ranked = false): V.SectionContent => ({
    component: { type: "series", items: list.filter(isAllowed(ctx)).slice(0, 20).map((s) => toSeriesItem(s, ctx)), ranked },
  });
  // The page of a type has no type selector.
  const type = ref.id === "type" ? ref.params!.type : selected.type;
  const [name, argument] = id.split(":");
  switch (name) {
    case "latest":
      // New entries often have no cover yet.
      return toRail((await searchSeries({ sort_by: "latest", limit: 40 }, ctx, 600)).data.filter((s: any) => s.cover?.url_template));
    case "trending":
    case "newcomers":
    case "rated":
    case "finished":
    case "popular": {
      const ranking = RANKINGS[name]!;
      const { data } = await searchSeries({ ...ranking.query(ranking.days?.[0] ?? ""), ...typeQuery(type) }, ctx);
      if (name !== "popular") return toRail(data, name !== "finished" && name !== "newcomers");
      const scope = typeQuery(type).type ? "type" : "global";
      const items = data.filter(isAllowed(ctx)).slice(0, 15).map((s: any) => toSeriesItem(s, ctx, { change: positionsGained(s, scope) }));
      return { component: { type: "series", layout: "columns", items } };
    }
    case "spotlight": {
      const { data } = await searchSeries({ ...RANKINGS.trending!.query("7"), ...typeQuery(type) }, ctx);
      return { component: {
        type: "series", layout: "focus",
        items: data.filter(isAllowed(ctx)).slice(0, 10).map((s: any) => toSeriesItem(s, ctx, { cover: imageUrl(s.cover, 480) })),
      } };
    }
    case "all":
      return toGrid(await searchSeries({ sort_by: "popularity_asc", ...typeQuery(type), limit: 30, page: Number(cursor ?? 1) }, ctx), ctx);
    case "types": {
      const items = await Promise.all(Object.keys(TYPE_COUNTRIES).map(async (type): Promise<V.Collection> => {
        const response = await searchSeries({ type, limit: 10, sort_by: "popularity_asc" }, ctx, DAY);
        return {
          title: TYPE_NAMES[type]!,
          subtitle: `From ${TYPE_COUNTRIES[type]}`,
          note: `${formatThousands(response.pagination.count)} series`,
          covers: unique<string>(response.data.filter(isAllowed(ctx)).filter((s: any) => !isMature(s)).slice(0, 7).map((s: any) => imageUrl(s.cover, 240))),
          action: openType(type),
        };
      }));
      return { component: { type: "collections", layout: "tiles", items } };
    }
    case "genres": {
      const tags = await fetchTags(ctx);
      return { component: { type: "chips", groups: [{ chips: tags.genres.map((g) => ({ text: g.title, action: openSearchIncluding("genres", g.id) })) }] } };
    }
    case "ranking": {
      const ranking = RANKINGS[ref.params?.type ?? ""];
      if (!ranking) break;
      return toGrid(
        await searchSeries(
          { ...ranking.query(selected.days ?? ranking.days?.[0] ?? ""), ...typeQuery(selected.type), limit: 30, page: Number(cursor ?? 1) }, ctx,
        ),
        ctx,
      );
    }
    case "rising":
      return toRail(
        (await fetchJson(
          "/v2/series/discover/rising", { window_days: selected.days ?? "7", limit: 20, content_rating: contentRatings(ctx), schema: "full" }, HOUR,
          ctx,
        )).data,
        true,
      );
    case "gems":
      return toRail((await fetchJson("/v2/series/discover/hidden-gems", { limit: 20, content_rating: contentRatings(ctx), schema: "full" }, HOUR, ctx)).data);
    case "stacks":
    case "all-stacks": {
      const isAll = name === "all-stacks";
      const data = await fetchJson("/v2/stacks/search", {
        sort_by: selected.sort ?? "vote_count_desc", entries_lower: 5, content_rating: contentRatings(ctx), limit: 20, page: Number(cursor ?? 1),
      }, HOUR, ctx);
      return { component: { type: "collections", layout: isAll ? "grid" : "rail", items: data.data.map(toStackCard) }, cursor: isAll ? nextPage(data) : null };
    }
    case "stack": {
      const { data } = await fetchJson(`/v2/stacks/${encodeURIComponent(ref.params!.id!)}`, {}, 300, ctx);
      const ids = unique<number>(data.entries.map((e: any) => e.series?.id));
      const start = Number(cursor ?? 0);
      // Stacks don't contain genres, so the series are fetched separately.
      const seriesById = new Map<number, any>((await fetchSeriesByIds(ids.slice(start, start + 50), ctx)).map((s) => [s.id, s]));
      const pagination = start + 50 < ids.length ? { page: start + 49, next: true } : undefined;
      return toGrid({ data: ids.map((id) => seriesById.get(id)).filter(Boolean), pagination }, ctx);
    }
    case "person": {
      const name = ref.params!.name!;
      const data = await searchSeries({ staff: name, sort_by: "popularity_asc", limit: 50, page: Number(cursor ?? 1) }, ctx, DAY);
      // The search also returns people who share only one of the names, and the order of the names varies.
      const sortedWords = (text: string) => text.toLowerCase().split(/[\s.,]+/).sort().join(" ");
      const isByPerson = (s: any) => [...(s.authors ?? []), ...(s.artists ?? [])].some((n: string) => sortedWords(n) === sortedWords(name));
      return toGrid(data, ctx, (s) => isAllowed(ctx)(s) && isByPerson(s));
    }
    case "upcoming":
      return fetchUpcoming(selected.type, Number(cursor ?? 1), ctx);
    case "upcoming-days": {
      const { component } = await fetchUpcoming(undefined, 1, ctx);
      const byDay = new Map<string, V.SeriesItem[]>();
      // The subtitle starts with the release date.
      for (const i of component.items) {
        const [day, publisher] = (i.subtitle ?? "").split(" · ");
        byDay.set(day!, [...(byDay.get(day!) ?? []), { ...i, note: i.chapter, subtitle: publisher }]);
      }
      return { component: { type: "series", size: "small", groups: [...byDay].slice(0, 7).map(([title, items]) => ({ title, items })) } };
    }
    case "pulse":
      return { component: { type: "numbers", layout: "boxes", items: toPulseStats((await fetchJson("/v0/frontpage/community-pulse", {}, HOUR, ctx))) } };
    case "news": {
      const { data } = await fetchJson("/v2/news", { only_primary: true, limit: 50 }, HOUR, ctx);
      const items = data.filter((n: any) => /manga|manhwa|manhua|webtoon/i.test(n.title) && !/anime|novel|film|movie|live-action|game|stage/i.test(n.title)).slice(0, 8);
      return { component: { type: "links", layout: "articles", items: items.map((n: any): V.Link => ({
        title: n.title, source: n.author ?? "Anime News Network", createdAt: n.published_at, image: imageUrl(n.series?.[0]?.cover, 240), action: { type: "openUrl", url: n.url },
      })) } };
    }
    case "covers": {
      const list = await covers(argument!, ctx);
      return { component: list.length
        ? {
          type: "pictures", layout: "grid",
          items: list.map((c) => ({
            image: c.thumbnail ?? c.image, caption: c.label?.split(" · ")[0], flag: countryOfLanguage(languageCode(c.label?.split(" · ").at(-1))),
          })),
        }
        : { type: "text", layout: "page", title: "No Covers", icon: "book" } };
    }
    case "volumes":
      return { component: { type: "facts", rows: await fetchVolumeRows(selected.edition || ref.params?.edition || argument!, ctx) } };
  }
  throw new Error(`MangaBaka has no section called ${id}`);
}

/** The site's statistics with the change since last week. */
function toPulseStats(p: any): V.Stat[] {
  const toStat = (label: string, field: string): V.Stat | undefined => {
    const [current, previous] = [p[`${field}_count`], p[`${field}_count_prev_week`]];
    if (!current) return undefined;
    const change = previous ? ((current - previous) / previous) * 100 : 0;
    return {
      label, value: formatCompact(Math.round(current)),
      growth: Math.abs(change) >= 0.05 ? `${change > 0 ? "+" : ""}${change.toFixed(1)}%` : undefined, note: previous ? `${formatCompact(Math.round(previous))} a week ago` : undefined,
    };
  };
  return [toStat("Series", "active_series"), toStat("New This Week", "new_series_7d"), toStat("Readers", "registered_user"), toStat("Library Entries", "public_entry"),
    toStat("Chapters Read", "chapters_read"), toStat("Volumes Read", "volumes_read")].filter((f) => f !== undefined);
}

/** Fetches announced volumes. */
async function fetchUpcoming(type: string | undefined, firstPage: number, ctx: V.Context) {
  const items: V.SeriesItem[] = [];
  const fetchWorks = (page: number) => fetchJson("/v1/works/upcoming", { days: 180, limit: 50, page }, 6 * HOUR, ctx);
  // A series is only listed once, even if several of its volumes or editions are announced.
  const shownIds = new Set<number>();
  for (let page = 1; page < firstPage; page++) for (const w of (await fetchWorks(page)).data) shownIds.add(w.series_id);
  let pageToLoad: number | null = firstPage;
  // Only the series has the type, so up to four pages are fetched until enough releases match.
  for (let tries = 0; tries < 4 && pageToLoad && items.length < 15; tries++) {
    const data: any = await fetchWorks(pageToLoad);
    pageToLoad = data.pagination.next ? pageToLoad + 1 : null;
    const series = await fetchSeriesByIds(unique<number>(data.data.map((w: any) => w.series_id)), ctx);
    const seriesById = new Map<number, any>(series.filter(isAllowed(ctx)).filter((s: any) => !type || type === "all" || s.type === type).map((s: any) => [s.id, s]));
    for (const work of data.data) {
      const manga = seriesById.get(work.series_id);
      if (!manga || shownIds.has(work.series_id)) continue;
      shownIds.add(work.series_id);
      const edition = work.collections?.[0];
      items.push(toSeriesItem(manga, ctx, {
        chapter: `Vol. ${work.sequence_string}`,
        subtitle: unique([work.release_date && formatDate(work.release_date), edition?.publisher?.name]).join(" · "),
      }));
    }
  }
  return { component: { type: "series" as const, layout: "updates" as const, items }, cursor: pageToLoad ? String(pageToLoad) : null };
}
