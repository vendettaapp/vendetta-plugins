import type * as V from "../../sdk/vendetta";
import { TRACKER_SITES } from "../../shared/links";
import { HOUR, toIsoTime } from "../../shared/time";
import { runCachedQuery } from "../../trackers/anilist/api";
import { reviewToMarkdown } from "../../trackers/anilist/mapping";
import { query } from "../../trackers/anilist/search";

const NEWEST_PREFIX = "newest/";
const IMAGE = /\bimg\d*%?\((https:[^)\s]+)\)|!\[[^\]]*\]\((https:[^)\s]+)\)/gi;

/** Parses "[Spoilers] Some Series - Chapter 45 Discussion" as 45. Users create the threads, so the format varies. */
export const parseChapterNumber = (title: string): number | undefined => {
  const number = /\bch(?:ap(?:ter)?)?s?\.?\s*#?\s*(\d+(?:\.\d+)?)/i.exec(title)?.[1];
  return number === undefined ? undefined : Number(number);
};

/** A comment followed by its replies. */
const toComments = (c: any, depth = 0): V.Comment[] => {
  const images = [...(c.comment ?? "").matchAll(IMAGE)].map((m) => ({ url: (m[1] ?? m[2])! }));
  const body = reviewToMarkdown(c.comment ?? "");
  const comment: V.Comment = {
    author: c.user?.name ?? "Someone", avatar: c.user?.avatar?.medium ?? undefined, text: body, images, createdAt: toIsoTime(c.createdAt),
    likes: c.likeCount, depth,
  };
  return [...(body || images.length ? [comment] : []), ...(c.childComments ?? []).flatMap((a: any) => toComments(a, depth + 1))];
};

const plugin: V.CommentsPlugin = {
  search: async (searchText, ctx) => (await query(searchText, {}, null, ctx)).items,

  async links(series, ctx) {
    const { Media: m } = await runCachedQuery("query($id:Int){Media(id:$id){idMal externalLinks{url}}}", { id: Number(series) }, HOUR, ctx);
    return [...(m.idMal ? [TRACKER_SITES.my_anime_list[1](String(m.idMal))] : []), ...(m.externalLinks ?? []).map((l: any) => l.url)];
  },

  async thread(series, chapter, ctx) {
    if (!chapter?.number) return null;
    const { Page } = await runCachedQuery(
      "query($id:Int,$search:String){Page(perPage:50){threads(mediaCategoryId:$id,search:$search,sort:SEARCH_MATCH){id title replyCount siteUrl}}}",
      { id: Number(series), search: `chapter ${chapter.number}` }, HOUR, ctx,
    );
    const matching: any[] = Page.threads.filter((t: any) => parseChapterNumber(t.title) === Number(chapter.number));
    // Some chapters have two threads, one of which stays empty.
    const match = matching.sort((a, b) => b.replyCount - a.replyCount)[0];
    return match ? { id: String(match.id), newest: NEWEST_PREFIX + match.id, url: match.siteUrl, count: match.replyCount } : null;
  },

  async comments(thread, cursor, ctx) {
    const page = Number(cursor ?? 1);
    const isNewest = thread.startsWith(NEWEST_PREFIX);
    const { Page } = await runCachedQuery(
      `query($id:Int,$page:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} threadComments(threadId:$id,sort:${isNewest ? "ID_DESC" : "ID"}){comment likeCount createdAt user{name avatar{medium}} childComments}}}`,
      { id: Number(thread.replace(NEWEST_PREFIX, "")), page }, 60, ctx,
    );
    const list: any[] = Page.threadComments;
    // The API can't sort comments, but few threads have more than one page.
    if (!isNewest) list.sort((a, b) => b.likeCount - a.likeCount);
    return { comments: list.flatMap((c) => toComments(c)), cursor: Page.pageInfo.hasNextPage ? String(page + 1) : null };
  },
};
export default plugin;
