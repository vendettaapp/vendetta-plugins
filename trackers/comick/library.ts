import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { unlessMissing } from "../../shared/missing";
import { ORIGINS, STATUSES, TRANSLATIONS } from "./api";
import { kind, named, title } from "./mapping";

const LIBRARY = `${API}/integrations/v1`;
const entryUrl = (id: string) => `${LIBRARY}/me/library/${encodeURIComponent(id)}`;
/** Comick numbers them from 1. */
export const TRACKING: V.TrackingStatus[] = ["reading", "completed", "onHold", "dropped", "planned"];

function tracking(entry: any): V.Tracking {
  return {
    status: TRACKING[entry.status - 1] ?? "reading",
    chapter: entry.progress?.number ?? null,
    volume: entry.progress?.volume ?? null,
    score: entry.rating === null || entry.rating === undefined ? null : Number(entry.rating),
  };
}

export async function account(ctx: V.Context): Promise<V.Account> {
  const me = await ctx.http.json(`${LIBRARY}/me`);
  return { id: me.id, name: me.username ?? "Comick reader", avatar: me.avatar_url ?? undefined };
}

export const library: NonNullable<V.Plugin["library"]> = {
  async list(cursor, ctx) {
    const r = await ctx.http.json(`${LIBRARY}/me/library`, { query: { media_type: "manga", limit: 100, cursor } });
    return {
      entries: r.data.map((e: any): V.LibraryEntry => ({
        item: {
          id: e.hid,
          title: title({ ...e, md_titles: e.titles }),
          otherTitles: [...new Set<string>([e.title, ...(e.titles ?? []).map((t: any) => t.title)].filter(Boolean))],
          cover: e.cover_url ?? undefined,
          subtitle: kind(e),
          ...named({ ...e, md_titles: e.titles }),
          chapter: e.last_released_number ?? undefined,
          updatedAt: e.last_released_at ?? undefined,
          facets: {
            Type: ORIGINS[e.country] ?? "Other",
            Publication: STATUSES[e.publication_status] || "Unknown",
            Translation: TRANSLATIONS[e.translation_completed ? "completed" : e.translation_status] ?? "Unknown",
          },
        },
        tracking: tracking(e),
        updatedAt: e.updated_at,
        readAt: e.progressed_at ?? undefined,
        addedAt: e.followed_at ?? undefined,
      })),
      cursor: r.next_cursor,
    };
  },
  async get(id, ctx) {
    const found = await unlessMissing(ctx.http.json(entryUrl(id)));
    return found && tracking(found.data);
  },
  save(id, wanted, current, ctx) {
    // Everything is optional except the status of a new entry, and omitted fields keep their value.
    const body: Record<string, unknown> = {};
    const before = current ?? { status: null, chapter: null, volume: null, score: null };
    if (wanted.status !== before.status) body.status = TRACKING.indexOf(wanted.status) + 1;
    if (wanted.chapter !== before.chapter || wanted.volume !== before.volume)
      body.progress = wanted.chapter ? { number: wanted.chapter, volume: wanted.volume || null } : null;
    if (wanted.score !== before.score) body.rating = wanted.score ?? null;
    return ctx.http.request(entryUrl(id), {
      method: current ? "PATCH" : "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  },
  remove: (id, ctx) => ctx.http.request(entryUrl(id), { method: "DELETE" }),
};
