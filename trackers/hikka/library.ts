import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, toWholeNumber, fullDateOnly } from "../../shared/library";
import { nullIfNotFound } from "../../shared/errors";
import { toIsoTime } from "../../shared/time";
import { API, SITE, TYPES, nextPage, postJson } from "./api";
import { toSeriesItem, statusName, typeName } from "./mapping";
import { translate } from "./texts";

const TRACKING_STATUSES: Record<string, V.TrackingStatus> = {
  reading: "reading", completed: "completed", on_hold: "onHold", dropped: "dropped", planned: "planned",
};
/** Hikka has no status for rereading, only a count. */
const SITE_STATUSES: Record<V.TrackingStatus, string> = {
  reading: "reading", rereading: "reading", completed: "completed", onHold: "on_hold", dropped: "dropped", planned: "planned",
};

const toTracking = (e: any): V.Tracking => ({
  status: TRACKING_STATUSES[e.status] ?? "planned",
  chapter: formatNumber(e.chapters),
  volume: formatNumber(e.volumes),
  score: e.score || null,
  startedAt: toIsoTime(e.start_date)?.slice(0, 10) ?? null,
  finishedAt: toIsoTime(e.end_date)?.slice(0, 10) ?? null,
  rereads: e.rereads || null,
  note: e.note || null,
});

export async function account(ctx: V.Context): Promise<V.Account> {
  const user = await ctx.http.json(`${API}/user/me`);
  return { id: user.reference, name: user.username, avatar: user.avatar ?? undefined };
}

const entryUrl = (id: string) => `${API}/read/manga/${encodeURIComponent(id)}`;
const fetchEntry = (id: string, ctx: V.Context): Promise<any> => nullIfNotFound(ctx.http.json(entryUrl(id)));

export const library = {
  async list(cursor, ctx) {
    // The cursor contains the user name, so that it is only fetched once.
    const [page, username] = cursor ? [Number(cursor.split(" ")[0]), cursor.slice(cursor.indexOf(" ") + 1)] : [1, (await account(ctx)).name];
    const response = await postJson(
      `/read/manga/${encodeURIComponent(username)}/list?page=${page}&size=100`, { media_type: TYPES, sort: ["read_created:asc"] }, ctx,
    );
    const nextCursor = nextPage(response);
    return {
      entries: response.list.filter((e: any) => TYPES.includes(e.content?.media_type)).map((e: any): V.LibraryEntry => ({
        item: toSeriesItem(e.content, ctx, {
          chapter: formatNumber(e.content.chapters) ?? undefined,
          // The app looks for a facet called "Type", so this name isn't translated.
          facets: { Type: typeName(e.content, ctx), [translate("status", ctx)]: statusName(e.content, ctx) || translate("unknown", ctx) },
        }),
        tracking: toTracking(e),
        updatedAt: toIsoTime(e.updated),
        addedAt: toIsoTime(e.created),
      })),
      cursor: nextCursor && `${nextCursor} ${username}`,
    };
  },
  async get(id, ctx) {
    const entry = await fetchEntry(id, ctx);
    return entry && toTracking(entry);
  },
  async save(id, wanted, current, ctx) {
    // Saving replaces the whole entry, so unchanged fields are sent as well. Hikka only counts whole chapters.
    const entry = (await fetchEntry(id, ctx)) ?? {};
    const { status, chapter, volume, score } = diffProgress(wanted, current);
    const { startedAt, finishedAt, rereads, note } = diffDetails(wanted, current);
    // Hikka returns dates in Unix seconds, and accepts both seconds and ISO dates with a time.
    const toDateTime = (date: string | null | undefined, existing?: number | null) => (date ? `${date}T00:00:00Z` : date === null ? null : existing ?? null);
    const body = {
      note: note === undefined ? entry.note ?? null : note, rereads: toWholeNumber(rereads) ?? entry.rereads ?? 0,
      start_date: toDateTime(fullDateOnly(startedAt), entry.start_date), end_date: toDateTime(fullDateOnly(finishedAt), entry.end_date),
      status: status || !entry.status ? SITE_STATUSES[wanted.status] : entry.status, chapters: toWholeNumber(chapter) ?? entry.chapters ?? 0, volumes: toWholeNumber(volume) ?? entry.volumes ?? 0,
      score: score === undefined ? entry.score ?? 0 : Math.round(score ?? 0),
    };
    return ctx.http.json(entryUrl(id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  },
  async remove(id, ctx) {
    await nullIfNotFound(ctx.http.request(entryUrl(id), { method: "DELETE" }));
  },
} satisfies V.Plugin["library"];

export const friends = async (id: string, ctx: V.Context): Promise<V.Friend[]> => {
  const { list } = await ctx.http.json(`${entryUrl(id)}/following?page=1&size=50`, { canWait: true });
  return list.filter((user: any) => user.read?.length).map((user: any): V.Friend => {
    const { status, chapter, score } = toTracking(user.read[0]);
    return { name: user.username ?? "", avatar: user.avatar ?? undefined, address: user.username ? `${SITE}/u/${encodeURIComponent(user.username)}` : undefined, tracking: { status, chapter, score } };
  });
};
