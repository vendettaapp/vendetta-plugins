import type * as V from "../../sdk/vendetta";
import { API, SITE, comments } from "../../shared/comick";
import { language } from "../../shared/links";
import { mature } from "./api";

// Not in Comick's documentation, but open to everyone like the rest. Its API leaves writing and voting to the website,
// so that opens there, with the login someone has there.
export const writing = (title: string, url: string): V.Section => ({ id: "write", component: { type: "buttons", buttons: [{ title, icon: "pencil", action: { type: "openUrl", url } }] } });

export async function replies(about: string, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const { comments: items, cursor: next } = await comments(about, cursor, ctx);
  if (!items.length && !cursor) return { component: { type: "text", layout: "page", title: "No Replies Yet", icon: "chat" } };
  return { component: { type: "comments", items }, cursor: next };
}

const forumPage = (t: any): V.Action => ({ type: "openPage", page: { id: "thread", title: t.title, params: { id: t.hid, url: `${SITE}/forum/discussion/${t.shortId}-${t.slug}` } } });

export const forumChoices: V.Selector[] = [
  { id: "q", style: "search", options: [{ id: "", title: "Search the forum" }] },
  { id: "view", style: "menu", options: [{ id: "latest", title: "Latest" }, { id: "top", title: "Top" }, { id: "new", title: "New" }, { id: "unanswered", title: "Unanswered" }] },
  // Their numbers on Comick.
  { id: "category", style: "menu", options: [{ id: "all", title: "All categories" }, { id: "1", title: "Discussions" }, { id: "2", title: "News" }, { id: "3", title: "Questions" }] },
  { id: "about", style: "menu", options: [{ id: "all", title: "Any topic" }, { id: "manga", title: "About a series" }] },
  { id: "lang", style: "menu", options: [{ id: "all", title: "All languages" }, ...["en", "es", "pt-br", "fr", "de", "it", "id", "vi", "tr", "ru", "ar", "ja", "ko", "zh"].map((id) => ({ id, title: language(id)! }))] },
];

export async function forum(selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const chosen = (id: string) => (selected[id] && selected[id] !== "all" ? selected[id] : undefined);
  const data = await ctx.http.json(`${API}/forum/threads`, {
    query: {
      view: selected.view ?? "latest", q: chosen("q"), categoryId: chosen("category"), mediaType: chosen("about"), lang: chosen("lang"),
      includeFeed: true, accept_mature_content: mature(ctx), page,
    },
    cacheSeconds: 60,
  });
  const items = data.threads.filter((t: any) => t.comic?.mediaType !== "anime").map((t: any): V.Link => {
    const spoils = t.spoiler && t.spoiler !== "none";
    const picture = t.feed?.images?.[0]?.url;
    return {
      title: t.title,
      text: spoils ? "Has spoilers" : t.feed?.excerpt || undefined,
      source: [t.category?.name, t.author?.username?.trim(), t.replyCount && `${t.replyCount} ${t.replyCount === 1 ? "reply" : "replies"}`].filter(Boolean).join(" · "),
      image: picture && !spoils ? API + picture : undefined,
      createdAt: t.lastActivityAt ?? t.createdAt,
      action: forumPage(t),
    };
  });
  const next = page * data.limit < data.total ? String(page + 1) : null;
  if (!items.length && !next && page === 1) return { component: { type: "text", layout: "page", title: "No Posts", text: "Nothing in the forum matches.", icon: "chat" } };
  return { component: { type: "links", layout: "articles", items }, cursor: next };
}
