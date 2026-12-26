import type * as V from "../../sdk/vendetta";
import { name } from "../../shared/graphql";
import { unique } from "../../shared/text";
import { DAY, HOUR, isoDay } from "../../shared/time";
import { ALL_TYPES, type Arguments, ITEM, PERIODS, allowed, countries, media, remembered } from "./api";
import { REVIEW, ROLES, cover, item, nameOf, review, reviewText } from "./mapping";

const day = (daysAgo: number) => Number(isoDay(daysAgo).replaceAll("-", ""));

/** How the works of someone can be sorted. */
const WORKS: V.Choice[] = [
  { id: "POPULARITY_DESC", title: "Most popular" }, { id: "START_DATE_DESC", title: "Newest" }, { id: "START_DATE", title: "Oldest" }, { id: "SCORE_DESC", title: "Highest rated" },
];

/** Rankings with a page of their own. */
const RANKINGS: Record<string, { title: string; hasPeriods?: boolean; args: (days: string) => Arguments }> = {
  newcomers: { title: "Popular New Series", hasPeriods: true, args: (days) => ({ sort: name("POPULARITY_DESC"), startDate_greater: day(Number(days)) }) },
  trending: { title: "Trending", args: () => ({ sort: name("TRENDING_DESC") }) },
  popular: { title: "Most Popular", args: () => ({ sort: name("POPULARITY_DESC") }) },
  rated: { title: "Highest Rated", args: () => ({ sort: name("SCORE_DESC") }) },
  favourites: { title: "Most Loved", args: () => ({ sort: name("FAVOURITES_DESC") }) },
};

const rankingSection = (type: string): V.Section => {
  const { title, hasPeriods } = RANKINGS[type]!;
  return {
    id: type,
    title,
    selectors: hasPeriods ? [{ id: "days", options: PERIODS }] : undefined,
    seeAll: { type: "openPage", page: { id: "ranking", title, params: { type } } },
    placeholder: "rail",
  };
};

export function page(ref: V.PageRef): V.Page {
  switch (ref.id) {
    case "home":
      return {
        title: "AniList",
        sections: [
          { id: "history", title: "Reading History", component: { type: "series", library: "history" } },
          {
            id: "latest",
            title: "New on AniList",
            selectors: [{ id: "kind", options: [{ id: "added", title: "Added" }, { id: "completed", title: "Completed" }] }],
            placeholder: "rail",
          },
          ...Object.keys(RANKINGS).map(rankingSection),
          { id: "reviews", title: "Reader Reviews", seeAll: { type: "openPage", page: { id: "reviews", title: "Reader Reviews" } }, placeholder: { type: "comments", layout: "cards" } },
        ],
      };
    case "ranking":
      return {
        title: ref.title,
        sections: [{
          id: "ranking",
          selectors: [
            ...(RANKINGS[ref.params?.type ?? ""]?.hasPeriods ? [{ id: "days", options: PERIODS }] : []),
            { id: "type", style: "menu", options: ALL_TYPES },
          ],
          placeholder: "grid",
        }],
      };
    case "reviews":
      return { title: ref.title, sections: [{ id: "allReviews", placeholder: { type: "comments", layout: "reviews" } }] };
    case "person":
      return { title: ref.title, sections: [{ id: "person", selectors: [{ id: "sort", style: "menu", options: WORKS }], placeholder: "grid" }], follow: "person" };
    case "character":
      return { title: ref.title, sections: [{ id: "character", placeholder: { type: "text", layout: "intro" } }, { id: "appearances", title: "Appears In", placeholder: "grid" }] };
  }
  throw new Error(`AniList has no page called ${ref.id}`);
}

const rail = (args: Arguments, ctx: V.Context) => `Page(perPage:20){${media(args, ctx)}{${ITEM}}}`;
const added = (ctx: V.Context) => `Page(perPage:40){${media({ sort: name("ID_DESC") }, ctx)}{${ITEM}}}`;
// Without a few chapters, this would mostly be one-shots.
const completed = { sort: name("END_DATE_DESC"), status: name("FINISHED"), chapters_greater: 9 };
const reviewPage = `pageInfo{hasNextPage} reviews(mediaType:MANGA,sort:ID_DESC){${REVIEW} media{${ITEM}}}`;

/** Everything the home page starts with, as one request instead of eight. */
const home = (ctx: V.Context) =>
  remembered(
    `{added:${added(ctx)} completed:${rail(completed, ctx)} ${Object.entries(RANKINGS).map(([id, r]) => `${id}:${rail(r.args(PERIODS[0]!.id), ctx)}`).join(" ")} reviews:Page(perPage:15){${reviewPage}}}`,
    {}, HOUR / 2, ctx,
  );

const reviewList = (data: any, layout: "cards" | "reviews", page: number, ctx: V.Context): V.SectionContent => ({
  component: { type: "comments", layout, items: data.reviews.filter((r: any) => allowed(ctx)(r.media)).map((r: any) => review(r, item(r.media))) },
  cursor: data.pageInfo.hasNextPage ? String(page + 1) : null,
});

const CHARACTER = "query($id:Int){Character(id:$id){name{full native alternative} image{large} description siteUrl}}";

/** Someone who writes and draws can be there twice, once for each. */
function works(found: any, role: (edge: any) => string | undefined, page: number, ctx: V.Context): V.SectionContent {
  const known = new Map<number, { media: any; roles: string[] }>();
  for (const edge of found.edges.filter((e: any) => allowed(ctx)(e.node))) {
    const roles = known.get(edge.node.id)?.roles ?? [];
    known.set(edge.node.id, { media: edge.node, roles: unique([...roles, ...[role(edge)].filter((r) => r !== undefined)]) });
  }
  return {
    component: { type: "series", layout: "grid", items: [...known.values()].map(({ media, roles }) => item(media, roles.length ? { subtitle: roles.join(", ") } : {})) },
    cursor: found.pageInfo.hasNextPage ? String(page + 1) : null,
  };
}

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const covers = (list: any[], ranked = false): V.SectionContent => ({
    component: { type: "series", items: list.filter(allowed(ctx)).slice(0, 20).map((m) => item(m)), ranked },
  });
  switch (id) {
    case "latest":
      if (selected.kind === "completed") return covers((await home(ctx)).completed.media);
      // New entries often have no cover yet.
      return covers((await home(ctx)).added.media.filter(cover));
    case "newcomers":
    case "trending":
    case "popular":
    case "rated":
    case "favourites": {
      const days = selected.days ?? PERIODS[0]!.id;
      if (days === PERIODS[0]!.id) return covers((await home(ctx))[id].media, true);
      return covers((await remembered(`{${rail(RANKINGS[id]!.args(days), ctx)}}`, {}, HOUR, ctx)).Page.media, true);
    }
    case "reviews":
      return { ...reviewList((await home(ctx)).reviews, "cards", 1, ctx), cursor: null };
    case "allReviews":
      return reviewList((await remembered(`query($page:Int){Page(page:$page,perPage:20){${reviewPage}}}`, { page }, HOUR / 2, ctx)).Page, "reviews", page, ctx);
    case "ranking": {
      const ranking = RANKINGS[ref.params?.type ?? ""];
      if (!ranking) break;
      const args = { ...ranking.args(selected.days ?? PERIODS[0]!.id), countryOfOrigin_in: countries([selected.type ?? ""]) };
      const found = (await remembered(`query($page:Int){Page(page:$page,perPage:30){pageInfo{hasNextPage} ${media(args, ctx)}{${ITEM}}}}`, { page }, HOUR, ctx)).Page;
      return { component: { type: "series", layout: "grid", items: found.media.map((m: any) => item(m)) }, cursor: found.pageInfo.hasNextPage ? String(page + 1) : null };
    }
    case "person": {
      const sort = WORKS.find((w) => w.id === selected.sort)?.id ?? WORKS[0]!.id;
      const query = `query($id:Int,$page:Int){Staff(id:$id){staffMedia(type:MANGA,sort:${sort},page:$page,perPage:25){pageInfo{hasNextPage} edges{staffRole node{${ITEM}}}}}}`;
      const found = (await remembered(query, { id: Number(ref.params!.id), page }, DAY, ctx)).Staff.staffMedia;
      return works(found, (e) => e.staffRole, page, ctx);
    }
    case "character": {
      const c = (await remembered(CHARACTER, { id: Number(ref.params!.id) }, DAY, ctx)).Character;
      const names = unique<string>([c.name.native, ...(c.name.alternative ?? [])].map((n) => n?.trim()).filter((n) => n && n !== c.name.full));
      const image = c.image?.large;
      return { component: {
        type: "text", layout: "intro", title: nameOf(c), text: reviewText(c.description ?? "") || undefined, image: /\/default\.\w+$/.test(image ?? "") ? undefined : image ?? undefined,
        note: names.join(" · ") || undefined, buttons: [{ title: "Open on AniList", icon: "globe", action: { type: "openUrl", url: c.siteUrl } }],
      } };
    }
    case "appearances": {
      const query = `query($id:Int,$page:Int){Character(id:$id){media(type:MANGA,sort:POPULARITY_DESC,page:$page,perPage:25){pageInfo{hasNextPage} edges{characterRole node{${ITEM}}}}}}`;
      return works((await remembered(query, { id: Number(ref.params!.id), page }, DAY, ctx)).Character.media, (e) => ROLES[e.characterRole], page, ctx);
    }
  }
  throw new Error(`AniList has no section called ${id}`);
}
