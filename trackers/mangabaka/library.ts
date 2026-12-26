import type * as V from "../../sdk/vendetta";
import { changes, details, label, reversed, whole, wholeDate } from "../../shared/library";
import { unlessMissing } from "../../shared/missing";
import { unique } from "../../shared/text";
import { API, STATUSES, TYPES } from "./api";
import { item } from "./mapping";

const TRACKING: Record<string, V.TrackingStatus> = {
  reading: "reading", rereading: "rereading", completed: "completed", paused: "onHold", dropped: "dropped", plan_to_read: "planned",
  // MangaBaka has one more state than the app. An entry keeps it until its status is changed here.
  considering: "planned",
};
const STATE = reversed(TRACKING);

const PRIORITIES: Record<number, V.Priority> = { 10: "low", 20: "medium", 30: "high" };
const PRIORITY = { low: 10, medium: 20, high: 30 };

const tracking = (e: any, lists: string[]): V.Tracking => ({
  status: TRACKING[e.state] ?? "planned",
  chapter: label(e.progress_chapter),
  volume: label(e.progress_volume),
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
  return { id: data.id, name: data.nickname ?? data.preferred_username ?? "MangaBaka reader", avatar: data.picture ?? undefined };
}

const LISTS = `${API}/v2/my/library/lists`;
const ownLists = async (ctx: V.Context): Promise<{ id: number; name: string }[]> => (await ctx.http.json(LISTS, { query: { limit: 100 } })).data;
const send = (method: string, url: string, body: unknown, ctx: V.Context) => ctx.http.request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const entryUrl = (id: string) => `${API}/v1/my/library/${encodeURIComponent(id)}`;

export const library = {
  async list(cursor, ctx) {
    const page = Number(cursor ?? 1);
    const r = await ctx.http.json(`${API}/v2/my/library`, { query: { type_not: "novel", sort_by: "created_at_asc", limit: 100, page } });
    return {
      entries: r.data.map(({ entry, series: s, lists }: any): V.LibraryEntry => ({
        item: item(s, ctx, {
          otherTitles: unique<string>((s.titles ?? []).map((t: any) => t.title)),
          chapter: label(s.total_chapters) ?? undefined,
          facets: { Type: TYPES[s.type] ?? "Other", Publication: STATUSES[s.status] ?? "Unknown" },
        }),
        tracking: tracking(entry, (lists ?? []).map((l: any) => l.name)),
        updatedAt: entry.updated_at ?? undefined,
        addedAt: entry.created_at ?? undefined,
      })),
      cursor: r.pagination.next ? String(page + 1) : null,
    };
  },
  async get(id, ctx) {
    const found = await unlessMissing(ctx.http.json(entryUrl(id)));
    if (!found) return null;
    // It only has their numbers.
    const own = (found.data.Entries ?? []).map((e: any) => e.library_list_id);
    return tracking(found.data, own.length ? (await ownLists(ctx)).filter((l) => own.includes(l.id)).map((l) => l.name) : []);
  },
  async save(id, wanted, current, ctx) {
    // Omitted fields keep their value.
    const { status, chapter, volume, score } = changes(wanted, current);
    const { startedAt, finishedAt, rereads, note, private: hidden, lists, priority } = details(wanted, current);
    const known = lists?.length ? await ownLists(ctx) : [];
    for (const name of lists ?? []) if (!known.some((l) => l.name === name)) {
      await send("POST", LISTS, { name }, ctx);
      known.push(...(await ownLists(ctx)).filter((l) => l.name === name));
    }
    const body = {
      state: status && STATE[status], progress_chapter: chapter, progress_volume: volume, rating: score && Math.round(score),
      start_date: wholeDate(startedAt), finish_date: wholeDate(finishedAt), number_of_rereads: whole(rereads), note, is_private: hidden,
      priority: priority === undefined ? undefined : PRIORITY[priority ?? "medium"], lists: lists && known.filter((l) => lists.includes(l.name)).map((l) => l.id),
    };
    await send(current ? "PATCH" : "POST", entryUrl(id), body, ctx);
  },
  lists: async (ctx) => (await ownLists(ctx)).map((l) => l.name),
  remove: (id, ctx) => ctx.http.request(entryUrl(id), { method: "DELETE" }),
} satisfies V.Plugin["library"];
