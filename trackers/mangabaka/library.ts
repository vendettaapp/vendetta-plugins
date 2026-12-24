import type * as V from "../../sdk/vendetta";
import { changes, label, reversed } from "../../shared/library";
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

const tracking = (e: any): V.Tracking => ({
  status: TRACKING[e.state] ?? "planned",
  chapter: label(e.progress_chapter),
  volume: label(e.progress_volume),
  score: e.rating || null,
});

export async function account(ctx: V.Context): Promise<V.Account> {
  const { data } = await ctx.http.json(`${API}/v1/my/profile`);
  return { id: data.id, name: data.nickname ?? data.preferred_username ?? "MangaBaka reader", avatar: data.picture ?? undefined };
}

const entryUrl = (id: string) => `${API}/v1/my/library/${encodeURIComponent(id)}`;

export const library = {
  async list(cursor, ctx) {
    const page = Number(cursor ?? 1);
    const r = await ctx.http.json(`${API}/v2/my/library`, { query: { type_not: "novel", sort_by: "created_at_asc", limit: 100, page } });
    return {
      entries: r.data.map(({ entry, series: s }: any): V.LibraryEntry => ({
        item: item(s, ctx, {
          otherTitles: unique<string>((s.titles ?? []).map((t: any) => t.title)),
          chapter: label(s.total_chapters) ?? undefined,
          facets: { Type: TYPES[s.type] ?? "Other", Publication: STATUSES[s.status] ?? "Unknown" },
        }),
        tracking: tracking(entry),
        updatedAt: entry.updated_at ?? undefined,
        addedAt: entry.created_at ?? undefined,
      })),
      cursor: r.pagination.next ? String(page + 1) : null,
    };
  },
  async get(id, ctx) {
    const found = await unlessMissing(ctx.http.json(entryUrl(id)));
    return found && tracking(found.data);
  },
  save(id, wanted, current, ctx) {
    // Omitted fields keep their value.
    const { status, chapter, volume, score } = changes(wanted, current);
    const body = { state: status && STATE[status], progress_chapter: chapter, progress_volume: volume, rating: score && Math.round(score) };
    return ctx.http.request(entryUrl(id), {
      method: current ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  },
  remove: (id, ctx) => ctx.http.request(entryUrl(id), { method: "DELETE" }),
} satisfies V.Plugin["library"];
