import type * as V from "../../sdk/vendetta";
import { include, search } from "../../shared/filters";
import { flag, languageCode } from "../../shared/links";
import { optional } from "../../shared/missing";
import { compact } from "../../shared/numbers";
import { unique } from "../../shared/text";
import { DAY, HOUR, date, isoDay } from "../../shared/time";
import { ALL_TYPES, COUNTRIES, DEMOGRAPHICS, TYPES, allowed, batch, days, find, get, isMature, ratings, thousands, typeChips } from "./api";
import { climbed, image, item, stackItem, typePage } from "./mapping";
import { tagList } from "./search";
import { covers, volumes } from "./series";

/** Rankings with a page of their own. */
const RANKINGS: Record<string, { title: string; subtitle: string; icon: V.Icon; days?: string[]; query: (days: string) => V.RequestOptions["query"] }> = {
  trending: { title: "Trending", subtitle: "Gaining readers the fastest", icon: "flame", days: ["7", "30"], query: (d) => ({ sort_by: `trending_${d}d` }) },
  newcomers: { title: "Popular New Series", subtitle: "Started not long ago", icon: "sparkles", days: ["90", "180", "365"], query: (d) => ({ sort_by: "popularity_asc", published_start_date_lower: isoDay(Number(d)) }) },
  popular: { title: "Most Popular", subtitle: "In the most libraries", icon: "crown", query: () => ({ sort_by: "popularity_asc" }) },
  rated: { title: "Highest Rated", subtitle: "Scores from here and other sites", icon: "star", query: () => ({ sort_by: "score_desc" }) },
  finished: {
    title: "Recently Completed", subtitle: "Ready to read to the end", icon: "check",
    // Without a few chapters, this would mostly be one-shots.
    query: () => ({ sort_by: "published_end_date_desc", status: "completed", published_end_date_upper: isoDay(), chapters_lower: 10 }),
  },
};

const rankingPage = (type: string, of?: string): V.Action =>
  ({ type: "openPage", page: { id: "ranking", title: RANKINGS[type]!.title, params: { type, ...(of ? { of } : {}) } } });
const rankingSection = (type: string, selectors: V.Selector[], placeholder: V.Section["placeholder"] = "rail"): V.Section =>
  ({ id: type, title: RANKINGS[type]!.title, subtitle: RANKINGS[type]!.subtitle, selectors, seeAll: rankingPage(type), placeholder });
/** All there is, for the end of a page. */
const everything = (extra: Partial<V.Section>): V.Section => ({ id: "all", title: "All Series", placeholder: "grid", endless: true, ...extra });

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
          { id: "stacks", title: "Reader Stacks", subtitle: "Lists that readers put together", seeAll: { type: "openPage", page: { id: "stacks", title: "Reader Stacks" } }, placeholder: { type: "collections" } },
          { id: "rising", title: "Rising in Libraries", subtitle: "Added by more readers than usual", selectors: [{ id: "days", options: days("7", "30", "90") }], placeholder: "rail" },
          rankingSection("rated", [typeChips]),
          { id: "gems", title: "Hidden Gems", subtitle: "Loved by the few who know them", placeholder: "rail" },
          { id: "latest", title: "New on MangaBaka", subtitle: "The newest entries", placeholder: "rail", optional: true },
          rankingSection("finished", [typeChips]),
          { ...rankingSection("trending", [typeChips]), id: "spotlight", title: "Spotlight", subtitle: undefined, placeholder: "focus", optional: true },
          { id: "upcoming-days", title: "Volumes Coming Soon", placeholder: "rail", optional: true },
          { id: "pulse", title: "Community Pulse", subtitle: "All of MangaBaka in numbers", placeholder: { type: "numbers", layout: "boxes" }, optional: true },
          { id: "news", title: "Manga News", subtitle: "From Anime News Network", placeholder: { type: "links", layout: "articles" }, optional: true },
          everything({ selectors: [typeChips], optional: true }),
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
                { text: "Surprise Me", icon: "shuffle", action: search({ sort: { type: "select", value: "random" } }) },
                { text: "Trending", icon: "flame", action: rankingPage("trending") },
                { text: "Stacks", icon: "stack", action: { type: "openPage", page: { id: "stacks", title: "Reader Stacks" } } },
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
              groups: [{ links: Object.entries(RANKINGS).map(([type, r]) => ({ title: r.title, subtitle: r.subtitle, icon: r.icon, action: rankingPage(type) })) }],
            },
          },
          { id: "genres", title: "Genres", placeholder: { type: "chips" } },
          { id: "readers", title: "Made For", component: { type: "chips", groups: [{ chips: DEMOGRAPHICS.map((d) => ({ text: d, action: search({ demographic: { type: "select", value: d } }) })) }] } },
          {
            id: "decades",
            title: "By Time",
            component: {
              type: "chips",
              groups: [{
                chips: DECADES.map((from) => ({
                  text: `${from}s`,
                  action: search({ sort: { type: "select", value: "popularity_asc" }, year: { type: "range", min: from, max: from + 9 } }),
                })),
              }],
            },
          },
        ],
      };
    case "type": {
      const type = ref.params!.type!;
      const count = (await optional<any>(find({ type, limit: 6, sort_by: "popularity_asc" }, ctx, DAY), undefined))?.pagination?.count;
      const ranked = (id: string, placeholder: V.Section["placeholder"] = "rail"): V.Section => ({ ...rankingSection(id, [], placeholder), seeAll: rankingPage(id, type) });
      return {
        title: TYPES[type],
        sections: [
          {
            id: "about",
            component: {
              type: "text", layout: "box", icon: "book",
              title: count ? `${thousands(count)} series` : TYPES[type],
              text: { manga: "Comics from Japan, read from right to left.", manhwa: "Comics from Korea, mostly in colour and read from top to bottom.", manhua: "Comics from China, Hong Kong and Taiwan, mostly read from top to bottom." }[type] ?? "",
            },
          },
          ranked("trending"),
          ranked("popular", "columns"),
          ranked("newcomers"),
          ranked("rated"),
          everything({}),
        ],
      };
    }
    case "releases":
      return {
        title: "Releases",
        sections: [{ id: "upcoming", title: "Upcoming Volumes", subtitle: "Announced by publishers", selectors: [typeChips], placeholder: "updates", endless: true }],
      };
    case "ranking": {
      const periods = RANKINGS[ref.params?.type ?? ""]?.days;
      return {
        title: ref.title,
        sections: [{
          id: "ranking",
          selectors: [
            ...(periods ? [{ id: "days", options: days(...periods) }] : []),
            { id: "type", style: "menu", options: ALL_TYPES, selected: ref.params?.of },
          ],
          placeholder: "grid",
          endless: true,
        }],
      };
    }
    case "stacks":
      return {
        title: "Reader Stacks",
        sections: [{ id: "all-stacks", selectors: [{ id: "sort", options: [{ id: "vote_count_desc", title: "Best" }, { id: "updated_at_desc", title: "Newest" }] }], placeholder: { type: "collections", layout: "grid" }, endless: true }],
      };
    case "person":
    case "stack":
      return { title: ref.title, sections: [{ id: ref.id, placeholder: "grid", endless: true }], follow: ref.id === "person" ? "person" : undefined };
  }
  throw new Error(`MangaBaka has no page called ${ref.id}`);
}

const next = (data: any): string | null => (data.pagination?.next ? String(data.pagination.page + 1) : null);
const grid = (data: any, ctx: V.Context, keep: (s: any) => boolean = allowed(ctx)): V.SectionContent => ({
  component: { type: "series", layout: "grid", items: data.data.filter(keep).map((s: any) => item(s, ctx)) },
  cursor: next(data),
});
const ofType = (selected?: string) => (selected && selected !== "all" ? { type: selected } : {});

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const rail = (list: any[], ranked = false): V.SectionContent => ({
    component: { type: "series", items: list.filter(allowed(ctx)).slice(0, 20).map((s) => item(s, ctx)), ranked },
  });
  // The page of a type is only about that one.
  const type = ref.id === "type" ? ref.params!.type : selected.type;
  const [name, series] = id.split(":");
  switch (name) {
    case "latest":
      // New entries often have no cover yet.
      return rail((await find({ sort_by: "latest", limit: 40 }, ctx, 600)).data.filter((s: any) => s.cover?.url_template));
    case "trending":
    case "newcomers":
    case "rated":
    case "finished":
    case "popular": {
      const ranking = RANKINGS[name]!;
      const { data } = await find({ ...ranking.query(ranking.days?.[0] ?? ""), ...ofType(type) }, ctx);
      if (name !== "popular") return rail(data, name !== "finished" && name !== "newcomers");
      const within = ofType(type).type ? "type" : "global";
      const items = data.filter(allowed(ctx)).slice(0, 15).map((s: any) => item(s, ctx, { change: climbed(s, within) }));
      return { component: { type: "series", layout: "columns", items } };
    }
    case "spotlight": {
      const { data } = await find({ ...RANKINGS.trending!.query("7"), ...ofType(type) }, ctx);
      return { component: { type: "series", layout: "focus", items: data.filter(allowed(ctx)).slice(0, 10).map((s: any) => item(s, ctx, { cover: image(s.cover, 480) })) } };
    }
    case "all":
      return grid(await find({ sort_by: "popularity_asc", ...ofType(type), limit: 30, page: Number(cursor ?? 1) }, ctx), ctx);
    case "types": {
      const items = await Promise.all(Object.keys(COUNTRIES).map(async (type): Promise<V.Collection> => {
        const found = await find({ type, limit: 10, sort_by: "popularity_asc" }, ctx, DAY);
        return {
          title: TYPES[type]!,
          subtitle: `From ${COUNTRIES[type]}`,
          note: `${thousands(found.pagination.count)} series`,
          covers: unique<string>(found.data.filter(allowed(ctx)).filter((s: any) => !isMature(s)).slice(0, 7).map((s: any) => image(s.cover, 240))),
          action: typePage(type),
        };
      }));
      return { component: { type: "collections", layout: "tiles", items } };
    }
    case "genres": {
      const known = await tagList(ctx);
      return { component: { type: "chips", groups: [{ chips: known.genres.map((g) => ({ text: g.title, action: include("genres", g.id) })) }] } };
    }
    case "ranking": {
      const ranking = RANKINGS[ref.params?.type ?? ""];
      if (!ranking) break;
      return grid(await find({ ...ranking.query(selected.days ?? ranking.days?.[0] ?? ""), ...ofType(selected.type), limit: 30, page: Number(cursor ?? 1) }, ctx), ctx);
    }
    case "rising":
      return rail((await get("/v2/series/discover/rising", { window_days: selected.days ?? "7", limit: 20, content_rating: ratings(ctx), schema: "full" }, HOUR, ctx)).data, true);
    case "gems":
      return rail((await get("/v2/series/discover/hidden-gems", { limit: 20, content_rating: ratings(ctx), schema: "full" }, HOUR, ctx)).data);
    case "stacks":
    case "all-stacks": {
      const isAll = name === "all-stacks";
      const data = await get("/v2/stacks/search", {
        sort_by: selected.sort ?? "vote_count_desc", entries_lower: 5, content_rating: ratings(ctx), limit: 20, page: Number(cursor ?? 1),
      }, HOUR, ctx);
      return { component: { type: "collections", layout: isAll ? "grid" : "rail", items: data.data.map(stackItem) }, cursor: isAll ? next(data) : null };
    }
    case "stack": {
      const { data } = await get(`/v2/stacks/${encodeURIComponent(ref.params!.id!)}`, {}, 300, ctx);
      const ids = unique<number>(data.entries.map((e: any) => e.series?.id));
      const start = Number(cursor ?? 0);
      // Stacks come without genres.
      const known = new Map<number, any>((await batch(ids.slice(start, start + 50), ctx)).map((s) => [s.id, s]));
      const more = start + 50 < ids.length ? { page: start + 49, next: true } : undefined;
      return grid({ data: ids.map((id) => known.get(id)).filter(Boolean), pagination: more }, ctx);
    }
    case "person": {
      const name = ref.params!.name!;
      const data = await find({ staff: name, sort_by: "popularity_asc", limit: 50, page: Number(cursor ?? 1) }, ctx, DAY);
      // The search also finds people with only one of the names.
      const words = (text: string) => text.toLowerCase().split(/[\s.,]+/).sort().join(" ");
      const isTheirs = (s: any) => [...(s.authors ?? []), ...(s.artists ?? [])].some((n: string) => words(n) === words(name));
      return grid(data, ctx, (s) => allowed(ctx)(s) && isTheirs(s));
    }
    case "upcoming":
      return upcoming(selected.type, Number(cursor ?? 1), ctx);
    case "upcoming-days": {
      const { component } = await upcoming(undefined, 1, ctx);
      const byDay = new Map<string, V.SeriesItem[]>();
      // The line starts with the date.
      for (const i of component.items) {
        const [day, publisher] = (i.subtitle ?? "").split(" · ");
        byDay.set(day!, [...(byDay.get(day!) ?? []), { ...i, note: i.chapter, subtitle: publisher }]);
      }
      return { component: { type: "series", size: "small", groups: [...byDay].slice(0, 7).map(([title, items]) => ({ title, items })) } };
    }
    case "pulse":
      return { component: { type: "numbers", layout: "boxes", items: pulse((await get("/v0/frontpage/community-pulse", {}, HOUR, ctx))) } };
    case "news": {
      const { data } = await get("/v2/news", { only_primary: true, limit: 50 }, HOUR, ctx);
      const items = data.filter((n: any) => /manga|manhwa|manhua|webtoon/i.test(n.title) && !/anime|novel|film|movie|live-action|game|stage/i.test(n.title)).slice(0, 8);
      return { component: { type: "links", layout: "articles", items: items.map((n: any): V.Link => ({
        title: n.title, source: n.author ?? "Anime News Network", createdAt: n.published_at, image: image(n.series?.[0]?.cover, 240), action: { type: "openUrl", url: n.url },
      })) } };
    }
    case "covers": {
      const list = await covers(series!, ctx);
      return { component: list.length
        ? { type: "pictures", layout: "grid", items: list.map((c) => ({ image: c.thumbnail ?? c.image, caption: c.label?.split(" · ")[0], flag: flag(languageCode(c.label?.split(" · ").at(-1))) })) }
        : { type: "text", layout: "page", title: "No Covers", icon: "book" } };
    }
    case "volumes":
      return { component: { type: "facts", rows: await volumes(selected.edition || ref.params?.edition || series!, ctx) } };
  }
  throw new Error(`MangaBaka has no section called ${id}`);
}

/** The site's own counters, next to those of last week. */
function pulse(p: any): V.Stat[] {
  const figure = (label: string, key: string): V.Stat | undefined => {
    const [now, before] = [p[`${key}_count`], p[`${key}_count_prev_week`]];
    if (!now) return undefined;
    const change = before ? ((now - before) / before) * 100 : 0;
    return {
      label, value: compact(Math.round(now)),
      growth: Math.abs(change) >= 0.05 ? `${change > 0 ? "+" : ""}${change.toFixed(1)}%` : undefined, note: before ? `${compact(Math.round(before))} a week ago` : undefined,
    };
  };
  return [figure("Series", "active_series"), figure("New This Week", "new_series_7d"), figure("Readers", "registered_user"), figure("Library Entries", "public_entry"),
    figure("Chapters Read", "chapters_read"), figure("Volumes Read", "volumes_read")].filter((f) => f !== undefined);
}

/** Volumes that publishers have announced. */
async function upcoming(type: string | undefined, start: number, ctx: V.Context) {
  const items: V.SeriesItem[] = [];
  const works = (page: number) => get("/v1/works/upcoming", { days: 180, limit: 50, page }, 6 * HOUR, ctx);
  // One line for each series, however many of its volumes and editions are coming.
  const seen = new Set<number>();
  for (let page = 1; page < start; page++) for (const w of (await works(page)).data) seen.add(w.series_id);
  let next: number | null = start;
  // Only the series says what type it is, so look a few pages ahead until there is something to show.
  for (let tries = 0; tries < 4 && next && items.length < 15; tries++) {
    const data: any = await works(next);
    next = data.pagination.next ? next + 1 : null;
    const found = await batch(unique<number>(data.data.map((w: any) => w.series_id)), ctx);
    const known = new Map<number, any>(found.filter(allowed(ctx)).filter((s: any) => !type || type === "all" || s.type === type).map((s: any) => [s.id, s]));
    for (const work of data.data) {
      const s = known.get(work.series_id);
      if (!s || seen.has(work.series_id)) continue;
      seen.add(work.series_id);
      const edition = work.collections?.[0];
      items.push(item(s, ctx, {
        chapter: `Vol. ${work.sequence_string}`,
        subtitle: unique([work.release_date && date(work.release_date), edition?.publisher?.name]).join(" · "),
      }));
    }
  }
  return { component: { type: "series" as const, layout: "updates" as const, items }, cursor: next ? String(next) : null };
}
