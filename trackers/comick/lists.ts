import type * as V from "../../sdk/vendetta";
import { API, SITE } from "../../shared/comick";
import { withFallback } from "../../shared/errors";
import { formatCompact } from "../../shared/numbers";
import { HOUR } from "../../shared/time";
import { DEMOGRAPHICS, MATURE_GENRES, isAllowed, isMature, allowsMature } from "./api";
import { TRACKING_STATUSES } from "./library";
import { fetchGenres, thumbnailUrl, toSeriesItem, displayTitle } from "./mapping";

// Lists made by users. The endpoints are undocumented, but public lists need no login.

const formatCount = (n: number, singular: string, plural = `${singular}s`) => `${formatCompact(n)} ${n === 1 ? singular : plural}`;
const listSummary = (l: any) =>
  [formatCount(l.follows_count ?? 0, "series", "series"), l.follow_count && formatCount(l.follow_count, "follower")].filter(Boolean).join(" · ");
const openList = (l: any): V.Action => ({ type: "openPage", page: { id: "list", title: l.title, params: { user: l.user_id, slug: l.slug } } });
export const toListCard = (l: any): V.Link => ({
  title: l.title, subtitle: l.follows_count ? formatCount(l.follows_count, "series", "series") : undefined, image: l.cover ? thumbnailUrl(l.cover) : undefined, mature: isMature(l), action: openList(l),
});

const toListRow = (l: any): V.Link => ({
  ...toListCard(l), subtitle: undefined, text: l.description?.trim() || undefined, source: listSummary(l), createdAt: l.updated_at,
});

/** Without these parameters, Comick leaves out lists with mature series or returns them empty. */
const matureParameters = (ctx: V.Context) =>
  (allowsMature(ctx) ? { accept_mature_content: true, accept_erotic_content: true, accept_pornographic_content: true } : {});

/** The filters that the website shows above its lists. */
export async function listSelectors(ctx: V.Context): Promise<V.Selector[]> {
  const genres = await withFallback(fetchGenres(ctx), []);
  const menuSelector = (id: string, allTitle: string, options: V.Choice[]): V.Selector => ({
    id, style: "menu", options: [{ id: "", title: allTitle }, ...options],
  });
  const selectors: V.Selector[] = [
    { id: "q", style: "search", options: [{ id: "", title: "Search lists" }] },
    menuSelector(
      "sort", "Sort by",
      [
        { id: "updated_at", title: "Recently updated" }, { id: "best_match", title: "Best match" }, { id: "follow_count", title: "Most followed" },
        { id: "created_at", title: "Newest" },
      ],
    ),
    menuSelector(
      "type", "All types",
      [{ id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" }, { id: "other", title: "Others" }],
    ),
  ];
  const shownGenres = genres.filter((g) => allowsMature(ctx) || !MATURE_GENRES.includes(g.slug));
  if (shownGenres.length) selectors.push(menuSelector("genre", "All genres", shownGenres.map((g) => ({ id: g.slug, title: g.name }))));
  selectors.push(menuSelector("demographic", "All demographics", DEMOGRAPHICS.slice(1).map((title, i) => ({ id: String(i + 1), title }))));
  if (allowsMature(ctx)) selectors.push(menuSelector(
    "rating", "All ratings",
    [
      { id: "safe", title: "Safe" }, { id: "suggestive", title: "Suggestive" }, { id: "erotica", title: "Erotica" },
      { id: "pornographic", title: "Pornographic" },
    ],
  ));
  return selectors;
}

export async function fetchLists(selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const text = selected.q?.trim() || undefined;
  const response: any[] = await ctx.http.json(`${API}/list/recent`, {
    query: {
      limit: 60, page, media_type: "manga", q: text, sort: selected.sort || (text ? "best_match" : "updated_at"),
      types: selected.type || undefined, genres_in: selected.genre || undefined, demographics: selected.demographic || undefined, content_rating: selected.rating || undefined,
      ...matureParameters(ctx),
    },
    cacheSeconds: 300,
  });
  const items = response.filter(isAllowed(ctx)).filter((l) => l.follows_count).map(toListRow);
  if (!items.length && page === 1) return { component: {
    type: "text", layout: "page", title: "No Lists Found", text: "Try another search or fewer filters.", icon: "list",
  } };
  return { component: { type: "links", layout: "articles", items }, cursor: response.length === 60 ? String(page + 1) : null };
}

const fetchUserLists = async (user: string, ctx: V.Context): Promise<any[]> =>
  (await withFallback(
    ctx.http.json<any[]>(`${API}/list/list`, { query: { user_id: user, limit: 100, media_type: "manga", ...matureParameters(ctx) }, cacheSeconds: HOUR }),
    [],
  )).filter(isAllowed(ctx));

export const listSections: V.Section[] = [
  { id: "listAbout", placeholder: { type: "text", layout: "intro" } },
  {
    id: "listSeries",
    selectors: [
      {
        id: "status", style: "menu",
        options: [
          { id: "", title: "Any status" },
          ...["Reading", "Completed", "On hold", "Dropped", "Plan to read"].map((title, i) => ({ id: String(i + 1), title })),
        ],
      },
      {
        id: "sort", style: "menu",
        options: [
          { id: "", title: "By status" }, { id: "read", title: "Last read" }, { id: "score", title: "Highest rated" },
          { id: "chapter", title: "Newest chapter" }, { id: "title", title: "Title" },
        ],
      },
    ],
    placeholder: "compact",
    endless: true,
  },
];

/** The title, description and author of a list. */
export async function fetchListHeader({ user, slug }: Record<string, string>, name: string | undefined, ctx: V.Context): Promise<V.SectionContent> {
  const [lists, owner] = await Promise.all([
    fetchUserLists(user!, ctx), withFallback(ctx.http.json(`${API}/user/${encodeURIComponent(user!)}`, { cacheSeconds: HOUR }), null),
  ]);
  const list = lists.find((l) => l.slug === slug);
  const title = list?.title ?? name ?? "Custom List";
  const url = `${SITE}/user/${user}/list/${slug}`;
  const ownerName = owner?.traits?.username;
  return {
    component: {
      type: "text", layout: "intro", title, text: list?.description?.trim() || undefined, image: list?.cover ? thumbnailUrl(list.cover) : undefined, mature: !!list && isMature(list),
      by: ownerName ? [{
        text: ownerName, action: { type: "openPage", page: { id: "listsOf", title: `Lists by ${ownerName}`, params: { user: user! } } },
      }] : [],
      note: list && listSummary(list), updatedAt: list?.updated_at,
      // The API doesn't return comments on lists, so they open on the website.
      buttons: [
        { title: list?.comment_count ? `Comments (${formatCompact(list.comment_count)})` : "Comments", icon: "chat", action: { type: "openUrl", url } },
        { title: "Share", icon: "share", action: { type: "share", url } },
      ],
    },
  };
}

export async function fetchListsOfUser(user: string, ctx: V.Context): Promise<V.SectionContent> {
  const items = (await fetchUserLists(user, ctx)).filter((l) => l.follows_count).map((l) => toListRow({ ...l, user_id: user }));
  if (!items.length) return { component: { type: "text", layout: "page", title: "No Lists Found", icon: "list" } };
  return { component: { type: "links", layout: "articles", items } };
}

const PAGE_SIZE = 60;
const compareNewest = (a?: string | null, b?: string | null) => (b ?? "").localeCompare(a ?? "");
/** The default order is the website's: by status, then by newest chapter. */
const SORT_ORDERS: Record<string, (a: any, b: any) => number> = {
  read: (a, b) => compareNewest(a.read_at ?? a.created_at, b.read_at ?? b.created_at),
  score: (a, b) => Number(b.reviews?.rating ?? b.score ?? 0) - Number(a.reviews?.rating ?? a.score ?? 0),
  chapter: (a, b) => compareNewest(a.md_comics.uploaded_at, b.md_comics.uploaded_at),
  title: (a, b) => displayTitle(a.md_comics).localeCompare(displayTitle(b.md_comics)),
};

function toListItem(follow: any, sortsByRead: boolean): V.SeriesItem {
  const status = TRACKING_STATUSES[follow.type - 1];
  const readChapter = follow.md_chapters2?.chap ?? follow.md_chapters?.chap ?? follow.chap;
  const [score, latestChapter] = [follow.reviews?.rating ?? follow.score, follow.md_comics.last_chapter];
  return toSeriesItem(follow.md_comics, {
    progress: {
      status, updatedAt: (sortsByRead ? follow.read_at ?? follow.created_at : follow.md_comics.uploaded_at) ?? undefined, score: score ? String(Number(score)) : undefined,
      chapter: readChapter && status !== "planned" ? String(readChapter) : undefined, total: latestChapter ? String(latestChapter) : undefined,
    },
  });
}

export async function fetchListSeries({ user, slug }: Record<string, string>, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const follows: any[] = await ctx.http.json(
    `${API}/user/${encodeURIComponent(user!)}/follows`,
    { query: { custom_list: slug, media_type: "manga", ...matureParameters(ctx) }, cacheSeconds: 300 },
  );
  const withSeries = follows.filter((f) => f.md_comics);
  const compare = SORT_ORDERS[selected.sort ?? ""] ?? ((a, b) => (a.type ?? 9) - (b.type ?? 9) || SORT_ORDERS.chapter!(a, b));
  const shown = withSeries.filter(isAllowed(ctx)).filter((f) => !selected.status || String(f.type) === selected.status).sort(compare);
  const offset = Number(cursor ?? 0);
  if (shown.length) return {
    component: { type: "series", layout: "compact", items: shown.slice(offset, offset + PAGE_SIZE).map((f) => toListItem(f, selected.sort === "read")) },
    cursor: offset + PAGE_SIZE < shown.length ? String(offset + PAGE_SIZE) : null,
  };
  if (withSeries.length) return { component: {
    type: "text", layout: "page", title: "Nothing to Show",
    text: selected.status ? "Nothing in this list has that status." : "Your settings hide everything in this list.", icon: "list",
  } };
  // The API withholds some lists, for example those with an erotic cover.
  return {
    component: {
      type: "text", layout: "page", title: "Only on the Website", text: "Comick shows this list only to people who are signed in there.", icon: "list",
      button: { title: "Open Comick", icon: "globe", action: { type: "openUrl", url: `${SITE}/user/${user}/list/${slug}` } },
    },
  };
}
