import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, parseNumber, toWholeNumber } from "../../shared/library";
import { nullIfNotFound } from "../../shared/errors";
import { htmlToMarkdown, unique } from "../../shared/text";
import { DAY } from "../../shared/time";
import { API, OTHER_TYPES, PAGE_SIZE, isNovel, postJson, fetchSeries, sendJson } from "./api";
import { withoutLanguage } from "./description";
import { STATUSES, toSeriesItem, parsePublication, toTime } from "./mapping";

/** The ids of the default lists. */
const DEFAULT_LISTS: V.TrackingStatus[] = ["reading", "planned", "completed", "dropped", "onHold"];
const STATUS_BY_TYPE: Record<string, V.TrackingStatus> = { read: "reading", wish: "planned", complete: "completed", unfinished: "dropped", hold: "onHold" };
const defaultListId = (status: V.TrackingStatus) => Math.max(0, DEFAULT_LISTS.indexOf(status));

/** A list of the user. Custom lists have one of the five default types. */
interface UserList { list_id: number; title: string; type: string; custom?: boolean }
/** Custom lists that were created after the cached response of the site. */
const createdLists = new Map<number, UserList>();
const fetchLists = async (ctx: V.Context): Promise<UserList[]> => {
  const siteLists: UserList[] = await ctx.memo("lists", 300, () => ctx.http.json(`${API}/lists`));
  return [...siteLists, ...[...createdLists.values()].filter((l) => !siteLists.some((k) => k.list_id === l.list_id))];
};
/** The title of the custom list with this id. Default lists are statuses in the app. */
const customListNames = (id: number, lists: UserList[]) => lists.filter((l) => l.custom && l.list_id === id).map((l) => l.title);
/** Returns the id of a custom list, and creates the list if it doesn't exist. */
async function findOrCreateList(title: string, status: V.TrackingStatus, ctx: V.Context): Promise<number> {
  const findCustom = (lists: UserList[]) => lists.find((l) => l.custom && l.title === title);
  const existing = findCustom(await fetchLists(ctx));
  if (existing) return existing.list_id;
  await sendJson("POST", "/lists", { title, type: Object.keys(STATUS_BY_TYPE).find((k) => STATUS_BY_TYPE[k] === status) ?? "read" }, ctx);
  const created = findCustom(await ctx.http.json(`${API}/lists`));
  if (!created) throw new Error(`MangaUpdates couldn't create the list ${title}`);
  createdLists.set(created.list_id, created);
  return created.list_id;
}
const toStatus = (listId: number, type?: string): V.TrackingStatus => STATUS_BY_TYPE[type ?? ""] ?? DEFAULT_LISTS[listId] ?? "reading";

const fetchEntry = (id: string, ctx: V.Context): Promise<any> => nullIfNotFound(ctx.http.json(`${API}/lists/series/${encodeURIComponent(id)}`));
/** The address of the user's rating. The query makes it match `attachTo` in the manifest, so that the app adds the login. */
const ratingPath = (id: string) => `/series/${encodeURIComponent(id)}/rating?own`;

/** The list id of recently loaded series, which saves a request when an entry is saved. */
const listIds = new Map<string, number>();

export async function account(ctx: V.Context): Promise<V.Account> {
  const user = await ctx.http.json(`${API}/account/profile`);
  return { id: String(user.user_id), name: user.username, avatar: user.avatar?.url || undefined };
}

export const library = {
  async list(cursor, ctx) {
    // The cursor contains the page and the remaining lists.
    const lists = await fetchLists(ctx);
    const [page, remainingLists] = cursor ? [Number(cursor.split(" ")[0]), cursor.split(" ")[1]!.split(",").map(Number)] : [1, lists.map((l) => l.list_id)];
    const id = remainingLists[0];
    if (id === undefined) return { entries: [], cursor: null };
    const response = await postJson(`/lists/${id}/search`, { page, perpage: PAGE_SIZE }, ctx);
    const entries = await Promise.all(response.results.map(async (r: any): Promise<V.LibraryEntry | undefined> => {
      const e = r.record ?? r;
      const seriesId: number = e.series?.id ?? e.series_id;
      if (isNovel(e.series?.title ?? e.series_title)) return undefined;
      // Some entries don't contain the type of the series.
      const series = r.metadata?.series?.type ? r.metadata.series : await nullIfNotFound(fetchSeries(seriesId, ctx, id === 0 ? DAY / 2 : 7 * DAY));
      if (!series || OTHER_TYPES.includes(series.type)) return undefined;
      const status = e.status ?? e;
      return {
        item: toSeriesItem({ ...series, series_id: seriesId }, {
          otherTitles: series.associated ? unique<string>(series.associated.map((a: any) => withoutLanguage(htmlToMarkdown(a.title)))) : undefined,
          chapter: formatNumber(r.metadata?.series?.latest_chapter ?? series.latest_chapter) ?? undefined,
          status: parsePublication(series.status),
          facets: { Type: series.type, ...(series.status ? { Publication: STATUSES[parsePublication(series.status) ?? ""] ?? "Unknown" } : {}) },
        }),
        tracking: {
          status: toStatus(id, response.list?.type ?? e.list_type), chapter: formatNumber(status.chapter), volume: formatNumber(status.volume),
          score: r.metadata?.user_rating || null, lists: customListNames(id, lists),
        },
        addedAt: toTime(e.time_added),
      };
    }));
    const nextCursor = page * PAGE_SIZE < response.total_hits ? `${page + 1} ${remainingLists.join()}`
      : remainingLists.length > 1 ? `1 ${remainingLists.slice(1).join()}`
      : null;
    return { entries: entries.filter((e) => e !== undefined), cursor: nextCursor };
  },
  async get(id, ctx) {
    const entry = await fetchEntry(id, ctx);
    if (!entry) return null;
    listIds.set(id, entry.list_id);
    const rating = await nullIfNotFound<any>(ctx.http.json(`${API}${ratingPath(id)}`));
    return {
      status: toStatus(entry.list_id, entry.list_type), chapter: formatNumber(entry.status?.chapter), volume: formatNumber(entry.status?.volume), score: rating?.rating || null,
      lists: customListNames(entry.list_id, await fetchLists(ctx)),
    };
  },
  async save(id, wanted, current, ctx) {
    const { status: newStatus, chapter, volume, score } = diffProgress(wanted, current);
    // A series can only be on one list, whose type is the status.
    const newLists = diffDetails(wanted, current).lists;
    if (!current || newStatus || newLists || chapter !== undefined || volume !== undefined) {
      // MangaUpdates only counts whole chapters, and both numbers are always required.
      const status = { chapter: toWholeNumber(chapter) ?? parseNumber(current?.chapter), volume: toWholeNumber(volume) ?? parseNumber(current?.volume) };
      // The series stays on its custom list unless the status changes.
      const listId = newLists ? newLists.length ? await findOrCreateList(newLists.at(-1)!, wanted.status, ctx) : undefined
        : current && !newStatus ? listIds.get(id) ?? (await fetchEntry(id, ctx))?.list_id
        : undefined;
      // The list and the progress are sent in one request, because the API allows one change every five seconds.
      const entry = { series: { id: Number(id) }, list_id: listId ?? defaultListId(wanted.status), status };
      if (current) listIds.delete(id);
      await sendJson("POST", current ? "/lists/series/update" : "/lists/series", [entry], ctx);
    }
    if (score) await sendJson("PUT", ratingPath(id), { rating: score }, ctx);
    else if (score === null) await sendJson("DELETE", ratingPath(id), undefined, ctx);
  },
  async remove(id, ctx) {
    if (await fetchEntry(id, ctx)) await sendJson("POST", "/lists/series/delete", [Number(id)], ctx);
  },
  lists: async (ctx) => (await fetchLists(ctx)).filter((l) => l.custom).map((l) => l.title),
} satisfies V.Plugin["library"];
