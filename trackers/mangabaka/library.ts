import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, invertStatuses, toWholeNumber, fullDateOnly } from "../../shared/library";
import { nullIfNotFound } from "../../shared/errors";
import { unique } from "../../shared/text";
import { API, STATUS_NAMES, TYPE_NAMES } from "./api";
import { toSeriesItem } from "./mapping";

const TRACKING_STATUSES: Record<string, V.TrackingStatus> = {
  reading: "reading", rereading: "rereading", completed: "completed", paused: "onHold", dropped: "dropped", plan_to_read: "planned",
  // The app has no status for "considering". An entry keeps it until the user changes the status in the app.
  considering: "planned",
};
const SITE_STATUSES = invertStatuses(TRACKING_STATUSES);

const PRIORITIES: Record<number, V.Priority> = { 10: "low", 20: "medium", 30: "high" };
const PRIORITY = { low: 10, medium: 20, high: 30 };

const toTracking = (e: any, lists: string[]): V.Tracking => ({
  status: TRACKING_STATUSES[e.state] ?? "planned",
  chapter: formatNumber(e.progress_chapter),
  volume: formatNumber(e.progress_volume),
  score: e.rating || null,
  startedAt: e.start_date?.slice(0, 10) ?? null,
  finishedAt: e.finish_date?.slice(0, 10) ?? null,
  rereads: e.number_of_rereads || null,
  note: e.note || null,
  private: Boolean(e.is_private),
  lists,
  priority: PRIORITIES[e.priority] ?? null,
});

export async function account(ctx: V.Context): Promise<V.Account> {
  const { data } = await ctx.http.json(`${API}/v1/my/profile`);
  return { id: data.id, name: data.nickname ?? data.preferred_username ?? "MangaBaka user", avatar: data.picture ?? undefined };
}

const LISTS_URL = `${API}/v2/my/library/lists`;
const fetchCustomLists = async (ctx: V.Context): Promise<{ id: number; name: string }[]> => (await ctx.http.json(LISTS_URL, { query: { limit: 100 } })).data;
const sendJson = (method: string, url: string, body: unknown, ctx: V.Context) =>
  ctx.http.request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const entryUrl = (id: string) => `${API}/v1/my/library/${encodeURIComponent(id)}`;

export const library = {
  async list(cursor, ctx) {
    const page = Number(cursor ?? 1);
    const response = await ctx.http.json(`${API}/v2/my/library`, { query: { type_not: "novel", sort_by: "created_at_asc", limit: 100, page } });
    return {
      entries: response.data.map(({ entry, series: s, lists }: any): V.LibraryEntry => ({
        item: toSeriesItem(s, ctx, {
          otherTitles: unique<string>((s.titles ?? []).map((t: any) => t.title)),
          chapter: formatNumber(s.total_chapters) ?? undefined,
          facets: { Type: TYPE_NAMES[s.type] ?? "Other", Publication: STATUS_NAMES[s.status] ?? "Unknown" },
        }),
        tracking: toTracking(entry, (lists ?? []).map((l: any) => l.name)),
        updatedAt: entry.updated_at ?? undefined,
        addedAt: entry.created_at ?? undefined,
      })),
      cursor: response.pagination.next ? String(page + 1) : null,
    };
  },
  async get(id, ctx) {
    const response = await nullIfNotFound(ctx.http.json(entryUrl(id)));
    if (!response) return null;
    // The response only contains the ids of the lists.
    const listIds = (response.data.Entries ?? []).map((e: any) => e.library_list_id);
    return toTracking(response.data, listIds.length ? (await fetchCustomLists(ctx)).filter((l) => listIds.includes(l.id)).map((l) => l.name) : []);
  },
  async save(id, wanted, current, ctx) {
    // Omitted fields keep their value.
    const { status, chapter, volume, score } = diffProgress(wanted, current);
    const { startedAt, finishedAt, rereads, note, private: isPrivate, lists, priority } = diffDetails(wanted, current);
    const existingLists = lists?.length ? await fetchCustomLists(ctx) : [];
    for (const name of lists ?? []) if (!existingLists.some((l) => l.name === name)) {
      await sendJson("POST", LISTS_URL, { name }, ctx);
      existingLists.push(...(await fetchCustomLists(ctx)).filter((l) => l.name === name));
    }
    const body = {
      state: status && SITE_STATUSES[status], progress_chapter: chapter, progress_volume: volume, rating: score && Math.round(score),
      start_date: fullDateOnly(startedAt), finish_date: fullDateOnly(finishedAt), number_of_rereads: toWholeNumber(rereads), note, is_private: isPrivate,
      priority: priority === undefined ? undefined : PRIORITY[priority ?? "medium"], lists: lists && existingLists.filter((l) => lists.includes(l.name)).map((l) => l.id),
    };
    await sendJson(current ? "PATCH" : "POST", entryUrl(id), body, ctx);
  },
  lists: async (ctx) => (await fetchCustomLists(ctx)).map((l) => l.name),
  remove: (id, ctx) => ctx.http.request(entryUrl(id), { method: "DELETE" }),
} satisfies V.Plugin["library"];
