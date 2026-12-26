import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { nullIfNotFound, withFallback } from "../../shared/errors";
import { DAY } from "../../shared/time";
import { PUBLICATION, TYPE_NAMES, STATUSES, TRANSLATION_STATUSES, fetchComic } from "./api";
import { coverUrl, typeLabel, titleFields, displayTitle } from "./mapping";

const LIBRARY_API = `${API}/integrations/v1`;
const entryUrl = (id: string) => `${LIBRARY_API}/me/library/${encodeURIComponent(id)}`;
/** The site's status numbers start at 1. */
export const TRACKING_STATUSES: V.TrackingStatus[] = ["reading", "completed", "onHold", "dropped", "planned"];

function toTracking(entry: any): V.Tracking {
  return {
    status: TRACKING_STATUSES[entry.status - 1] ?? "reading",
    chapter: entry.progress?.number ?? null,
    volume: entry.progress?.volume ?? null,
    score: entry.rating === null || entry.rating === undefined ? null : Number(entry.rating),
  };
}

/** For some series, the library has no cover or one without a file name, although the series itself has one. */
async function libraryCover(entry: any, ctx: V.Context): Promise<string | undefined> {
  if (entry.cover_url && !entry.cover_url.endsWith("/-s.jpg")) return entry.cover_url;
  const response = await withFallback(fetchComic(entry.hid, ctx, DAY), null);
  return response?.comic && coverUrl(response.comic);
}

export async function account(ctx: V.Context): Promise<V.Account> {
  const me = await ctx.http.json(`${LIBRARY_API}/me`);
  return { id: me.id, name: me.username ?? "Comick user", avatar: me.avatar_url ?? undefined };
}

export const library: NonNullable<V.Plugin["library"]> = {
  async list(cursor, ctx) {
    const response = await ctx.http.json(`${LIBRARY_API}/me/library`, { query: { media_type: "manga", limit: 100, cursor } });
    return {
      entries: await Promise.all(response.data.map(async (e: any): Promise<V.LibraryEntry> => ({
        item: {
          id: e.hid,
          title: displayTitle({ ...e, md_titles: e.titles }),
          otherTitles: [...new Set<string>([e.title, ...(e.titles ?? []).map((t: any) => t.title)].filter(Boolean))],
          cover: await libraryCover(e, ctx),
          subtitle: typeLabel(e),
          kind: TYPE_NAMES[e.country],
          status: PUBLICATION[e.publication_status],
          ...titleFields({ ...e, md_titles: e.titles }),
          chapter: e.last_released_number ?? undefined,
          updatedAt: e.last_released_at ?? undefined,
          facets: {
            Type: TYPE_NAMES[e.country] ?? "Other",
            Publication: STATUSES[e.publication_status] || "Unknown",
            Translation: TRANSLATION_STATUSES[e.translation_completed ? "completed" : e.translation_status] ?? "Unknown",
          },
        },
        tracking: toTracking(e),
        updatedAt: e.updated_at,
        readAt: e.progressed_at ?? undefined,
        addedAt: e.followed_at ?? undefined,
      }))),
      cursor: response.next_cursor,
    };
  },
  async get(id, ctx) {
    const response = await nullIfNotFound(ctx.http.json(entryUrl(id)));
    return response && toTracking(response.data);
  },
  save(id, wanted, current, ctx) {
    // Only a new entry requires a status. Omitted fields keep their value.
    const body: Record<string, unknown> = {};
    const previous = current ?? { status: null, chapter: null, volume: null, score: null };
    if (wanted.status !== previous.status) body.status = TRACKING_STATUSES.indexOf(wanted.status) + 1;
    if (wanted.chapter !== previous.chapter || wanted.volume !== previous.volume)
      body.progress = wanted.chapter ? { number: wanted.chapter, volume: wanted.volume || null } : null;
    if (wanted.score !== previous.score) body.rating = wanted.score ?? null;
    return ctx.http.request(entryUrl(id), {
      method: current ? "PATCH" : "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  },
  remove: (id, ctx) => ctx.http.request(entryUrl(id), { method: "DELETE" }),
};
