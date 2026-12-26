import type * as V from "../../sdk/vendetta";
import { openSearchIncluding, openSearch } from "../../shared/filters";
import { formatCompact } from "../../shared/numbers";
import { unique } from "../../shared/text";
import { DAY, HOUR, currentYear } from "../../shared/time";
import { ALL_TYPES, type ResourcePage, COUNTRIES, DEMOGRAPHICS, ITEM_QUERY, type Resource, PAGE_SIZE, type Query, TYPES, isAllowed, searchSeries, fetchResources, subtypeFilter, fetchTrending, typeChips } from "./api";
import { REACTION_QUERY, toPeople, fetchCharacters, imageUrl, toSeriesItem, toReview } from "./mapping";
import { fetchCategories, toSlug } from "./search";

const yearOptions = (): V.Choice[] => [0, 1, 2].map((ago) => String(currentYear() - ago)).map((id) => ({ id, title: id }));

/** Rankings that have their own page. */
const RANKINGS: Record<string, { title: string; subtitle: string; icon: V.Icon; hasYears?: boolean; query?: (year: string) => Query }> = {
  trending: { title: "Trending This Week", subtitle: "Recently added by many users", icon: "flame" },
  publishing: {
    title: "Top Publishing", subtitle: "Popular ongoing series", icon: "book",
    query: () => ({ "filter[status]": "current", sort: "popularityRank" }),
  },
  rated: { title: "Highest Rated", subtitle: "By user score", icon: "star", query: () => ({ sort: "ratingRank" }) },
  popular: { title: "Most Popular", subtitle: "By number of users", icon: "crown", query: () => ({ sort: "popularityRank" }) },
  newcomers: {
    title: "Popular New Series", subtitle: "By start year", icon: "sparkles", hasYears: true,
    query: (y) => ({ "filter[year]": `${y}..${y}`, sort: "popularityRank" }),
  },
  favourites: { title: "Most Favorited", subtitle: "By number of favorites", icon: "heart", query: () => ({ sort: "-favoritesCount" }) },
  gems: {
    title: "Hidden Gems", subtitle: "Highly rated, but little known", icon: "seal",
    query: () => ({ "filter[userCount]": "20..500", "filter[averageRating]": "78..", sort: "-averageRating" }),
  },
  finished: {
    title: "Popular Completed Series", subtitle: "All chapters are out", icon: "check",
    query: () => ({ "filter[status]": "finished", "filter[chapterCount]": "10..", sort: "popularityRank" }),
  },
};
const openRanking = (type: string, subtype?: string): V.Action =>
  ({ type: "openPage", page: { id: "ranking", title: RANKINGS[type]!.title, params: { type, ...(subtype ? { of: subtype } : {}) } } });
const openType = (type: string): V.Action => ({ type: "openPage", page: { id: "type", title: TYPES[type], params: { type } } });
const rankingSection = (type: string, extra: Partial<V.Section> = {}): V.Section => {
  const { title, hasYears } = RANKINGS[type]!;
  return {
    id: type, title, selectors: hasYears ? [{ id: "year", options: yearOptions() }] : undefined, seeAll: openRanking(type), placeholder: "rail",
    ...extra,
  };
};
const allSeriesSection = (extra: Partial<V.Section>): V.Section => ({ id: "all", title: "All Series", placeholder: "grid", endless: true, ...extra });

export function page(ref: V.PageRef): V.Page {
  switch (ref.id) {
    case "home":
      return {
        title: "Kitsu",
        sections: [
          { id: "history", title: "Reading History", component: { type: "series", library: "history" } },
          rankingSection("trending"),
          rankingSection("publishing"),
          {
            id: "categories", title: "Categories", seeAll: { type: "openPage", page: { id: "categories", title: "Categories" } },
            placeholder: { type: "chips", layout: "row" },
          },
          rankingSection("rated"),
          rankingSection("popular"),
          rankingSection("newcomers", { optional: true }),
          {
            id: "reactions", title: "Recent Reactions", seeAll: { type: "openPage", page: { id: "reactions", title: "Recent Reactions" } },
            placeholder: { type: "comments", layout: "cards" }, optional: true,
          },
          rankingSection("favourites", { optional: true }),
          rankingSection("gems", { optional: true }),
          { id: "types", title: "Explore by Type", placeholder: { type: "collections", layout: "tiles" }, optional: true },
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
            component: {
              type: "chips",
              groups: [{ chips: DEMOGRAPHICS.map((d) => ({ text: d, action: openSearch({ demographic: { type: "select", value: toSlug(d) } }) })) }],
            },
          },
        ],
      };
    case "categories":
      return {
        title: ref.title,
        sections: [{ id: "genres", title: "Genres", placeholder: { type: "chips" } }, { id: "tags", placeholder: { type: "chips" } }],
      };
    case "type": {
      const type = ref.params!.type!;
      const ranked = (id: string) => rankingSection(id, { seeAll: openRanking(id, type) });
      return { title: TYPES[type], sections: [...["trending", "popular", "newcomers", "rated"].map(ranked), allSeriesSection({})] };
    }
    case "ranking":
      return {
        title: ref.title,
        sections: [{
          id: "ranking",
          selectors: [
            ...(RANKINGS[ref.params?.type ?? ""]?.hasYears ? [{ id: "year", options: yearOptions() }] : []),
            { id: "type", style: "menu", options: ALL_TYPES, selected: ref.params?.of },
          ],
          placeholder: "grid", endless: true,
        }],
      };
    case "reactions":
      return { title: ref.title, sections: [{ id: "allReactions", placeholder: { type: "comments", layout: "reviews" }, endless: true }] };
    case "person":
      return { title: ref.title, sections: [{ id: "person", placeholder: "grid", endless: true }], follow: "person" };
  }
  throw new Error(`Kitsu has no page called ${ref.id}`);
}

const hasType = (subtype?: string) => (m: Resource) => !subtype || subtype === "all" || m.subtype === subtype;

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const offset = Number(cursor ?? 0);
  const nextCursor = (response: ResourcePage) => (response.hasMore ? String(offset + PAGE_SIZE) : null);
  const type = ref.id === "type" ? ref.params!.type : selected.type;
  const toItems = (list: Resource[]) => list.filter(isAllowed(ctx)).map((m) => toSeriesItem(m));
  const toRail = (list: Resource[], ranked = false, size?: "large"): V.SectionContent => ({ component: {
    type: "series", items: toItems(list).slice(0, PAGE_SIZE), ranked, size,
  } });
  const [name, series = ""] = id.split(":");
  const toGrid = (response: ResourcePage): V.SectionContent => ({
    component: { type: "series", layout: "grid", items: toItems(response.data) }, cursor: nextCursor(response),
  });
  switch (name) {
    case "trending":
      return toRail((await fetchTrending(ctx)).filter(hasType(type)), false, "large");
    case "newcomers":
    case "publishing":
    case "popular":
    case "rated":
    case "favourites":
    case "gems":
    case "finished": {
      const { data } = await searchSeries({ ...RANKINGS[name]!.query!(selected.year ?? String(currentYear())), "filter[subtype]": subtypeFilter(type) }, ctx);
      return toRail(data, name !== "newcomers" && name !== "gems");
    }
    case "all":
      return toGrid(await searchSeries({ sort: "popularityRank", "filter[subtype]": subtypeFilter(type), "page[offset]": offset }, ctx));
    case "ranking": {
      const ranking = RANKINGS[ref.params?.type ?? ""];
      if (!ranking) break;
      if (!ranking.query) return { component: { type: "series", layout: "grid", items: toItems((await fetchTrending(ctx)).filter(hasType(type))) } };
      return toGrid(await searchSeries(
        { ...ranking.query(selected.year ?? String(currentYear())), "filter[subtype]": subtypeFilter(type), "page[offset]": offset }, ctx,
      ));
    }
    case "types": {
      const tiles = await Promise.all(Object.entries(COUNTRIES).map(async ([type, country]): Promise<V.Collection> => {
        const response = await searchSeries({ "filter[subtype]": type, sort: "popularityRank" }, ctx, DAY);
        return {
          title: TYPES[type]!, subtitle: `From ${country}`, note: `${formatCompact(response.count)} series`,
          covers: unique<string>(response.data.filter(isAllowed(ctx)).filter((m) => m.ageRating !== "R18").slice(0, 7).map((m) => imageUrl(m.posterImage, "small"))), action: openType(type),
        };
      }));
      return { component: { type: "collections", layout: "tiles", items: tiles } };
    }
    case "genres":
      return { component: {
        type: "chips",
        groups: [{ chips: (await fetchCategories(ctx)).genres.map((g) => ({ text: g.title, count: g.count, action: openSearchIncluding("genres", g.id) })) }],
      } };
    case "categories":
      // The twelve largest genres, sorted by name.
      return { component: {
        type: "chips", layout: "row",
        items: [...(await fetchCategories(ctx)).genres].sort((a, b) => b.size - a.size).slice(0, 12).sort((a, b) => (a.title < b.title ? -1 : 1)).map((g) => ({ text: g.title, action: openSearchIncluding("genres", g.id) })),
      } };
    case "tags": {
      const groups = new Map<string, V.Chip[]>();
      for (const t of (await fetchCategories(ctx)).tags) groups.set(
        t.group!, [...(groups.get(t.group!) ?? []), { text: t.title, action: openSearchIncluding("tags", t.id) }],
      );
      return { component: { type: "chips", limit: 8, groups: [...groups].map(([title, chips]) => ({ title, chips })) } };
    }
    case "characters": {
      const response = await fetchCharacters(series, offset, ctx);
      return { component: { type: "people", layout: "grid", items: toPeople(response.data) }, cursor: nextCursor(response) };
    }
    case "reactions":
    case "allReactions": {
      const response = await fetchResources("/media-reactions", {
        ...REACTION_QUERY, "filter[mediaType]": "Manga", sort: "-createdAt", include: "user,manga.categories", "fields[manga]": ITEM_QUERY["fields[manga]"], "fields[categories]": "title",
        "page[limit]": PAGE_SIZE, "page[offset]": offset,
      }, HOUR / 2, ctx);
      const reviews = response.data.filter((r) => r.reaction?.trim() && isAllowed(ctx)(r.manga)).map((r) => toReview(r, toSeriesItem(r.manga)));
      return {
        component: { type: "comments", layout: id === "reactions" ? "cards" : "reviews", items: reviews },
        cursor: id === "reactions" ? null : nextCursor(response),
      };
    }
    case "person": {
      const path = `/people/${encodeURIComponent(ref.params!.id!)}/staff`;
      const query = {
        include: "media.categories", "fields[mediaStaff]": "media", "fields[anime]": "slug", "fields[manga]": ITEM_QUERY["fields[manga]"],
        "fields[categories]": "title", "page[limit]": PAGE_SIZE,
      };
      const seriesById = new Map<string, Resource>();
      let [nextOffset, more] = [offset, true];
      // The feed contains anime too, so up to four pages are fetched until enough manga are found.
      for (let tries = 0; tries < 4 && more && seriesById.size < 10; tries++, nextOffset += PAGE_SIZE) {
        const response = await fetchResources(path, { ...query, "page[offset]": nextOffset }, DAY, ctx);
        for (const s of response.data) if (isAllowed(ctx)(s.media)) seriesById.set(s.media.id, s.media);
        more = response.hasMore;
      }
      return { component: { type: "series", layout: "grid", items: toItems([...seriesById.values()]) }, cursor: more ? String(nextOffset) : null };
    }
  }
  throw new Error(`Kitsu has no section called ${id}`);
}
