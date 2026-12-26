import type * as V from "../../sdk/vendetta";
import { changes, details, label, whole, wholeDate } from "../../shared/library";
import { unlessMissing } from "../../shared/missing";
import { isoTime } from "../../shared/time";
import { API, TYPES, next, post } from "./api";
import { item, status, typeOf } from "./mapping";
import { t } from "./texts";

const TRACKING: Record<string, V.TrackingStatus> = { reading: "reading", completed: "completed", on_hold: "onHold", dropped: "dropped", planned: "planned" };
/** Reading again is only a number on Hikka. */
const STATUS: Record<V.TrackingStatus, string> = { reading: "reading", rereading: "reading", completed: "completed", onHold: "on_hold", dropped: "dropped", planned: "planned" };

const tracking = (e: any): V.Tracking => ({
  status: TRACKING[e.status] ?? "planned",
  chapter: label(e.chapters),
  volume: label(e.volumes),
  score: e.score || null,
  startedAt: isoTime(e.start_date)?.slice(0, 10) ?? null,
  finishedAt: isoTime(e.end_date)?.slice(0, 10) ?? null,
  rereads: e.rereads || null,
  note: e.note || null,
});

export async function account(ctx: V.Context): Promise<V.Account> {
  const user = await ctx.http.json(`${API}/user/me`);
  return { id: user.reference, name: user.username, avatar: user.avatar ?? undefined };
}

const address = (id: string) => `${API}/read/manga/${encodeURIComponent(id)}`;
const entryOf = (id: string, ctx: V.Context): Promise<any> => unlessMissing(ctx.http.json(address(id)));

export const library = {
  async list(cursor, ctx) {
    // The cursor keeps whose list it is, so that isn't asked for again.
    const [page, user] = cursor ? [Number(cursor.split(" ")[0]), cursor.slice(cursor.indexOf(" ") + 1)] : [1, (await account(ctx)).name];
    const found = await post(`/read/manga/${encodeURIComponent(user)}/list?page=${page}&size=100`, { media_type: TYPES, sort: ["read_created:asc"] }, ctx);
    const following = next(found);
    return {
      entries: found.list.filter((e: any) => TYPES.includes(e.content?.media_type)).map((e: any): V.LibraryEntry => ({
        item: item(e.content, ctx, {
          chapter: label(e.content.chapters) ?? undefined,
          // The app itself looks for one called "Type".
          facets: { Type: typeOf(e.content, ctx), [t("status", ctx)]: status(e.content, ctx) || t("unknown", ctx) },
        }),
        tracking: tracking(e),
        updatedAt: isoTime(e.updated),
        addedAt: isoTime(e.created),
      })),
      cursor: following && `${following} ${user}`,
    };
  },
  async get(id, ctx) {
    const entry = await entryOf(id, ctx);
    return entry && tracking(entry);
  },
  async save(id, wanted, current, ctx) {
    // Saving replaces the whole entry, so notes, dates and the rest have to go along. Hikka counts in whole chapters.
    const e = (await entryOf(id, ctx)) ?? {};
    const { status, chapter, volume, score } = changes(wanted, current);
    const { startedAt, finishedAt, rereads, note } = details(wanted, current);
    // It answers with seconds, and takes both those and a date with a time.
    const time = (day: string | null | undefined, now?: number | null) => (day ? `${day}T00:00:00Z` : day === null ? null : now ?? null);
    const body = {
      note: note === undefined ? e.note ?? null : note, rereads: whole(rereads) ?? e.rereads ?? 0,
      start_date: time(wholeDate(startedAt), e.start_date), end_date: time(wholeDate(finishedAt), e.end_date),
      status: status || !e.status ? STATUS[wanted.status] : e.status, chapters: whole(chapter) ?? e.chapters ?? 0, volumes: whole(volume) ?? e.volumes ?? 0,
      score: score === undefined ? e.score ?? 0 : Math.round(score ?? 0),
    };
    return ctx.http.json(address(id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  },
  async remove(id, ctx) {
    await unlessMissing(ctx.http.request(address(id), { method: "DELETE" }));
  },
} satisfies V.Plugin["library"];
