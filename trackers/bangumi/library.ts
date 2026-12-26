import type * as V from "../../sdk/vendetta";
import { changes, details, label, whole } from "../../shared/library";
import { unlessMissing } from "../../shared/missing";
import { DAY, isoTime } from "../../shared/time";
import { API, get, signed } from "./api";
import { isComic, item, kind, status } from "./mapping";
import { say } from "./texts";

const TRACKING: Record<number, V.TrackingStatus> = { 1: "planned", 2: "completed", 3: "reading", 4: "onHold", 5: "dropped" };
const STATUS: Record<V.TrackingStatus, number> = { planned: 1, completed: 2, reading: 3, rereading: 3, onHold: 4, dropped: 5 };
const tracking = (c: any): V.Tracking => ({
  status: TRACKING[c.type] ?? "planned", chapter: label(c.ep_status), volume: label(c.vol_status), score: c.rate || null, note: c.comment || null, private: Boolean(c.private),
});

const me = (ctx: V.Context): Promise<any> => signed("me", ctx);

/** Lists don't say what is a novel, but readers' tags often do. */
function looksLike(s: any): "comic" | "novel" | undefined {
  const tags: string[] = (s.tags ?? []).map((t: any) => t.name);
  if (tags.some((t) => /漫画|漫畫|韩漫|国漫|コミック|マンガ/.test(t) && !/漫画改/.test(t))) return "comic";
  return tags.some((t) => /^(轻小说|小说|輕小說|日本轻小说|文学)$/.test(t)) ? "novel" : undefined;
}
/** What a list has about a series that has lost its page, or that this login may not see. */
const remains = (s: any) => ({ ...s, platform: looksLike(s) === "comic" ? "漫画" : undefined, series: true });

const LIBRARY_PAGE = 50;
export const library = {
  async list(cursor, ctx) {
    const t = say(ctx);
    // The cursor keeps whose list it is, so that isn't asked for again.
    const [offset, name] = cursor ? [Number(cursor.split(" ")[0]), cursor.slice(cursor.indexOf(" ") + 1)] : [0, (await me(ctx)).username as string];
    const found = await signed<any>(`users/${encodeURIComponent(name)}/collections`, ctx, { query: { subject_type: 1, limit: LIBRARY_PAGE, offset } });
    const entries = await Promise.all(found.data.filter((c: any) => c.subject && looksLike(c.subject) !== "novel").map(async (c: any): Promise<V.LibraryEntry | null> => {
      // Kept for long, so only the first time takes a while.
      const m = (await unlessMissing(get(`subjects/${c.subject_id}`, 30 * DAY, ctx))) ?? remains(c.subject);
      if (!isComic(m)) return null;
      const state = status(m);
      return {
        item: item(m, ctx, { chapter: label(c.subject.eps) ?? undefined, facets: { Type: kind(m, ctx), [t("status")]: t(state ?? "unknown") } }),
        tracking: tracking(c),
        updatedAt: isoTime(c.updated_at),
      };
    }));
    const next = offset + LIBRARY_PAGE;
    return { entries: entries.filter((e) => e !== null), cursor: next < found.total ? `${next} ${name}` : null };
  },
  async get(id, ctx) {
    const { username } = await me(ctx);
    const entry = await unlessMissing(signed<any>(`users/${encodeURIComponent(username)}/collections/${Number(id)}`, ctx));
    return entry && tracking(entry);
  },
  save(id, wanted, current, ctx) {
    // Left out ones keep their value. The site counts in whole chapters.
    const { status, chapter, volume, score } = changes(wanted, current);
    const { note, private: hidden } = details(wanted, current);
    const entry = { type: status && STATUS[status], ep_status: whole(chapter), vol_status: whole(volume), rate: score === undefined ? undefined : Math.round(score ?? 0), comment: note === null ? "" : note, private: hidden };
    return ctx.http.request(`${API}/users/-/collections/${Number(id)}`, {
      method: current ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entry),
    });
  },
  async remove(_id, ctx) {
    throw new Error(say(ctx)("cannotRemove"));
  },
} satisfies V.Plugin["library"];

export async function account(ctx: V.Context): Promise<V.Account> {
  const user = await me(ctx);
  return { id: String(user.id), name: user.nickname || user.username, avatar: user.avatar?.large ?? undefined };
}
