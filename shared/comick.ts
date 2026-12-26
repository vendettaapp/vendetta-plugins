import type * as V from "../sdk/vendetta";

// Shared by the Comick tracker, whose forum threads have replies, and the Comick comments plugin.
export const API = "https://api.comick.dev";
export const SITE = "https://comick.dev";

/** An image inside the text of a comment. */
const INLINE_IMAGE = /!\[[^\]]*\]\((https:\/\/[^)\s]+)[^)]*\)/g;

/** A comment followed by all of its replies. */
const flattenComment = (c: any, depth = 0): V.Comment[] => {
  const text: string = c.content ?? "";
  const images = [
    ...(c.file ? [{ url: `https://meo.comick.pictures/${c.file}`, aspect: c.w && c.h ? c.w / c.h : undefined }] : []),
    ...[...text.matchAll(INLINE_IMAGE)].map(([, url]) => ({ url })),
  ];
  return [{
    author: c.identities?.traits?.username ?? "Someone",
    avatar: c.identities?.traits?.gravatar ?? undefined,
    text: text.replace(INLINE_IMAGE, "").replace(/\n{3,}/g, "\n\n").trim(),
    createdAt: c.created_at,
    likes: (c.up_count ?? 0) - (c.down_count ?? 0),
    images: images.length ? images : undefined,
    depth,
  }, ...(c.other_comments ?? []).flatMap((o: any) => flattenComment(o, depth + 1))];
};

/** `subject` is the path of what was commented on, such as "comic/123", with an optional `?sort=newest`. The endpoint is public but undocumented. */
export async function fetchComments(subject: string, cursor: string | null, ctx: V.Context): Promise<V.CommentsPage> {
  const page = Number(cursor ?? 1);
  const [path, sort] = subject.split("?sort=");
  const data = await ctx.http.json(`${API}/comment/${path}`, { query: { page, sort }, cacheSeconds: 60 });
  const list: V.Comment[] = data.comments.flatMap((c: any) => flattenComment(c));
  return { comments: list, cursor: data.remaining > 0 && list.length ? String(page + 1) : null };
}
