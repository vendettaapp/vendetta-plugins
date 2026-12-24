import type * as V from "../sdk/vendetta";

// What the tracker, whose forum has replies, and the comments share.
export const API = "https://api.comick.dev";
export const SITE = "https://comick.dev";

/** Pictures that stand in the text itself. */
const INLINE = /!\[[^\]]*\]\((https:\/\/[^)\s]+)[^)]*\)/g;

/** A comment and all its answers, one after the other. */
const thread = (c: any, depth = 0): V.Comment[] => {
  const text: string = c.content ?? "";
  const images = [
    ...(c.file ? [{ url: `https://meo.comick.pictures/${c.file}`, aspect: c.w && c.h ? c.w / c.h : undefined }] : []),
    ...[...text.matchAll(INLINE)].map(([, url]) => ({ url })),
  ];
  return [{
    author: c.identities?.traits?.username ?? "Someone",
    avatar: c.identities?.traits?.gravatar ?? undefined,
    text: text.replace(INLINE, "").replace(/\n{3,}/g, "\n\n").trim(),
    createdAt: c.created_at,
    likes: (c.up_count ?? 0) - (c.down_count ?? 0),
    images: images.length ? images : undefined,
    depth,
  }, ...(c.other_comments ?? []).flatMap((o: any) => thread(o, depth + 1))];
};

/** `about` is what they are on, such as "comic/123", with `?sort=newest` for another order. Not in Comick's documentation, but open to everyone like the rest. */
export async function comments(about: string, cursor: string | null, ctx: V.Context): Promise<V.CommentsPage> {
  const page = Number(cursor ?? 1);
  const [thing, sort] = about.split("?sort=");
  const data = await ctx.http.json(`${API}/comment/${thing}`, { query: { page, sort }, cacheSeconds: 60 });
  const list: V.Comment[] = data.comments.flatMap((c: any) => thread(c));
  return { comments: list, cursor: data.remaining > 0 && list.length ? String(page + 1) : null };
}
