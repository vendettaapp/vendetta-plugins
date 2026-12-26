import type * as V from "../../sdk/vendetta";
import { withFallback } from "../../shared/errors";
import { unique } from "../../shared/text";
import { DAY, HOUR, currentYear } from "../../shared/time";
import { MATURE_GENRES, TYPES, isAllowed, searchSeries, fetchJson, fetchSeries, allowsMature, nextPage, postCached } from "./api";
import { toArticleLink, sortByReaders, toCollection, toGenreChip, toSeriesItem, displayName, toNumbers, openPage, toReview, toMarkdown, yearAndType } from "./mapping";
import { type TextKey, translate } from "./texts";

/** Lists that have their own page. */
const LISTS: Record<string, { title: TextKey; optional?: boolean; isRanked?: boolean; body: () => Record<string, unknown> }> = {
  popular: { title: "popular", isRanked: true, body: () => ({ sort: ["scored_by:desc"] }) },
  ukrainian: { title: "ukrainian", body: () => ({ only_translated: true, sort: ["start_date:desc"] }) },
  rated: { title: "rated", isRanked: true, body: () => ({ sort: ["score:desc", "scored_by:desc"] }) },
  newcomers: { title: "newcomers", isRanked: true, optional: true, body: () => ({ years: [currentYear() - 1, currentYear()], sort: ["scored_by:desc"] }) },
  readers: { title: "readers", isRanked: true, optional: true, body: () => ({ sort: ["native_scored_by:desc", "scored_by:desc"] }) },
  favourites: { title: "favourites", isRanked: true, optional: true, body: () => ({ sort: ["favourited_by:desc", "scored_by:desc"] }) },
  manga: { title: "popularManga", optional: true, body: () => ({ media_type: ["manga"], sort: ["scored_by:desc"] }) },
  manhwa: { title: "popularManhwa", optional: true, body: () => ({ media_type: ["manhwa"], sort: ["scored_by:desc"] }) },
  manhua: { title: "popularManhua", optional: true, body: () => ({ media_type: ["manhua"], sort: ["scored_by:desc"] }) },
  oneshots: { title: "oneshots", optional: true, body: () => ({ media_type: ["one_shot"], sort: ["scored_by:desc"] }) },
  added: { title: "added", optional: true, body: () => ({ sort: ["created:desc"] }) },
};
const openList = (type: string, ctx: V.Context): V.Action => openPage("list", translate(LISTS[type]!.title, ctx), { type });
/** The links at the top of the home page. */
const TYPE_LINKS: TextKey[] = ["manga", "manhwa", "manhua"];
const listSection = (type: string, ctx: V.Context): V.Section => {
  const title = translate(LISTS[type]!.title, ctx);
  return { id: type, title, optional: LISTS[type]!.optional, seeAll: openList(type, ctx), placeholder: "rail" };
};
export const allTypes = (ctx: V.Context): V.Choice[] => TYPES.map((id) => ({ id, title: translate(id, ctx) }));

export async function page(ref: V.PageRef, ctx: V.Context): Promise<V.Page> {
  switch (ref.id) {
    case "home":
      return {
        title: "Hikka",
        sections: [
          { id: "history", title: translate("history", ctx), component: { type: "series", library: "history" } },
          {
            id: "types",
            component: { type: "chips", layout: "row", items: TYPE_LINKS.map((type) => ({ text: translate(type, ctx), action: openList(type, ctx) })) },
          },
          ...Object.keys(LISTS).filter((type) => !LISTS[type]!.optional).map((type) => listSection(type, ctx)),
          {
            id: "reviews", title: translate("reviews", ctx), seeAll: openPage("reviews", translate("reviews", ctx)),
            placeholder: { type: "comments", layout: "cards" },
          },
          {
            id: "collections", title: translate("collections", ctx), seeAll: openPage("collections", translate("collections", ctx)),
            placeholder: { type: "collections", layout: "list" },
          },
          {
            id: "articles", title: translate("articles", ctx), optional: true, seeAll: openPage("articles", translate("articles", ctx)),
            placeholder: { type: "links", layout: "articles" },
          },
          ...Object.keys(LISTS).filter((type) => LISTS[type]!.optional).map((type) => listSection(type, ctx)),
          { id: "genres", title: translate("genres", ctx), optional: true, placeholder: { type: "chips" } },
        ],
      };
    case "list": {
      const hasTypes = !LISTS[ref.params?.type ?? ""]?.body().media_type;
      return {
        title: ref.title,
        sections: [{
          id: "list",
          selectors: hasTypes ? [{ id: "type", style: "menu", options: [{ id: "all", title: translate("allTypes", ctx) }, ...allTypes(ctx)] }] : undefined,
          placeholder: "grid", endless: true,
        }],
      };
    }
    case "collections":
      return {
        title: ref.title,
        sections: [{
          id: "allCollections",
          selectors: [{
            id: "sort", style: "menu",
            options: [{ id: "system_ranking:desc", title: translate("byPopularity", ctx) }, { id: "created:desc", title: translate("byDate", ctx) }],
          }],
          placeholder: { type: "collections", layout: "list" }, endless: true,
        }],
      };
    case "collection": {
      const collection = await fetchJson(`/collections/${encodeURIComponent(ref.params!.id!)}`, HOUR, ctx);
      const labels: string[] = collection.labels_order ?? [];
      return {
        title: collection.title,
        sections: [
          ...(collection.description ? [{ id: "about", component: { type: "text" as const, text: toMarkdown(collection.description) } }] : []),
          {
            id: "collection",
            selectors: labels.length > 1
              ? [{ id: "label", style: "chips", options: [{ id: "", title: translate("all", ctx) }, ...labels.map((l) => ({ id: l, title: l }))] }]
              : undefined,
            placeholder: "grid", endless: true,
          },
        ],
      };
    }
    case "articles":
      return {
        title: ref.title,
        sections: [{
          id: "allArticles",
          selectors: [{
            id: "category", style: "chips",
            options: [
              { id: "", title: translate("all", ctx) }, { id: "news", title: translate("news", ctx) },
              { id: "reviews", title: translate("articleReviews", ctx) }, { id: "original", title: translate("original", ctx) },
            ],
          }],
          placeholder: { type: "links", layout: "articles" }, endless: true,
        }],
      };
    case "reviews":
      return { title: ref.title, sections: [{ id: "allReviews", placeholder: { type: "comments", layout: "reviews" }, endless: true }] };
    case "person":
      return { title: ref.title, sections: [{ id: "person", placeholder: "grid", endless: true }], follow: "person" };
    case "magazine":
      return { title: ref.title, sections: [{ id: "magazine", placeholder: "grid", endless: true }] };
  }
  throw new Error(`Hikka has no page called ${ref.id}`);
}

/** Fetches the series of articles and reviews, because only the full series says whether it can be shown. */
async function fetchShownSeries(entries: any[], getSlug: (entry: any) => string | undefined, ctx: V.Context): Promise<Map<any, any>> {
  const series = await Promise.all(entries.map((e) => (getSlug(e) ? withFallback(fetchSeries(getSlug(e)!, ctx), null) : null)));
  return new Map(entries.map((e, i): [any, any] => [e, series[i]]).filter(([, m]) => isAllowed(ctx)(m)));
}

const HOME_REVIEWS = 10;

async function fetchReviews(layout: "cards" | "reviews", beforeTime: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const feed: any[] = await postCached(
    "/feed", { feed_content_types: ["review"], review_content_types: ["manga"], before: beforeTime ? Number(beforeTime) : undefined }, HOUR / 2, ctx,
  );
  const shown = feed.slice(0, HOME_REVIEWS);
  const series = await fetchShownSeries(shown, (r) => r.preview?.slug, ctx);
  return {
    component: {
      type: "comments", layout,
      items: shown.filter((r) => r.text && !r.hidden && series.has(r)).map((r) => toReview(r, ctx, toSeriesItem(series.get(r), ctx))),
    },
    cursor: feed.length > shown.length || feed.length === 20 ? String(shown.at(-1).created) : null,
  };
}

async function fetchArticles(category: string | undefined, page: number, ctx: V.Context): Promise<V.SectionContent> {
  const response = await postCached(`/articles?page=${page}&size=10`, { content_type: "manga", categories: category ? [category] : [] }, HOUR / 2, ctx);
  const series = await fetchShownSeries(response.list, (a) => a.content?.slug, ctx);
  return {
    component: { type: "links", layout: "articles", items: response.list.filter((a: any) => series.has(a)).map((a: any) => toArticleLink(a, ctx)) },
    cursor: nextPage(response),
  };
}

const HOME_COLLECTIONS = 3;

async function fetchCollections(sort: string, page: number, ctx: V.Context): Promise<V.SectionContent> {
  const response = await postCached(
    `/collections?page=${page}&size=15`, { content_type: "manga", only_public: true, sort: unique([sort, "created:desc"]) }, HOUR, ctx,
  );
  const items = response.list.filter((c: any) => allowsMature(ctx) || !c.nsfw).map((c: any) => toCollection(c, ctx));
  return { component: { type: "collections", layout: "list", items }, cursor: nextPage(response) };
}

/** The Ukrainian alphabet. The JavaScript engine sorts by code points, which would put є, і, ї and ґ last. */
const ALPHABET = "абвгґдеєжзиіїйклмнопрстуфхцчшщьюя";
export function compareUkrainian(a: string, b: string): number {
  const sortKey = (word: string) => [...word.toLowerCase()].map((l) => (ALPHABET.includes(l) ? String.fromCharCode(0x430 + ALPHABET.indexOf(l)) : l)).join("");
  return sortKey(a) < sortKey(b) ? -1 : 1;
}

export const fetchGenres = async (ctx: V.Context): Promise<any[]> =>
  (await fetchJson("/genres", DAY, ctx)).list
    .filter((g: any) => allowsMature(ctx) || !MATURE_GENRES.includes(g.slug))
    .sort((a: any, b: any) => compareUkrainian(displayName(a, ctx), displayName(b, ctx)));
export const GENRE_GROUPS: TextKey[] = ["genre", "theme", "demographic", "explicit"];

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const [name, argument = ""] = id.split(":");
  const grid = (response: any): V.SectionContent => ({
    component: { type: "series", layout: "grid", items: response.list.filter(isAllowed(ctx)).map((m: any) => toSeriesItem(m, ctx)) },
    cursor: nextPage(response),
  });
  if (LISTS[id]) {
    const { list } = await searchSeries(LISTS[id]!.body(), 1, 20, ctx);
    return { component: {
      type: "series", items: list.filter(isAllowed(ctx)).map((m: any) => toSeriesItem(m, ctx, { subtitle: yearAndType(m, ctx) })),
      ranked: LISTS[id]!.isRanked,
    } };
  }
  switch (name) {
    // Sections of the series page that have selectors
    case "description": {
      const m = await fetchSeries(argument, ctx);
      return { component: { type: "text", text: toMarkdown((selected.language === "en" ? m.synopsis_en : m.synopsis_ua) ?? "") } };
    }
    case "numbers":
      return { component: toNumbers(await fetchSeries(argument, ctx), selected.about === "scores" ? "scores" : "lists", ctx) };
    case "list": {
      const list = LISTS[ref.params?.type ?? ""];
      if (!list) break;
      const type = TYPES.includes(selected.type as TextKey) ? { media_type: [selected.type] } : {};
      return grid(await searchSeries({ ...list.body(), ...type }, page, 30, ctx));
    }
    case "magazine":
      return grid(await searchSeries({ magazines: [ref.params!.id!], sort: ["scored_by:desc"] }, page, 30, ctx));
    case "collections": {
      const { component } = await fetchCollections("system_ranking:desc", 1, ctx);
      return { component: component.type === "collections" ? { ...component, items: component.items.slice(0, HOME_COLLECTIONS) } : component };
    }
    case "allCollections":
      return fetchCollections(selected.sort ?? "system_ranking:desc", page, ctx);
    case "collection": {
      const collection = await fetchJson(`/collections/${encodeURIComponent(ref.params!.id!)}`, HOUR, ctx);
      const entries = collection.collection.filter((e: any) => isAllowed(ctx)(e.content) && (!selected.label || e.label === selected.label));
      const shown = entries.slice((page - 1) * 60, page * 60);
      return {
        component: { type: "series", layout: "grid", items: shown.map((e: any) => toSeriesItem(e.content, ctx)) },
        cursor: entries.length > page * 60 ? String(page + 1) : null,
      };
    }
    case "articles":
      return { ...(await fetchArticles(undefined, 1, ctx)), cursor: null };
    case "allArticles":
      return fetchArticles(selected.category, page, ctx);
    case "reviews":
      return { ...(await fetchReviews("cards", null, ctx)), cursor: null };
    case "allReviews":
      return fetchReviews("reviews", cursor, ctx);
    case "genres": {
      const genres = await fetchGenres(ctx);
      const groups = GENRE_GROUPS.map((type) => ({
        title: translate(type, ctx), chips: genres.filter((g) => g.type === type).map((g) => toGenreChip(g, ctx)),
      }));
      return { component: { type: "chips", groups: groups.filter((g) => g.chips.length), limit: 12 } };
    }
    case "person": {
      const response = await fetchJson(`/people/${encodeURIComponent(ref.params!.id!)}/manga?page=${page}&size=100`, DAY, ctx);
      return {
        component: { type: "series", layout: "grid", items: sortByReaders(response, ctx).map((m) => toSeriesItem(m, ctx)) },
        cursor: nextPage(response),
      };
    }
  }
  throw new Error(`Hikka has no section called ${id}`);
}
