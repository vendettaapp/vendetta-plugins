import type * as V from "../../sdk/vendetta";
import { include, search } from "../../shared/filters";
import { compact } from "../../shared/numbers";
import { unique } from "../../shared/text";
import { DAY, HOUR, thisYear } from "../../shared/time";
import { ALL_TYPES, type Answer, COUNTRIES, DEMOGRAPHICS, ITEM, type Item, PAGE, type Query, TYPES, allowed, find, get, ofType, trending, typeChips } from "./api";
import { REACTION, cast, castOf, image, item, reaction } from "./mapping";
import { categoryList, slug } from "./search";

const yearChoices = (): V.Choice[] => [0, 1, 2].map((ago) => String(thisYear() - ago)).map((id) => ({ id, title: id }));

/** Rankings with a page of their own. */
const RANKINGS: Record<string, { title: string; subtitle: string; icon: V.Icon; hasYears?: boolean; query?: (year: string) => Query }> = {
  trending: { title: "Trending This Week", subtitle: "What readers are adding now", icon: "flame" },
  publishing: { title: "Top Publishing", subtitle: "The most read that still go on", icon: "book", query: () => ({ "filter[status]": "current", sort: "popularityRank" }) },
  rated: { title: "Highest Rated", subtitle: "By the scores of readers", icon: "star", query: () => ({ sort: "ratingRank" }) },
  popular: { title: "Most Popular", subtitle: "In the most libraries", icon: "crown", query: () => ({ sort: "popularityRank" }) },
  newcomers: { title: "Popular New Series", subtitle: "By the year they started", icon: "sparkles", hasYears: true, query: (y) => ({ "filter[year]": `${y}..${y}`, sort: "popularityRank" }) },
  favourites: { title: "Most Loved", subtitle: "On the most profiles as a favourite", icon: "heart", query: () => ({ sort: "-favoritesCount" }) },
  gems: { title: "Hidden Gems", subtitle: "Loved by the few who know them", icon: "seal", query: () => ({ "filter[userCount]": "20..500", "filter[averageRating]": "78..", sort: "-averageRating" }) },
  finished: { title: "Completed Favourites", subtitle: "Ready to read to the end", icon: "check", query: () => ({ "filter[status]": "finished", "filter[chapterCount]": "10..", sort: "popularityRank" }) },
};
const rankingPage = (type: string, of?: string): V.Action =>
  ({ type: "openPage", page: { id: "ranking", title: RANKINGS[type]!.title, params: { type, ...(of ? { of } : {}) } } });
const typePage = (type: string): V.Action => ({ type: "openPage", page: { id: "type", title: TYPES[type], params: { type } } });
const rankingSection = (type: string, extra: Partial<V.Section> = {}): V.Section => {
  const { title, hasYears } = RANKINGS[type]!;
  return { id: type, title, selectors: hasYears ? [{ id: "year", options: yearChoices() }] : undefined, seeAll: rankingPage(type), placeholder: "rail", ...extra };
};
const everything = (extra: Partial<V.Section>): V.Section => ({ id: "all", title: "All Series", placeholder: "grid", endless: true, ...extra });

export function page(ref: V.PageRef): V.Page {
  switch (ref.id) {
    case "home":
      return {
        title: "Kitsu",
        sections: [
          { id: "history", title: "Reading History", component: { type: "series", library: "history" } },
          rankingSection("trending"),
          rankingSection("publishing"),
          { id: "categories", title: "Categories", seeAll: { type: "openPage", page: { id: "categories", title: "Categories" } }, placeholder: { type: "chips", layout: "row" } },
          rankingSection("rated"),
          rankingSection("popular"),
          rankingSection("newcomers", { optional: true }),
          { id: "reactions", title: "Recent Reactions", seeAll: { type: "openPage", page: { id: "reactions", title: "Recent Reactions" } }, placeholder: { type: "comments", layout: "cards" }, optional: true },
          rankingSection("favourites", { optional: true }),
          rankingSection("gems", { optional: true }),
          { id: "types", title: "Explore by Type", placeholder: { type: "collections", layout: "tiles" }, optional: true },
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
          { id: "readers", title: "Made For", component: { type: "chips", groups: [{ chips: DEMOGRAPHICS.map((d) => ({ text: d, action: search({ demographic: { type: "select", value: slug(d) } }) })) }] } },
        ],
      };
    case "categories":
      return { title: ref.title, sections: [{ id: "genres", title: "Genres", placeholder: { type: "chips" } }, { id: "tags", placeholder: { type: "chips" } }] };
    case "type": {
      const type = ref.params!.type!;
      const ranked = (id: string) => rankingSection(id, { seeAll: rankingPage(id, type) });
      return { title: TYPES[type], sections: [...["trending", "popular", "newcomers", "rated"].map(ranked), everything({})] };
    }
    case "ranking":
      return {
        title: ref.title,
        sections: [{
          id: "ranking",
          selectors: [
            ...(RANKINGS[ref.params?.type ?? ""]?.hasYears ? [{ id: "year", options: yearChoices() }] : []),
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

const byType = (type?: string) => (m: Item) => !type || type === "all" || m.subtype === type;

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const offset = Number(cursor ?? 0);
  const next = (found: Answer) => (found.more ? String(offset + PAGE) : null);
  const type = ref.id === "type" ? ref.params!.type : selected.type;
  const items = (list: Item[]) => list.filter(allowed(ctx)).map((m) => item(m));
  const rail = (list: Item[], ranked = false, size?: "large"): V.SectionContent => ({ component: { type: "series", items: items(list).slice(0, PAGE), ranked, size } });
  const [name, series = ""] = id.split(":");
  const grid = (found: Answer): V.SectionContent => ({ component: { type: "series", layout: "grid", items: items(found.data) }, cursor: next(found) });
  switch (name) {
    case "trending":
      return rail((await trending(ctx)).filter(byType(type)), false, "large");
    case "newcomers":
    case "publishing":
    case "popular":
    case "rated":
    case "favourites":
    case "gems":
    case "finished": {
      const { data } = await find({ ...RANKINGS[name]!.query!(selected.year ?? String(thisYear())), "filter[subtype]": ofType(type) }, ctx);
      return rail(data, name !== "newcomers" && name !== "gems");
    }
    case "all":
      return grid(await find({ sort: "popularityRank", "filter[subtype]": ofType(type), "page[offset]": offset }, ctx));
    case "ranking": {
      const ranking = RANKINGS[ref.params?.type ?? ""];
      if (!ranking) break;
      if (!ranking.query) return { component: { type: "series", layout: "grid", items: items((await trending(ctx)).filter(byType(type))) } };
      return grid(await find({ ...ranking.query(selected.year ?? String(thisYear())), "filter[subtype]": ofType(type), "page[offset]": offset }, ctx));
    }
    case "types": {
      const tiles = await Promise.all(Object.entries(COUNTRIES).map(async ([type, country]): Promise<V.Collection> => {
        const found = await find({ "filter[subtype]": type, sort: "popularityRank" }, ctx, DAY);
        return {
          title: TYPES[type]!, subtitle: `From ${country}`, note: `${compact(found.count)} series`,
          covers: unique<string>(found.data.filter(allowed(ctx)).filter((m) => m.ageRating !== "R18").slice(0, 7).map((m) => image(m.posterImage, "small"))), action: typePage(type),
        };
      }));
      return { component: { type: "collections", layout: "tiles", items: tiles } };
    }
    case "genres":
      return { component: { type: "chips", groups: [{ chips: (await categoryList(ctx)).genres.map((g) => ({ text: g.title, count: g.count, action: include("genres", g.id) })) }] } };
    case "categories":
      // The largest few, in the order of the alphabet.
      return { component: { type: "chips", layout: "row", items: [...(await categoryList(ctx)).genres].sort((a, b) => b.size - a.size).slice(0, 12).sort((a, b) => (a.title < b.title ? -1 : 1)).map((g) => ({ text: g.title, action: include("genres", g.id) })) } };
    case "tags": {
      const groups = new Map<string, V.Chip[]>();
      for (const t of (await categoryList(ctx)).tags) groups.set(t.group!, [...(groups.get(t.group!) ?? []), { text: t.title, action: include("tags", t.id) }]);
      return { component: { type: "chips", limit: 8, groups: [...groups].map(([title, chips]) => ({ title, chips })) } };
    }
    case "characters": {
      const found = await castOf(series, offset, ctx);
      return { component: { type: "people", layout: "grid", items: cast(found.data) }, cursor: next(found) };
    }
    case "reactions":
    case "allReactions": {
      const found = await get("/media-reactions", {
        ...REACTION, "filter[mediaType]": "Manga", sort: "-createdAt", include: "user,manga.categories", "fields[manga]": ITEM["fields[manga]"], "fields[categories]": "title",
        "page[limit]": PAGE, "page[offset]": offset,
      }, HOUR / 2, ctx);
      const reviews = found.data.filter((r) => r.reaction?.trim() && allowed(ctx)(r.manga)).map((r) => reaction(r, item(r.manga)));
      return { component: { type: "comments", layout: id === "reactions" ? "cards" : "reviews", items: reviews }, cursor: id === "reactions" ? null : next(found) };
    }
    case "person": {
      const path = `/people/${encodeURIComponent(ref.params!.id!)}/staff`;
      const query = { include: "media.categories", "fields[mediaStaff]": "media", "fields[anime]": "slug", "fields[manga]": ITEM["fields[manga]"], "fields[categories]": "title", "page[limit]": PAGE };
      const known = new Map<string, Item>();
      let [start, more] = [offset, true];
      // Anime are among them, so look a few pages ahead until there is something to show.
      for (let tries = 0; tries < 4 && more && known.size < 10; tries++, start += PAGE) {
        const found = await get(path, { ...query, "page[offset]": start }, DAY, ctx);
        for (const s of found.data) if (allowed(ctx)(s.media)) known.set(s.media.id, s.media);
        more = found.more;
      }
      return { component: { type: "series", layout: "grid", items: items([...known.values()]) }, cursor: more ? String(start) : null };
    }
  }
  throw new Error(`Kitsu has no section called ${id}`);
}
