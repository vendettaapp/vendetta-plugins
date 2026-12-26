import type * as V from "../../sdk/vendetta";
import { API, SITE } from "../../shared/comick";
import { formatCompact } from "../../shared/numbers";
import { DAY, HOUR } from "../../shared/time";
import { DEMOGRAPHICS, isAllowed, preferredDemographics, genderFilter, preferenceQuery, contentRatings, fitsPreferences, preferredTypes } from "./api";
import { fetchForum, forumSelectors, fetchReplies, websiteSection } from "./forum";
import { fetchGroupStats, fetchGroupReleases, groupSections } from "./groups";
import { fetchListHeader, listSelectors, toListCard, listSections, fetchListSeries, fetchLists, fetchListsOfUser } from "./lists";
import { formatChapter, toSeriesItem, typeLabel, loadGenreNames, toReview } from "./mapping";

const PERIODS: V.Choice[] = [
  { id: "7", title: "7d" },
  { id: "30", title: "1m" },
  { id: "90", title: "3m" },
];
const LONG_PERIODS: V.Choice[] = [
  { id: "7", title: "7 days" },
  { id: "30", title: "1 month" },
  { id: "90", title: "3 months" },
  { id: "180", title: "6 months" },
  { id: "270", title: "9 months" },
  { id: "360", title: "1 year" },
  { id: "720", title: "2 years" },
];

/** Comick's name for each ranking and its key in the response of `/top`. */
const RANKINGS = {
  newfollow: { title: "Popular New Comics", field: "topFollowNewComics" },
  trending: { title: "Most Recent Popular", field: "trending" },
  follow: { title: "Most Followed", field: "topFollowComics" },
} as const;
type Ranking = keyof typeof RANKINGS;

interface TopLists {
  rankings: Record<Ranking, Record<string, V.SeriesItem[]>>;
  newSeries: V.SeriesItem[];
  completed: V.SeriesItem[];
  reviews: V.Comment[];
  lists: V.Link[];
}

function toPeriods(byDay: Record<string, any[]>, isWanted: (c: any) => boolean): Record<string, V.SeriesItem[]> {
  return Object.fromEntries(Object.entries(byDay ?? {}).map(([day, list]) => [day, list.filter(isWanted).map((c) => toSeriesItem(c))]));
}

/** The response is 660 KB and feeds most of the home page, so only the fields that are shown are cached. */
const fetchTopLists = (ctx: V.Context) =>
  ctx.memo(`top:${JSON.stringify([preferenceQuery(ctx), preferredDemographics(ctx)])}`, HOUR, async (): Promise<TopLists> => {
    const response = await ctx.http.json(`${API}/top`, {
      query: preferenceQuery(ctx),
      cacheSeconds: HOUR,
    });
    const canShow = isAllowed(ctx), isWanted = fitsPreferences(ctx);
    // `trending` contains no alternative titles. It is mapped last, after the English titles from the other lists are cached.
    const newfollow = toPeriods(response.topFollowNewComics, isWanted);
    const follow = toPeriods(response.topFollowComics, isWanted);
    return {
      rankings: { newfollow, follow, trending: toPeriods(response.trending, isWanted) },
      newSeries: response.news.filter(isWanted).map((c: any) => toSeriesItem(c, { subtitle: formatChapter(c.last_chapter) ?? typeLabel(c) })),
      completed: response.completions.filter(isWanted).map((c: any) => toSeriesItem(
        c, { subtitle: c.last_chapter ? `${c.last_chapter} chapters` : typeLabel(c) },
      )),
      reviews: response.recentReviews.filter((r: any) => canShow(r) && r.content).slice(0, 20).map((r: any) => toReview(r, r.md_comics)),
      lists: response.recentCustomLists.filter(canShow).filter((l: any) => l.cover).slice(0, 20).map(toListCard),
    };
  });

async function fetchRanking(type: Ranking, day: string, ctx: V.Context): Promise<V.SeriesItem[]> {
  const isInTopLists = PERIODS.some((p) => p.id === day);
  if (isInTopLists) return (await fetchTopLists(ctx)).rankings[type][day] ?? [];
  const data = await ctx.http.json(`${API}/top`, {
    query: { type, day, ...preferenceQuery(ctx) },
    cacheSeconds: HOUR,
  });
  return (Array.isArray(data) ? data : (data[day] ?? [])).filter(fitsPreferences(ctx)).map((c: any) => toSeriesItem(c));
}

const rankingSection = (type: Ranking): V.Section => ({
  id: type,
  title: RANKINGS[type].title,
  selectors: [{ id: "day", options: PERIODS }],
  seeAll: { type: "openPage", page: { id: "ranking", title: RANKINGS[type].title, params: { type } } },
  placeholder: "rail",
});

const updatesSection = (title?: string): V.Section => ({
  id: "updates",
  title,
  selectors: [
    { id: "order", options: [{ id: "hot", title: "Hot" }, { id: "new", title: "New" }] },
    {
      id: "origin",
      style: "menu",
      options: [
        { id: "all", title: "All types" },
        { id: "manga", title: "Manga" },
        { id: "manhwa", title: "Manhwa" },
        { id: "manhua", title: "Manhua" },
        { id: "others", title: "Others" },
      ],
    },
    {
      id: "demographic",
      style: "menu",
      options: [{ id: "all", title: "All demographics" }, ...DEMOGRAPHICS.slice(1).map((d, i) => ({ id: String(i + 1), title: d }))],
    },
  ],
  placeholder: "updates",
  endless: true,
});

export async function page(ref: V.PageRef, ctx: V.Context): Promise<V.Page> {
  switch (ref.id) {
    case "home":
      return {
        title: "Comick",
        sections: [
          { id: "followed", title: "New Chapters from Followed Comics", component: { type: "series", library: "newChapters" } },
          { id: "history", title: "Reading History", component: { type: "series", library: "history" } },
          {
            id: "latest",
            title: "Recently Added",
            selectors: [{ id: "kind", style: "heading", options: [{ id: "arrivals", title: "Recently Added" }, { id: "completed", title: "Completed" }] }],
            placeholder: "rail",
          },
          rankingSection("newfollow"),
          rankingSection("trending"),
          { id: "reviews", title: "Recent Reviews", placeholder: { type: "comments", layout: "cards" } },
          {
            id: "lists", title: "Recently Updated Custom Lists", seeAll: { type: "openPage", page: { id: "lists", title: "Custom Lists" } },
            placeholder: { type: "links", layout: "cards" },
          },
          // This ranking isn't on the site's home page.
          { ...rankingSection("follow"), optional: true },
          { ...rankingSection("trending"), id: "spotlight", title: "Spotlight", placeholder: "focus", optional: true },
          { ...rankingSection("follow"), id: "chart", title: "Most Followed (Ranking)", placeholder: "columns", optional: true },
          updatesSection("Updates"),
        ],
      };
    case "updates":
      return { title: "Updates", sections: [updatesSection()] };
    case "ranking":
      return {
        title: ref.title,
        sections: [{ id: "ranking", selectors: [{ id: "day", options: LONG_PERIODS, selected: "7", style: "menu" }], placeholder: "grid" }],
      };
    case "person":
    case "publisher":
      return { title: ref.title, sections: [{ id: ref.id, placeholder: "grid" }], follow: ref.id === "person" ? "person" : undefined };
    case "group":
      return { title: ref.title, sections: groupSections };
    case "lists":
      return {
        title: "Custom Lists",
        sections: [{ id: "allLists", selectors: await listSelectors(ctx), placeholder: { type: "links", layout: "articles" }, endless: true }],
      };
    case "list":
      // The header section shows the full name of the list.
      return { title: "Custom List", sections: listSections };
    case "listsOf":
      return { title: ref.title, sections: [{ id: "listsOf", placeholder: { type: "links", layout: "articles" } }] };
    case "forum":
      return {
        title: "Forum",
        sections: [
          websiteSection("Start a Discussion", `${SITE}/forum/new`),
          { id: "forum", selectors: forumSelectors, placeholder: { type: "links", layout: "articles" }, endless: true },
        ],
      };
    case "thread":
      return {
        title: ref.title,
        sections: [
          { id: "post", placeholder: { type: "comments" } }, ...(ref.params!.url ? [websiteSection("Reply", ref.params!.url)] : []),
          { id: `comments:forum/${ref.params!.id}`, title: "Replies", placeholder: { type: "comments" } },
        ],
      };
  }
  throw new Error(`Comick has no page called ${ref.id}`);
}

export async function section(
  ref: V.PageRef,
  id: string,
  selected: Record<string, string>,
  cursor: string | null,
  ctx: V.Context,
): Promise<V.SectionContent> {
  if (id.startsWith("comments:")) return fetchReplies(id.slice("comments:".length), cursor, ctx);
  await loadGenreNames(ctx);
  switch (id) {
    case "groupNumbers":
      return fetchGroupStats(ref.params!.slug!, ctx);
    case "groupReleases":
      return fetchGroupReleases(ref.params!.slug!, selected, cursor, ctx);
    case "allLists":
      return fetchLists(selected, cursor, ctx);
    case "listAbout":
      return fetchListHeader(ref.params!, ref.title, ctx);
    case "listSeries":
      return fetchListSeries(ref.params!, selected, cursor, ctx);
    case "listsOf":
      return fetchListsOfUser(ref.params!.user!, ctx);
    case "forum":
      return fetchForum(selected, cursor, ctx);
    case "post": {
      const { thread, posts } = await ctx.http.json(`${API}/forum/threads/${encodeURIComponent(ref.params!.id!)}`, { cacheSeconds: 60 });
      const items = posts.map((p: any): V.Comment => ({
        author: p.author?.username ?? "Someone", avatar: p.author?.avatar ?? undefined, createdAt: p.createdAt ?? thread.createdAt, likes: p.score ?? undefined,
        // Attached images are shown below the text.
        text: (p.content ?? "").replace(/!\[[^\]]*\]\(forum-attachment:[^)]*\)/g, "").replace(/\n{3,}/g, "\n\n").trim(),
        images: (p.attachments ?? []).map((a: any) => ({ url: API + a.url, aspect: a.width && a.height ? a.width / a.height : undefined })),
      }));
      return { component: { type: "comments", items } };
    }
    case "publisher": {
      const publisher = await ctx.http.json(`${API}/publisher/${encodeURIComponent(ref.params!.slug!)}`, { cacheSeconds: DAY });
      const works: any[] = (publisher.mu_comic_publishers ?? []).flatMap((m: any) => m.mu_comics?.md_comics ?? []).filter(isAllowed(ctx));
      works.sort((a, b) => (b.user_follow_count ?? 0) - (a.user_follow_count ?? 0));
      // Some pages have thousands of works.
      return { component: { type: "series", layout: "grid", items: works.slice(0, 300).map((c) => toSeriesItem(c)) } };
    }
    case "newfollow":
    case "trending":
    case "follow":
      return { component: { type: "series", items: (await fetchRanking(id, selected.day ?? "7", ctx)).slice(0, 30), ranked: true } };
    case "spotlight":
      return { component: { type: "series", layout: "focus", items: (await fetchRanking("trending", selected.day ?? "7", ctx)).slice(0, 10) } };
    case "chart":
      return { component: { type: "series", layout: "columns", items: (await fetchRanking("follow", selected.day ?? "7", ctx)).slice(0, 15) } };
    case "ranking":
      return { component: { type: "series", layout: "grid", items: await fetchRanking(ref.params!.type as Ranking, selected.day ?? "7", ctx) } };
    case "latest": {
      const topLists = await fetchTopLists(ctx);
      return { component: { type: "series", items: selected.kind === "completed" ? topLists.completed : topLists.newSeries } };
    }
    case "reviews":
      return { component: { type: "comments", layout: "cards", items: (await fetchTopLists(ctx)).reviews } };
    case "lists":
      return { component: { type: "links", layout: "cards", items: (await fetchTopLists(ctx)).lists } };
    case "updates":
      return fetchUpdates(selected, cursor, ctx);
    case "person": {
      const person = await ctx.http.json(`${API}/people/${encodeURIComponent(ref.params!.slug!)}/`, { cacheSeconds: DAY });
      const seen = new Set<string>();
      const works = [...(person.artistAuthors ?? []), ...(person.authors ?? []), ...(person.artists ?? [])]
        .filter(isAllowed(ctx))
        .filter((c) => !seen.has(c.slug) && seen.add(c.slug));
      return { component: { type: "series", layout: "grid", items: works.map((c) => toSeriesItem(c)) } };
    }
  }
  throw new Error(`Comick has no section called ${id}`);
}

async function fetchUpdates(selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  let pageNumber = Number(cursor ?? 1);
  const origin = selected.origin && selected.origin !== "all" ? selected.origin : undefined;
  const demographics = selected.demographic && selected.demographic !== "all" ? [Number(selected.demographic)] : preferredDemographics(ctx);
  const isWanted = fitsPreferences(ctx, demographics);
  const chapters: any[] = [];
  let hasEnded = false;
  // Comick can't apply all filters to this feed, so up to four pages are fetched until enough chapters match.
  for (let tries = 0; tries < 4 && chapters.length < 15 && !hasEnded; tries++, pageNumber++) {
    const uploads: any[] = await ctx.http.json(`${API}/chapter/`, {
      query: {
        order: selected.order ?? "hot", page: pageNumber, lang: "en", type: origin ?? preferredTypes(ctx), gender: genderFilter(demographics),
        content_rating: contentRatings(ctx),
      },
      cacheSeconds: pageNumber > 1 ? 0 : 60,
    });
    hasEnded = uploads.length === 0;
    chapters.push(...uploads.filter((c) => c.md_comics && isWanted(c)));
  }
  const items = chapters
    .map((c) =>
      toSeriesItem(c.md_comics, {
        subtitle: (ctx.settings.hidesGroups ? undefined : c.md_chapters_groups?.[0]?.md_groups?.title ?? c.group_name?.[0]) ?? typeLabel(c.md_comics),
        chapter: formatChapter(c.chap) ?? (c.vol ? `Vol. ${c.vol}` : (c.title ?? undefined)),
        updatedAt: c.created_at ?? c.updated_at,
        stats: c.md_comics.comment_count ? [{ icon: "chat", value: formatCompact(c.md_comics.comment_count) }] : [],
      }),
    );
  return { component: { type: "series", layout: "updates", items }, cursor: hasEnded ? null : String(pageNumber) };
}
