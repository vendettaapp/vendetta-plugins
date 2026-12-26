import type * as V from "../../sdk/vendetta";
import { API, SITE, fetchComments } from "../../shared/comick";
import { languageName } from "../../shared/links";
import { allowsMature } from "./api";

// The forum endpoints are public but undocumented. Posts and votes are only possible on the website,
// so that is opened inside the app.
export const websiteSection = (title: string, url: string): V.Section => ({
  id: "write", component: { type: "buttons", buttons: [{ title, icon: "pencil", action: { type: "openUrl", url } }] },
});

export async function fetchReplies(subject: string, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const { comments: items, cursor: next } = await fetchComments(subject, cursor, ctx);
  if (!items.length && !cursor) return { component: { type: "text", layout: "page", title: "No Replies Yet", icon: "chat" } };
  return { component: { type: "comments", items }, cursor: next };
}

const openThread = (t: any): V.Action => ({
  type: "openPage", page: { id: "thread", title: t.title, params: { id: t.hid, url: `${SITE}/forum/discussion/${t.shortId}-${t.slug}` } },
});

export const forumSelectors: V.Selector[] = [
  { id: "q", style: "search", options: [{ id: "", title: "Search the forum" }] },
  {
    id: "view", style: "menu",
    options: [{ id: "latest", title: "Latest" }, { id: "top", title: "Top" }, { id: "new", title: "New" }, { id: "unanswered", title: "Unanswered" }],
  },
  // The option ids are the site's category numbers.
  {
    id: "category", style: "menu",
    options: [{ id: "all", title: "All categories" }, { id: "1", title: "Discussions" }, { id: "2", title: "News" }, { id: "3", title: "Questions" }],
  },
  { id: "about", style: "menu", options: [{ id: "all", title: "Any topic" }, { id: "manga", title: "About a series" }] },
  {
    id: "lang", style: "menu",
    options: [
      { id: "all", title: "All languages" },
      ...["en", "es", "pt-br", "fr", "de", "it", "id", "vi", "tr", "ru", "ar", "ja", "ko", "zh"].map((id) => ({ id, title: languageName(id)! })),
    ],
  },
];

export async function fetchForum(selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const selectedValue = (id: string) => (selected[id] && selected[id] !== "all" ? selected[id] : undefined);
  const data = await ctx.http.json(`${API}/forum/threads`, {
    query: {
      view: selected.view ?? "latest", q: selectedValue("q"), categoryId: selectedValue("category"), mediaType: selectedValue("about"), lang: selectedValue("lang"),
      includeFeed: true, accept_mature_content: allowsMature(ctx), page,
    },
    cacheSeconds: 60,
  });
  const items = data.threads.filter((t: any) => t.comic?.mediaType !== "anime").map((t: any): V.Link => {
    const hasSpoilers = t.spoiler && t.spoiler !== "none";
    const picture = t.feed?.images?.[0]?.url;
    return {
      title: t.title,
      text: hasSpoilers ? "Has spoilers" : t.feed?.excerpt || undefined,
      source: [
        t.category?.name, t.author?.username?.trim(), t.replyCount && `${t.replyCount} ${t.replyCount === 1 ? "reply" : "replies"}`,
      ].filter(Boolean).join(" · "),
      image: picture && !hasSpoilers ? API + picture : undefined,
      createdAt: t.lastActivityAt ?? t.createdAt,
      action: openThread(t),
    };
  });
  const next = page * data.limit < data.total ? String(page + 1) : null;
  if (!items.length && !next && page === 1) return { component: {
    type: "text", layout: "page", title: "No Posts", text: "Nothing in the forum matches.", icon: "chat",
  } };
  return { component: { type: "links", layout: "articles", items }, cursor: next };
}
