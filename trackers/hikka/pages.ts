import type * as V from "../../sdk/vendetta";
import { optional } from "../../shared/missing";
import { unique } from "../../shared/text";
import { DAY, HOUR, thisYear } from "../../shared/time";
import { MATURE, TYPES, allowed, find, get, info, mature, next, remembered } from "./api";
import { article, byReaders, collection, genreChip, item, nameOf, numbers, open, review, text, when } from "./mapping";
import { type Text, t } from "./texts";

/** Lists with a page of their own. */
const LISTS: Record<string, { title: Text; optional?: boolean; isRanked?: boolean; body: () => Record<string, unknown> }> = {
  popular: { title: "popular", isRanked: true, body: () => ({ sort: ["scored_by:desc"] }) },
  ukrainian: { title: "ukrainian", body: () => ({ only_translated: true, sort: ["start_date:desc"] }) },
  rated: { title: "rated", isRanked: true, body: () => ({ sort: ["score:desc", "scored_by:desc"] }) },
  newcomers: { title: "newcomers", isRanked: true, optional: true, body: () => ({ years: [thisYear() - 1, thisYear()], sort: ["scored_by:desc"] }) },
  readers: { title: "readers", isRanked: true, optional: true, body: () => ({ sort: ["native_scored_by:desc", "scored_by:desc"] }) },
  favourites: { title: "favourites", isRanked: true, optional: true, body: () => ({ sort: ["favourited_by:desc", "scored_by:desc"] }) },
  manga: { title: "popularManga", optional: true, body: () => ({ media_type: ["manga"], sort: ["scored_by:desc"] }) },
  manhwa: { title: "popularManhwa", optional: true, body: () => ({ media_type: ["manhwa"], sort: ["scored_by:desc"] }) },
  manhua: { title: "popularManhua", optional: true, body: () => ({ media_type: ["manhua"], sort: ["scored_by:desc"] }) },
  oneshots: { title: "oneshots", optional: true, body: () => ({ media_type: ["one_shot"], sort: ["scored_by:desc"] }) },
  added: { title: "added", optional: true, body: () => ({ sort: ["created:desc"] }) },
};
const openList = (type: string, ctx: V.Context): V.Action => open("list", t(LISTS[type]!.title, ctx), { type });
/** The ways into the catalogue, at the top of home. */
const DOORS: Text[] = ["manga", "manhwa", "manhua"];
const listSection = (type: string, ctx: V.Context): V.Section => {
  const title = t(LISTS[type]!.title, ctx);
  return { id: type, title, optional: LISTS[type]!.optional, seeAll: openList(type, ctx), placeholder: "rail" };
};
export const allTypes = (ctx: V.Context): V.Choice[] => TYPES.map((id) => ({ id, title: t(id, ctx) }));

export async function page(ref: V.PageRef, ctx: V.Context): Promise<V.Page> {
  switch (ref.id) {
    case "home":
      return {
        title: "Hikka",
        sections: [
          { id: "history", title: t("history", ctx), component: { type: "series", library: "history" } },
          { id: "types", component: { type: "chips", layout: "row", items: DOORS.map((type) => ({ text: t(type, ctx), action: openList(type, ctx) })) } },
          ...Object.keys(LISTS).filter((type) => !LISTS[type]!.optional).map((type) => listSection(type, ctx)),
          { id: "reviews", title: t("reviews", ctx), seeAll: open("reviews", t("reviews", ctx)), placeholder: { type: "comments", layout: "cards" } },
          { id: "collections", title: t("collections", ctx), seeAll: open("collections", t("collections", ctx)), placeholder: { type: "collections", layout: "list" } },
          { id: "articles", title: t("articles", ctx), optional: true, seeAll: open("articles", t("articles", ctx)), placeholder: { type: "links", layout: "articles" } },
          ...Object.keys(LISTS).filter((type) => LISTS[type]!.optional).map((type) => listSection(type, ctx)),
          { id: "genres", title: t("genres", ctx), optional: true, placeholder: { type: "chips" } },
        ],
      };
    case "list": {
      const hasTypes = !LISTS[ref.params?.type ?? ""]?.body().media_type;
      return { title: ref.title, sections: [{ id: "list", selectors: hasTypes ? [{ id: "type", style: "menu", options: [{ id: "all", title: t("allTypes", ctx) }, ...allTypes(ctx)] }] : undefined, placeholder: "grid", endless: true }] };
    }
    case "collections":
      return {
        title: ref.title,
        sections: [{ id: "allCollections", selectors: [{ id: "sort", style: "menu", options: [{ id: "system_ranking:desc", title: t("byPopularity", ctx) }, { id: "created:desc", title: t("byDate", ctx) }] }], placeholder: { type: "collections", layout: "list" }, endless: true }],
      };
    case "collection": {
      const c = await get(`/collections/${encodeURIComponent(ref.params!.id!)}`, HOUR, ctx);
      const labels: string[] = c.labels_order ?? [];
      return {
        title: c.title,
        sections: [
          ...(c.description ? [{ id: "about", component: { type: "text" as const, text: text(c.description) } }] : []),
          { id: "collection", selectors: labels.length > 1 ? [{ id: "label", style: "chips", options: [{ id: "", title: t("all", ctx) }, ...labels.map((l) => ({ id: l, title: l }))] }] : undefined, placeholder: "grid", endless: true },
        ],
      };
    }
    case "articles":
      return {
        title: ref.title,
        sections: [{ id: "allArticles", selectors: [{ id: "category", style: "chips", options: [{ id: "", title: t("all", ctx) }, { id: "news", title: t("news", ctx) }, { id: "reviews", title: t("articleReviews", ctx) }, { id: "original", title: t("original", ctx) }] }], placeholder: { type: "links", layout: "articles" }, endless: true }],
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

/** Articles and reviews only bring the name and picture of a series. The rest says whether it can be shown. */
async function known(list: any[], slug: (entry: any) => string | undefined, ctx: V.Context): Promise<Map<any, any>> {
  const found = await Promise.all(list.map((e) => (slug(e) ? optional(info(slug(e)!, ctx), null) : null)));
  return new Map(list.map((e, i): [any, any] => [e, found[i]]).filter(([, m]) => allowed(ctx)(m)));
}

const HOME_REVIEWS = 10;

async function reviews(layout: "cards" | "reviews", before: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const feed: any[] = await remembered("/feed", { feed_content_types: ["review"], review_content_types: ["manga"], before: before ? Number(before) : undefined }, HOUR / 2, ctx);
  const shown = feed.slice(0, HOME_REVIEWS);
  const series = await known(shown, (r) => r.preview?.slug, ctx);
  return {
    component: { type: "comments", layout, items: shown.filter((r) => r.text && !r.hidden && series.has(r)).map((r) => review(r, ctx, item(series.get(r), ctx))) },
    cursor: feed.length > shown.length || feed.length === 20 ? String(shown.at(-1).created) : null,
  };
}

async function articles(category: string | undefined, page: number, ctx: V.Context): Promise<V.SectionContent> {
  const found = await remembered(`/articles?page=${page}&size=10`, { content_type: "manga", categories: category ? [category] : [] }, HOUR / 2, ctx);
  const series = await known(found.list, (a) => a.content?.slug, ctx);
  return { component: { type: "links", layout: "articles", items: found.list.filter((a: any) => series.has(a)).map((a: any) => article(a, ctx)) }, cursor: next(found) };
}

const HOME_COLLECTIONS = 3;

async function collections(sort: string, page: number, ctx: V.Context): Promise<V.SectionContent> {
  const found = await remembered(`/collections?page=${page}&size=15`, { content_type: "manga", only_public: true, sort: unique([sort, "created:desc"]) }, HOUR, ctx);
  const items = found.list.filter((c: any) => mature(ctx) || !c.nsfw).map((c: any) => collection(c, ctx));
  return { component: { type: "collections", layout: "list", items }, cursor: next(found) };
}

/** The app's engine sorts by letters' codes, which puts є, і, ї and ґ last. */
const ALPHABET = "абвгґдеєжзиіїйклмнопрстуфхцчшщьюя";
export function alphabetical(a: string, b: string): number {
  const key = (word: string) => [...word.toLowerCase()].map((l) => (ALPHABET.includes(l) ? String.fromCharCode(0x430 + ALPHABET.indexOf(l)) : l)).join("");
  return key(a) < key(b) ? -1 : 1;
}

export const genreList = async (ctx: V.Context): Promise<any[]> =>
  (await get("/genres", DAY, ctx)).list
    .filter((g: any) => mature(ctx) || !MATURE.includes(g.slug))
    .sort((a: any, b: any) => alphabetical(nameOf(a, ctx), nameOf(b, ctx)));
export const GROUPS: Text[] = ["genre", "theme", "demographic", "explicit"];

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const [name, about = ""] = id.split(":");
  const grid = (found: any): V.SectionContent => ({ component: { type: "series", layout: "grid", items: found.list.filter(allowed(ctx)).map((m: any) => item(m, ctx)) }, cursor: next(found) });
  if (LISTS[id]) {
    const { list } = await find(LISTS[id]!.body(), 1, 20, ctx);
    return { component: { type: "series", items: list.filter(allowed(ctx)).map((m: any) => item(m, ctx, { subtitle: when(m, ctx) })), ranked: LISTS[id]!.isRanked } };
  }
  switch (name) {
    // Parts of a series page that people choose something in
    case "description": {
      const m = await info(about, ctx);
      return { component: { type: "text", text: text((selected.language === "en" ? m.synopsis_en : m.synopsis_ua) ?? "") } };
    }
    case "numbers":
      return { component: numbers(await info(about, ctx), selected.about === "scores" ? "scores" : "lists", ctx) };
    case "list": {
      const list = LISTS[ref.params?.type ?? ""];
      if (!list) break;
      const type = TYPES.includes(selected.type as Text) ? { media_type: [selected.type] } : {};
      return grid(await find({ ...list.body(), ...type }, page, 30, ctx));
    }
    case "magazine":
      return grid(await find({ magazines: [ref.params!.id!], sort: ["scored_by:desc"] }, page, 30, ctx));
    case "collections": {
      const { component } = await collections("system_ranking:desc", 1, ctx);
      return { component: component.type === "collections" ? { ...component, items: component.items.slice(0, HOME_COLLECTIONS) } : component };
    }
    case "allCollections":
      return collections(selected.sort ?? "system_ranking:desc", page, ctx);
    case "collection": {
      const c = await get(`/collections/${encodeURIComponent(ref.params!.id!)}`, HOUR, ctx);
      const all = c.collection.filter((e: any) => allowed(ctx)(e.content) && (!selected.label || e.label === selected.label));
      const shown = all.slice((page - 1) * 60, page * 60);
      return { component: { type: "series", layout: "grid", items: shown.map((e: any) => item(e.content, ctx)) }, cursor: all.length > page * 60 ? String(page + 1) : null };
    }
    case "articles":
      return { ...(await articles(undefined, 1, ctx)), cursor: null };
    case "allArticles":
      return articles(selected.category, page, ctx);
    case "reviews":
      return { ...(await reviews("cards", null, ctx)), cursor: null };
    case "allReviews":
      return reviews("reviews", cursor, ctx);
    case "genres": {
      const all = await genreList(ctx);
      const groups = GROUPS.map((type) => ({ title: t(type, ctx), chips: all.filter((g) => g.type === type).map((g) => genreChip(g, ctx)) }));
      return { component: { type: "chips", groups: groups.filter((g) => g.chips.length), limit: 12 } };
    }
    case "person": {
      const found = await get(`/people/${encodeURIComponent(ref.params!.id!)}/manga?page=${page}&size=100`, DAY, ctx);
      return { component: { type: "series", layout: "grid", items: byReaders(found, ctx).map((m) => item(m, ctx)) }, cursor: next(found) };
    }
  }
  throw new Error(`Hikka has no section called ${id}`);
}
