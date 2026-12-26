import type * as V from "../../sdk/vendetta";
import { enumValue } from "../../shared/graphql";
import { unique } from "../../shared/text";
import { DAY, HOUR, isoDate } from "../../shared/time";
import { ALL_TYPES, type Arguments, ITEM_FIELDS, PERIODS, isAllowed, countriesOfTypes, mediaQuery, runCachedQuery } from "./api";
import { REVIEW_FIELDS, ROLES, coverUrl, toSeriesItem, personName, toReview, reviewToMarkdown } from "./mapping";

const toDateNumber = (daysAgo: number) => Number(isoDate(daysAgo).replaceAll("-", ""));

const WORK_SORTS: V.Choice[] = [
  { id: "POPULARITY_DESC", title: "Most popular" }, { id: "START_DATE_DESC", title: "Newest" }, { id: "START_DATE", title: "Oldest" }, { id: "SCORE_DESC", title: "Highest rated" },
];

/** Rankings that have their own page. */
const RANKINGS: Record<string, { title: string; hasPeriods?: boolean; args: (days: string) => Arguments }> = {
  newcomers: {
    title: "Popular New Series", hasPeriods: true,
    args: (days) => ({ sort: enumValue("POPULARITY_DESC"), startDate_greater: toDateNumber(Number(days)) }),
  },
  trending: { title: "Trending", args: () => ({ sort: enumValue("TRENDING_DESC") }) },
  popular: { title: "Most Popular", args: () => ({ sort: enumValue("POPULARITY_DESC") }) },
  rated: { title: "Highest Rated", args: () => ({ sort: enumValue("SCORE_DESC") }) },
  favourites: { title: "Most Favorited", args: () => ({ sort: enumValue("FAVOURITES_DESC") }) },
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
          {
            id: "reviews", title: "User Reviews", seeAll: { type: "openPage", page: { id: "reviews", title: "User Reviews" } },
            placeholder: { type: "comments", layout: "cards" },
          },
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
      return {
        title: ref.title, sections: [{ id: "person", selectors: [{ id: "sort", style: "menu", options: WORK_SORTS }], placeholder: "grid" }],
        follow: "person",
      };
    case "character":
      return {
        title: ref.title,
        sections: [{ id: "character", placeholder: { type: "text", layout: "intro" } }, { id: "appearances", title: "Appears In", placeholder: "grid" }],
      };
  }
  throw new Error(`AniList has no page called ${ref.id}`);
}

const railQuery = (args: Arguments, ctx: V.Context) => `Page(perPage:20){${mediaQuery(args, ctx)}{${ITEM_FIELDS}}}`;
const addedQuery = (ctx: V.Context) => `Page(perPage:40){${mediaQuery({ sort: enumValue("ID_DESC") }, ctx)}{${ITEM_FIELDS}}}`;
// Without a minimum number of chapters, the list would mostly contain one-shots.
const COMPLETED = { sort: enumValue("END_DATE_DESC"), status: enumValue("FINISHED"), chapters_greater: 9 };
const REVIEW_PAGE_FIELDS = `pageInfo{hasNextPage} reviews(mediaType:MANGA,sort:ID_DESC){${REVIEW_FIELDS} media{${ITEM_FIELDS}}}`;

/** Fetches all sections of the home page in one request instead of eight. */
const fetchHome = (ctx: V.Context) =>
  runCachedQuery(
    `{added:${addedQuery(ctx)} completed:${railQuery(COMPLETED, ctx)} ${Object.entries(RANKINGS).map(([id, r]) => `${id}:${railQuery(r.args(PERIODS[0]!.id), ctx)}`).join(" ")} reviews:Page(perPage:15){${REVIEW_PAGE_FIELDS}}}`,
    {}, HOUR / 2, ctx,
  );

const toReviewSection = (data: any, layout: "cards" | "reviews", page: number, ctx: V.Context): V.SectionContent => ({
  component: { type: "comments", layout, items: data.reviews.filter((r: any) => isAllowed(ctx)(r.media)).map((r: any) => toReview(r, toSeriesItem(r.media))) },
  cursor: data.pageInfo.hasNextPage ? String(page + 1) : null,
});

const CHARACTER_QUERY = "query($id:Int){Character(id:$id){name{full native alternative} image{large} description siteUrl}}";

/** Lists the works of a person. A person who writes and draws a series has two edges for it. */
function toWorksGrid(results: any, getRole: (edge: any) => string | undefined, page: number, ctx: V.Context): V.SectionContent {
  const worksById = new Map<number, { media: any; roles: string[] }>();
  for (const edge of results.edges.filter((e: any) => isAllowed(ctx)(e.node))) {
    const roles = worksById.get(edge.node.id)?.roles ?? [];
    worksById.set(edge.node.id, { media: edge.node, roles: unique([...roles, ...[getRole(edge)].filter((r) => r !== undefined)]) });
  }
  return {
    component: {
      type: "series", layout: "grid",
      items: [...worksById.values()].map(({ media, roles }) => toSeriesItem(media, roles.length ? { subtitle: roles.join(", ") } : {})),
    },
    cursor: results.pageInfo.hasNextPage ? String(page + 1) : null,
  };
}

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const toRail = (list: any[], ranked = false): V.SectionContent => ({
    component: { type: "series", items: list.filter(isAllowed(ctx)).slice(0, 20).map((m) => toSeriesItem(m)), ranked },
  });
  switch (id) {
    case "latest":
      if (selected.kind === "completed") return toRail((await fetchHome(ctx)).completed.media);
      // New entries often have no cover yet.
      return toRail((await fetchHome(ctx)).added.media.filter(coverUrl));
    case "newcomers":
    case "trending":
    case "popular":
    case "rated":
    case "favourites": {
      const days = selected.days ?? PERIODS[0]!.id;
      if (days === PERIODS[0]!.id) return toRail((await fetchHome(ctx))[id].media, true);
      return toRail((await runCachedQuery(`{${railQuery(RANKINGS[id]!.args(days), ctx)}}`, {}, HOUR, ctx)).Page.media, true);
    }
    case "reviews":
      return { ...toReviewSection((await fetchHome(ctx)).reviews, "cards", 1, ctx), cursor: null };
    case "allReviews":
      return toReviewSection(
        (await runCachedQuery(`query($page:Int){Page(page:$page,perPage:20){${REVIEW_PAGE_FIELDS}}}`, { page }, HOUR / 2, ctx)).Page, "reviews",
        page, ctx,
      );
    case "ranking": {
      const ranking = RANKINGS[ref.params?.type ?? ""];
      if (!ranking) break;
      const args = { ...ranking.args(selected.days ?? PERIODS[0]!.id), countryOfOrigin_in: countriesOfTypes([selected.type ?? ""]) };
      const results = (await runCachedQuery(
        `query($page:Int){Page(page:$page,perPage:30){pageInfo{hasNextPage} ${mediaQuery(args, ctx)}{${ITEM_FIELDS}}}}`, { page }, HOUR, ctx,
      )).Page;
      return {
        component: { type: "series", layout: "grid", items: results.media.map((m: any) => toSeriesItem(m)) },
        cursor: results.pageInfo.hasNextPage ? String(page + 1) : null,
      };
    }
    case "person": {
      const sort = WORK_SORTS.find((w) => w.id === selected.sort)?.id ?? WORK_SORTS[0]!.id;
      const query = `query($id:Int,$page:Int){Staff(id:$id){staffMedia(type:MANGA,sort:${sort},page:$page,perPage:25){pageInfo{hasNextPage} edges{staffRole node{${ITEM_FIELDS}}}}}}`;
      const results = (await runCachedQuery(query, { id: Number(ref.params!.id), page }, DAY, ctx)).Staff.staffMedia;
      return toWorksGrid(results, (e) => e.staffRole, page, ctx);
    }
    case "character": {
      const character = (await runCachedQuery(CHARACTER_QUERY, { id: Number(ref.params!.id) }, DAY, ctx)).Character;
      const names = unique<string>([character.name.native, ...(character.name.alternative ?? [])].map((n) => n?.trim()).filter((n) => n && n !== character.name.full));
      const image = character.image?.large;
      return { component: {
        type: "text", layout: "intro", title: personName(character), text: reviewToMarkdown(character.description ?? "") || undefined, image: /\/default\.\w+$/.test(image ?? "") ? undefined : image ?? undefined,
        note: names.join(" · ") || undefined, buttons: [{ title: "Open on AniList", icon: "globe", action: { type: "openUrl", url: character.siteUrl } }],
      } };
    }
    case "appearances": {
      const query = `query($id:Int,$page:Int){Character(id:$id){media(type:MANGA,sort:POPULARITY_DESC,page:$page,perPage:25){pageInfo{hasNextPage} edges{characterRole node{${ITEM_FIELDS}}}}}}`;
      return toWorksGrid(
        (await runCachedQuery(query, { id: Number(ref.params!.id), page }, DAY, ctx)).Character.media, (e) => ROLES[e.characterRole], page, ctx,
      );
    }
  }
  throw new Error(`AniList has no section called ${id}`);
}
