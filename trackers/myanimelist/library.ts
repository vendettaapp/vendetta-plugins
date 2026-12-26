import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, invertStatuses, toWholeNumber } from "../../shared/library";
import { nullIfNotFound } from "../../shared/errors";
import { API, ITEM_FIELDS, STATUS_NAMES, TYPE_NAMES, isComic } from "./api";
import { toSeriesItem } from "./mapping";

const TRACKING_STATUSES: Record<string, V.TrackingStatus> = {
  reading: "reading", completed: "completed", on_hold: "onHold", dropped: "dropped", plan_to_read: "planned",
};
/** The site has no status for rereading: these entries are "reading" and have `is_rereading` set. */
const SITE_STATUSES: Partial<Record<V.TrackingStatus, string>> = { ...invertStatuses(TRACKING_STATUSES), rereading: "reading" };
const PRIORITIES = ["low", "medium", "high"] as const;

const ENTRY_FIELDS = "status,score,num_volumes_read,num_chapters_read,is_rereading,start_date,finish_date,priority,num_times_reread,comments,updated_at";
const PAGE_SIZE = 500;

const toTracking = (entry: any): V.Tracking => ({
  status: entry.is_rereading ? "rereading" : TRACKING_STATUSES[entry.status] ?? "planned",
  chapter: formatNumber(entry.num_chapters_read), volume: formatNumber(entry.num_volumes_read), score: entry.score || null,
  startedAt: entry.start_date ?? null, finishedAt: entry.finish_date ?? null, rereads: entry.num_times_reread || null, note: entry.comments || null,
  // Every entry has a priority on the site, which is low by default.
  priority: PRIORITIES[entry.priority ?? 0] ?? "low",
});

// The app adds the login to all requests below.
export async function account(ctx: V.Context): Promise<V.Account> {
  const user = await ctx.http.json(`${API}/users/@me`);
  return { id: String(user.id), name: user.name, avatar: user.picture || undefined };
}
const entryUrl = (id: string) => `${API}/manga/${encodeURIComponent(id)}/my_list_status`;
const updateEntry = async (id: string, fields: Record<string, string | number | boolean>, ctx: V.Context): Promise<any> => {
  const body = Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return JSON.parse((await ctx.http.request(entryUrl(id), { method: "PATCH", headers: { "content-type": "application/x-www-form-urlencoded" }, body })).body);
};

export const library = {
  async list(cursor, ctx) {
    const offset = Number(cursor ?? 0);
    const response = await ctx.http.json(
      `${API}/users/@me/mangalist`,
      { query: { fields: `list_status{${ENTRY_FIELDS}},${ITEM_FIELDS},num_chapters`, limit: PAGE_SIZE, offset, nsfw: true } },
    );
    return {
      entries: response.data.filter((e: any) => isComic(e.node)).map(({ node: m, list_status: s }: any): V.LibraryEntry => ({
        item: toSeriesItem(
          m,
          { chapter: formatNumber(m.num_chapters) ?? undefined, facets: { Type: TYPE_NAMES[m.media_type]!, Publication: STATUS_NAMES[m.status] ?? "Unknown" } },
        ),
        tracking: toTracking(s), updatedAt: s.updated_at ?? undefined,
      })),
      cursor: response.paging?.next ? String(offset + PAGE_SIZE) : null,
    };
  },
  async get(id, ctx) {
    // The query is part of the path, so that the address matches `attachTo` in the manifest and the app adds the login.
    const { my_list_status: status } = await ctx.http.json(`${API}/manga/${encodeURIComponent(id)}?fields=my_list_status{${ENTRY_FIELDS}}`);
    return status ? toTracking(status) : null;
  },
  async save(id, wanted, current, ctx) {
    // Omitted fields keep their value. MyAnimeList only counts whole chapters.
    const { status, chapter, volume, score } = diffProgress(wanted, current);
    const { startedAt, finishedAt, rereads, note, priority } = diffDetails(wanted, current);
    const fields = Object.fromEntries(Object.entries({
      status: status && SITE_STATUSES[status], is_rereading: status && status === "rereading",
      num_chapters_read: toWholeNumber(chapter), num_volumes_read: toWholeNumber(volume), score: score === undefined ? undefined : Math.round(score ?? 0),
      start_date: startedAt === null ? "" : startedAt, finish_date: finishedAt === null ? "" : finishedAt,
      num_times_reread: toWholeNumber(rereads), comments: note === null ? "" : note, priority: priority === undefined ? undefined : Math.max(0, PRIORITIES.indexOf(priority ?? "low")),
    }).filter((f): f is [string, string | number | boolean] => f[1] !== undefined));
    if (!Object.keys(fields).length) return;
    const saved = await updateEntry(id, fields, ctx);
    // The site may change the status or the reread count itself, for example when the last chapter is reached.
    const corrections: typeof fields = {};
    if (toTracking(saved).status !== wanted.status) Object.assign(
      corrections, { status: SITE_STATUSES[wanted.status]!, is_rereading: wanted.status === "rereading" },
    );
    if (fields.num_times_reread !== undefined && saved.num_times_reread !== fields.num_times_reread) corrections.num_times_reread = fields.num_times_reread;
    if (Object.keys(corrections).length) await updateEntry(id, corrections, ctx);
  },
  async remove(id, ctx) {
    await nullIfNotFound(ctx.http.request(entryUrl(id), { method: "DELETE" }));
  },
} satisfies V.Plugin["library"];
