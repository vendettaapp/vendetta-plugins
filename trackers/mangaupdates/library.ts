import type * as V from "../../sdk/vendetta";
import { changes, label, number, whole } from "../../shared/library";
import { unlessMissing } from "../../shared/missing";
import { unhtml, unique } from "../../shared/text";
import { DAY } from "../../shared/time";
import { API, OTHER_TYPES, PAGE, isNovel, post, record, send } from "./api";
import { bareName } from "./description";
import { STATUSES, item, publication, time } from "./mapping";

/** The numbers of the lists that everyone has. */
const LISTS: V.TrackingStatus[] = ["reading", "planned", "completed", "dropped", "onHold"];
const NAMES: Record<string, V.TrackingStatus> = { read: "reading", wish: "planned", complete: "completed", unfinished: "dropped", hold: "onHold" };
const listOf = (status: V.TrackingStatus) => Math.max(0, LISTS.indexOf(status));

/** People can make lists of their own, each of one of the five kinds. */
const lists = (ctx: V.Context): Promise<{ list_id: number; type: string }[]> => ctx.memo("lists", 300, () => ctx.http.json(`${API}/lists`));
const statusOf = (list: number, type?: string): V.TrackingStatus => NAMES[type ?? ""] ?? LISTS[list] ?? "reading";

const entryOf = (id: string, ctx: V.Context): Promise<any> => unlessMissing(ctx.http.json(`${API}/lists/series/${encodeURIComponent(id)}`));
/** The end keeps it apart from what everyone may see: the app adds the login to it. */
const ratingOf = (id: string) => `/series/${encodeURIComponent(id)}/rating?own`;

/** On which list a series was when it was last asked for, so that saving needn't ask again. */
const known = new Map<string, number>();

export async function account(ctx: V.Context): Promise<V.Account> {
  const me = await ctx.http.json(`${API}/account/profile`);
  return { id: String(me.user_id), name: me.username, avatar: me.avatar?.url || undefined };
}

export const library = {
  async list(cursor, ctx) {
    // The cursor has the page, and the lists still to come.
    const [page, left] = cursor ? [Number(cursor.split(" ")[0]), cursor.split(" ")[1]!.split(",").map(Number)] : [1, (await lists(ctx)).map((l) => l.list_id)];
    const id = left[0];
    if (id === undefined) return { entries: [], cursor: null };
    const found = await post(`/lists/${id}/search`, { page, perpage: PAGE }, ctx);
    const entries = await Promise.all(found.results.map(async (r: any): Promise<V.LibraryEntry | undefined> => {
      const e = r.record ?? r;
      const series: number = e.series?.id ?? e.series_id;
      if (isNovel(e.series?.title ?? e.series_title)) return undefined;
      // The list may not say what kind of series it is.
      const s = r.metadata?.series?.type ? r.metadata.series : await unlessMissing(record(series, ctx, id === 0 ? DAY / 2 : 7 * DAY));
      if (!s || OTHER_TYPES.includes(s.type)) return undefined;
      const status = e.status ?? e;
      return {
        item: item({ ...s, series_id: series }, {
          otherTitles: s.associated ? unique<string>(s.associated.map((a: any) => bareName(unhtml(a.title)))) : undefined,
          chapter: label(r.metadata?.series?.latest_chapter ?? s.latest_chapter) ?? undefined,
          status: publication(s.status),
          facets: { Type: s.type, ...(s.status ? { Publication: STATUSES[publication(s.status) ?? ""] ?? "Unknown" } : {}) },
        }),
        tracking: { status: statusOf(id, found.list?.type ?? e.list_type), chapter: label(status.chapter), volume: label(status.volume), score: r.metadata?.user_rating || null },
        addedAt: time(e.time_added),
      };
    }));
    const rest = page * PAGE < found.total_hits ? `${page + 1} ${left.join()}` : left.length > 1 ? `1 ${left.slice(1).join()}` : null;
    return { entries: entries.filter((e) => e !== undefined), cursor: rest };
  },
  async get(id, ctx) {
    const entry = await entryOf(id, ctx);
    if (!entry) return null;
    known.set(id, entry.list_id);
    const rating = await unlessMissing<any>(ctx.http.json(`${API}${ratingOf(id)}`));
    return { status: statusOf(entry.list_id, entry.list_type), chapter: label(entry.status?.chapter), volume: label(entry.status?.volume), score: rating?.rating || null };
  },
  async save(id, wanted, current, ctx) {
    const { status: moved, chapter, volume, score } = changes(wanted, current);
    if (!current || moved || chapter !== undefined || volume !== undefined) {
      // MangaUpdates counts in whole numbers, and wants those that stay as well.
      const status = { chapter: whole(chapter) ?? number(current?.chapter), volume: whole(volume) ?? number(current?.volume) };
      // Someone's own list stays the same for as long as its kind does.
      const list = current && !moved ? known.get(id) ?? (await entryOf(id, ctx))?.list_id : undefined;
      // Both go at once: it takes one change in five seconds.
      const entry = { series: { id: Number(id) }, list_id: list ?? listOf(wanted.status), status };
      if (current) known.delete(id);
      await send("POST", current ? "/lists/series/update" : "/lists/series", [entry], ctx);
    }
    if (score) await send("PUT", ratingOf(id), { rating: score }, ctx);
    else if (score === null) await send("DELETE", ratingOf(id), undefined, ctx);
  },
  async remove(id, ctx) {
    if (await entryOf(id, ctx)) await send("POST", "/lists/series/delete", [Number(id)], ctx);
  },
} satisfies V.Plugin["library"];
