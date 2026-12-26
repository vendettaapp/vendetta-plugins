import type * as V from "../../sdk/vendetta";
import { TRACKERS } from "../../shared/links";
import { HOUR, isoTime } from "../../shared/time";
import { remembered } from "../../trackers/anilist/api";
import { reviewText } from "../../trackers/anilist/mapping";
import { query } from "../../trackers/anilist/search";

const NEWEST = "newest/";
const PICTURE = /\bimg\d*%?\((https:[^)\s]+)\)|!\[[^\]]*\]\((https:[^)\s]+)\)/gi;

/** "[Spoilers] Some Series - Chapter 45 Discussion" is about 45. Readers open these by hand, so they are not all alike. */
export const about = (title: string): number | undefined => {
  const number = /\bch(?:ap(?:ter)?)?s?\.?\s*#?\s*(\d+(?:\.\d+)?)/i.exec(title)?.[1];
  return number === undefined ? undefined : Number(number);
};

/** A comment, then its answers. */
const spoken = (c: any, depth = 0): V.Comment[] => {
  const images = [...(c.comment ?? "").matchAll(PICTURE)].map((m) => ({ url: (m[1] ?? m[2])! }));
  const text = reviewText(c.comment ?? "");
  const own: V.Comment = { author: c.user?.name ?? "Someone", avatar: c.user?.avatar?.medium ?? undefined, text, images, createdAt: isoTime(c.createdAt), likes: c.likeCount, depth };
  return [...(text || images.length ? [own] : []), ...(c.childComments ?? []).flatMap((a: any) => spoken(a, depth + 1))];
};

const plugin: V.CommentsPlugin = {
  search: async (words, ctx) => (await query(words, {}, null, ctx)).items,

  async links(series, ctx) {
    const { Media: m } = await remembered("query($id:Int){Media(id:$id){idMal externalLinks{url}}}", { id: Number(series) }, HOUR, ctx);
    return [...(m.idMal ? [TRACKERS.my_anime_list[1](String(m.idMal))] : []), ...(m.externalLinks ?? []).map((l: any) => l.url)];
  },

  async thread(series, chapter, ctx) {
    if (!chapter?.number) return null;
    const { Page } = await remembered(
      "query($id:Int,$search:String){Page(perPage:50){threads(mediaCategoryId:$id,search:$search,sort:SEARCH_MATCH){id title replyCount siteUrl}}}",
      { id: Number(series), search: `chapter ${chapter.number}` }, HOUR, ctx,
    );
    const same: any[] = Page.threads.filter((t: any) => about(t.title) === Number(chapter.number));
    // Some have two, and one of them stays empty.
    const it = same.sort((a, b) => b.replyCount - a.replyCount)[0];
    return it ? { id: String(it.id), newest: NEWEST + it.id, url: it.siteUrl, count: it.replyCount } : null;
  },

  async comments(thread, cursor, ctx) {
    const page = Number(cursor ?? 1);
    const isNewest = thread.startsWith(NEWEST);
    const { Page } = await remembered(
      `query($id:Int,$page:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} threadComments(threadId:$id,sort:${isNewest ? "ID_DESC" : "ID"}){comment likeCount createdAt user{name avatar{medium}} childComments}}}`,
      { id: Number(thread.replace(NEWEST, "")), page }, 60, ctx,
    );
    const list: any[] = Page.threadComments;
    // The site can't sort them, but few have more than one page.
    if (!isNewest) list.sort((a, b) => b.likeCount - a.likeCount);
    return { comments: list.flatMap((c) => spoken(c)), cursor: Page.pageInfo.hasNextPage ? String(page + 1) : null };
  },
};
export default plugin;
