import type * as V from "../../sdk/vendetta";
import { API, SITE } from "../../shared/comick";
import { compact } from "../../shared/numbers";
import { DAY, HOUR } from "../../shared/time";
import { DEMOGRAPHICS, allowed, audiences, gender, preferences, ratings, suits, types } from "./api";
import { forum, forumChoices, replies, writing } from "./forum";
import { groupNumbers, groupReleases, groupSections } from "./groups";
import { listAbout, listChoices, listCard, listPage, listSeries, lists, listsOf } from "./lists";
import { chapter, item, kind, learnGenres, review } from "./mapping";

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

/** Comick's name for each ranking, and where `/top` puts it. */
const RANKINGS = {
  newfollow: { title: "Popular New Comics", field: "topFollowNewComics" },
  trending: { title: "Most Recent Popular", field: "trending" },
  follow: { title: "Most Followed", field: "topFollowComics" },
} as const;
type Ranking = keyof typeof RANKINGS;

interface Top {
  rankings: Record<Ranking, Record<string, V.SeriesItem[]>>;
  arrivals: V.SeriesItem[];
  completed: V.SeriesItem[];
  reviews: V.Comment[];
  lists: V.Link[];
}

function periods(byDay: Record<string, any[]>, fits: (c: any) => boolean): Record<string, V.SeriesItem[]> {
  return Object.fromEntries(Object.entries(byDay ?? {}).map(([day, list]) => [day, list.filter(fits).map((c) => item(c))]));
}

/** One 660 KB download feeds most of the home page, so keep the small part of it that is shown. */
const top = (ctx: V.Context) =>
  ctx.memo(`top:${JSON.stringify([preferences(ctx), audiences(ctx)])}`, HOUR, async (): Promise<Top> => {
    const t = await ctx.http.json(`${API}/top`, {
      query: preferences(ctx),
      cacheSeconds: HOUR,
    });
    const ok = allowed(ctx), fits = suits(ctx);
    // `trending` has no alternative titles, so it goes last.
    const newfollow = periods(t.topFollowNewComics, fits);
    const follow = periods(t.topFollowComics, fits);
    return {
      rankings: { newfollow, follow, trending: periods(t.trending, fits) },
      arrivals: t.news.filter(fits).map((c: any) => item(c, { subtitle: chapter(c.last_chapter) ?? kind(c) })),
      completed: t.completions.filter(fits).map((c: any) => item(c, { subtitle: c.last_chapter ? `${c.last_chapter} chapters` : kind(c) })),
      reviews: t.recentReviews.filter((r: any) => ok(r) && r.content).slice(0, 20).map((r: any) => review(r, r.md_comics)),
      lists: t.recentCustomLists.filter(ok).filter((l: any) => l.cover).slice(0, 20).map(listCard),
    };
  });

async function ranking(type: Ranking, day: string, ctx: V.Context): Promise<V.SeriesItem[]> {
  const known = PERIODS.some((p) => p.id === day);
  if (known) return (await top(ctx)).rankings[type][day] ?? [];
  const data = await ctx.http.json(`${API}/top`, {
    query: { type, day, ...preferences(ctx) },
    cacheSeconds: HOUR,
  });
  return (Array.isArray(data) ? data : (data[day] ?? [])).filter(suits(ctx)).map((c: any) => item(c));
}

const rankingSection = (type: Ranking): V.Section => ({
  id: type,
  title: RANKINGS[type].title,
  selectors: [{ id: "day", options: PERIODS }],
  seeAll: { type: "openPage", page: { id: "ranking", title: RANKINGS[type].title, params: { type } } },
  placeholder: "rail",
});

const updatesSection = (heading?: string): V.Section => ({
  id: "updates",
  title: heading,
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
      options: [{ id: "all", title: "Everyone" }, ...DEMOGRAPHICS.slice(1).map((d, i) => ({ id: String(i + 1), title: d }))],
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
          { id: "lists", title: "Recently Updated Custom Lists", seeAll: { type: "openPage", page: { id: "lists", title: "Custom Lists" } }, placeholder: { type: "links", layout: "cards" } },
          // Not on the site's own page.
          { ...rankingSection("follow"), optional: true },
          { ...rankingSection("trending"), id: "spotlight", title: "Spotlight", placeholder: "focus", optional: true },
          { ...rankingSection("follow"), id: "chart", title: "Most Followed, Numbered", placeholder: "columns", optional: true },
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
      return { title: "Custom Lists", sections: [{ id: "allLists", selectors: await listChoices(ctx), placeholder: { type: "links", layout: "articles" }, endless: true }] };
    case "list":
      // Its own title is in it, with room for all of it.
      return { title: "Custom List", sections: listPage };
    case "listsOf":
      return { title: ref.title, sections: [{ id: "listsOf", placeholder: { type: "links", layout: "articles" } }] };
    case "forum":
      return { title: "Forum", sections: [writing("Start a Discussion", `${SITE}/forum/new`), { id: "forum", selectors: forumChoices, placeholder: { type: "links", layout: "articles" }, endless: true }] };
    case "thread":
      return { title: ref.title, sections: [{ id: "post", placeholder: { type: "comments" } }, ...(ref.params!.url ? [writing("Reply", ref.params!.url)] : []), { id: `comments:forum/${ref.params!.id}`, title: "Replies", placeholder: { type: "comments" } }] };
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
  if (id.startsWith("comments:")) return replies(id.slice("comments:".length), cursor, ctx);
  await learnGenres(ctx);
  switch (id) {
    case "groupNumbers":
      return groupNumbers(ref.params!.slug!, ctx);
    case "groupReleases":
      return groupReleases(ref.params!.slug!, selected, cursor, ctx);
    case "allLists":
      return lists(selected, cursor, ctx);
    case "listAbout":
      return listAbout(ref.params!, ref.title, ctx);
    case "listSeries":
      return listSeries(ref.params!, selected, cursor, ctx);
    case "listsOf":
      return listsOf(ref.params!.user!, ctx);
    case "forum":
      return forum(selected, cursor, ctx);
    case "post": {
      const { thread, posts } = await ctx.http.json(`${API}/forum/threads/${encodeURIComponent(ref.params!.id!)}`, { cacheSeconds: 60 });
      const items = posts.map((p: any): V.Comment => ({
        author: p.author?.username ?? "Someone", avatar: p.author?.avatar ?? undefined, createdAt: p.createdAt ?? thread.createdAt, likes: p.score ?? undefined,
        // The pictures come below, not where the text has them.
        text: (p.content ?? "").replace(/!\[[^\]]*\]\(forum-attachment:[^)]*\)/g, "").replace(/\n{3,}/g, "\n\n").trim(),
        images: (p.attachments ?? []).map((a: any) => ({ url: API + a.url, aspect: a.width && a.height ? a.width / a.height : undefined })),
      }));
      return { component: { type: "comments", items } };
    }
    case "publisher": {
      const p = await ctx.http.json(`${API}/publisher/${encodeURIComponent(ref.params!.slug!)}`, { cacheSeconds: DAY });
      const works: any[] = (p.mu_comic_publishers ?? []).flatMap((m: any) => m.mu_comics?.md_comics ?? []).filter(allowed(ctx));
      works.sort((a, b) => (b.user_follow_count ?? 0) - (a.user_follow_count ?? 0));
      // The largest have thousands.
      return { component: { type: "series", layout: "grid", items: works.slice(0, 300).map((c) => item(c)) } };
    }
    case "newfollow":
    case "trending":
    case "follow":
      return { component: { type: "series", items: (await ranking(id, selected.day ?? "7", ctx)).slice(0, 30), ranked: true } };
    case "spotlight":
      return { component: { type: "series", layout: "focus", items: (await ranking("trending", selected.day ?? "7", ctx)).slice(0, 10) } };
    case "chart":
      return { component: { type: "series", layout: "columns", items: (await ranking("follow", selected.day ?? "7", ctx)).slice(0, 15) } };
    case "ranking":
      return { component: { type: "series", layout: "grid", items: await ranking(ref.params!.type as Ranking, selected.day ?? "7", ctx) } };
    case "latest": {
      const t = await top(ctx);
      return { component: { type: "series", items: selected.kind === "completed" ? t.completed : t.arrivals } };
    }
    case "reviews":
      return { component: { type: "comments", layout: "cards", items: (await top(ctx)).reviews } };
    case "lists":
      return { component: { type: "links", layout: "cards", items: (await top(ctx)).lists } };
    case "updates":
      return updates(selected, cursor, ctx);
    case "person": {
      const p = await ctx.http.json(`${API}/people/${encodeURIComponent(ref.params!.slug!)}/`, { cacheSeconds: DAY });
      const seen = new Set<string>();
      const works = [...(p.artistAuthors ?? []), ...(p.authors ?? []), ...(p.artists ?? [])]
        .filter(allowed(ctx))
        .filter((c) => !seen.has(c.slug) && seen.add(c.slug));
      return { component: { type: "series", layout: "grid", items: works.map((c) => item(c)) } };
    }
  }
  throw new Error(`Comick has no section called ${id}`);
}

async function updates(selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  let number = Number(cursor ?? 1);
  const origin = selected.origin && selected.origin !== "all" ? selected.origin : undefined;
  const wanted = selected.demographic && selected.demographic !== "all" ? [Number(selected.demographic)] : audiences(ctx);
  const fits = suits(ctx, wanted);
  const chapters: any[] = [];
  let ended = false;
  // Comick can't filter this feed by all of it, so look a few pages ahead until there is something to show.
  for (let tries = 0; tries < 4 && chapters.length < 15 && !ended; tries++, number++) {
    const found: any[] = await ctx.http.json(`${API}/chapter/`, {
      query: { order: selected.order ?? "hot", page: number, lang: "en", type: origin ?? types(ctx), gender: gender(wanted), content_rating: ratings(ctx) },
      cacheSeconds: number > 1 ? 0 : 60,
    });
    ended = found.length === 0;
    chapters.push(...found.filter((c) => c.md_comics && fits(c)));
  }
  const items = chapters
    .map((c) =>
      item(c.md_comics, {
        subtitle: (ctx.settings.hidesGroups ? undefined : c.md_chapters_groups?.[0]?.md_groups?.title ?? c.group_name?.[0]) ?? kind(c.md_comics),
        chapter: chapter(c.chap) ?? (c.vol ? `Vol. ${c.vol}` : (c.title ?? undefined)),
        updatedAt: c.created_at ?? c.updated_at,
        stats: c.md_comics.comment_count ? [{ icon: "chat", value: compact(c.md_comics.comment_count) }] : [],
      }),
    );
  return { component: { type: "series", layout: "updates", items }, cursor: ended ? null : String(number) };
}
