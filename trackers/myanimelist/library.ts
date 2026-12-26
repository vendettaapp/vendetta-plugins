import type * as V from "../../sdk/vendetta";
import { changes, details, label, reversed, whole } from "../../shared/library";
import { unlessMissing } from "../../shared/missing";
import { API, ITEM, STATUSES, TYPES, isComic } from "./api";
import { item } from "./mapping";

const TRACKING: Record<string, V.TrackingStatus> = { reading: "reading", completed: "completed", on_hold: "onHold", dropped: "dropped", plan_to_read: "planned" };
/** Something that is read again is being read, with a mark of its own. */
const STATUS: Partial<Record<V.TrackingStatus, string>> = { ...reversed(TRACKING), rereading: "reading" };
const PRIORITIES = ["low", "medium", "high"] as const;

const FIELDS = "status,score,num_volumes_read,num_chapters_read,is_rereading,start_date,finish_date,priority,num_times_reread,comments,updated_at";
const PER_PAGE = 500;

const tracking = (s: any): V.Tracking => ({
  status: s.is_rereading ? "rereading" : TRACKING[s.status] ?? "planned",
  chapter: label(s.num_chapters_read), volume: label(s.num_volumes_read), score: s.score || null,
  startedAt: s.start_date ?? null, finishedAt: s.finish_date ?? null, rereads: s.num_times_reread || null, note: s.comments || null,
  // Everything has one on the site, which starts out as low.
  priority: PRIORITIES[s.priority ?? 0] ?? "low",
});

/** The app adds the login to everything below. */
export async function account(ctx: V.Context): Promise<V.Account> {
  const me = await ctx.http.json(`${API}/users/@me`);
  return { id: String(me.id), name: me.name, avatar: me.picture || undefined };
}
const own = (id: string) => `${API}/manga/${encodeURIComponent(id)}/my_list_status`;
const change = async (id: string, fields: Record<string, string | number | boolean>, ctx: V.Context): Promise<any> => {
  const body = Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return JSON.parse((await ctx.http.request(own(id), { method: "PATCH", headers: { "content-type": "application/x-www-form-urlencoded" }, body })).body);
};

export const library = {
  async list(cursor, ctx) {
    const offset = Number(cursor ?? 0);
    const found = await ctx.http.json(`${API}/users/@me/mangalist`, { query: { fields: `list_status{${FIELDS}},${ITEM},num_chapters`, limit: PER_PAGE, offset, nsfw: true } });
    return {
      entries: found.data.filter((e: any) => isComic(e.node)).map(({ node: m, list_status: s }: any): V.LibraryEntry => ({
        item: item(m, { chapter: label(m.num_chapters) ?? undefined, facets: { Type: TYPES[m.media_type]!, Publication: STATUSES[m.status] ?? "Unknown" } }),
        tracking: tracking(s), updatedAt: s.updated_at ?? undefined,
      })),
      cursor: found.paging?.next ? String(offset + PER_PAGE) : null,
    };
  },
  async get(id, ctx) {
    // Written into the address, because the login only goes to this one and not to what everybody can read.
    const { my_list_status: status } = await ctx.http.json(`${API}/manga/${encodeURIComponent(id)}?fields=my_list_status{${FIELDS}}`);
    return status ? tracking(status) : null;
  },
  async save(id, wanted, current, ctx) {
    // Left out ones keep their value. The site counts in whole chapters.
    const { status, chapter, volume, score } = changes(wanted, current);
    const { startedAt, finishedAt, rereads, note, priority } = details(wanted, current);
    const fields = Object.fromEntries(Object.entries({
      status: status && STATUS[status], is_rereading: status && status === "rereading",
      num_chapters_read: whole(chapter), num_volumes_read: whole(volume), score: score === undefined ? undefined : Math.round(score ?? 0),
      start_date: startedAt === null ? "" : startedAt, finish_date: finishedAt === null ? "" : finishedAt,
      num_times_reread: whole(rereads), comments: note === null ? "" : note, priority: priority === undefined ? undefined : Math.max(0, PRIORITIES.indexOf(priority ?? "low")),
    }).filter((f): f is [string, string | number | boolean] => f[1] !== undefined));
    if (!Object.keys(fields).length) return;
    const saved = await change(id, fields, ctx);
    // The site may choose or count on its own, such as when the last chapter is reached.
    const again: typeof fields = {};
    if (tracking(saved).status !== wanted.status) Object.assign(again, { status: STATUS[wanted.status]!, is_rereading: wanted.status === "rereading" });
    if (fields.num_times_reread !== undefined && saved.num_times_reread !== fields.num_times_reread) again.num_times_reread = fields.num_times_reread;
    if (Object.keys(again).length) await change(id, again, ctx);
  },
  async remove(id, ctx) {
    await unlessMissing(ctx.http.request(own(id), { method: "DELETE" }));
  },
} satisfies V.Plugin["library"];
