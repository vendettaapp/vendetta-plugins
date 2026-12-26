import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, toWholeNumber } from "../../shared/library";
import { nullIfNotFound } from "../../shared/errors";
import { DAY, toIsoTime } from "../../shared/time";
import { API, fetchJson, fetchAsUser } from "./api";
import { isComic, toSeriesItem, typeName, publicationTag } from "./mapping";
import { translator } from "./texts";

const TRACKING_STATUSES: Record<number, V.TrackingStatus> = { 1: "planned", 2: "completed", 3: "reading", 4: "onHold", 5: "dropped" };
const SITE_STATUSES: Record<V.TrackingStatus, number> = { planned: 1, completed: 2, reading: 3, rereading: 3, onHold: 4, dropped: 5 };
const toTracking = (c: any): V.Tracking => ({
  status: TRACKING_STATUSES[c.type] ?? "planned", chapter: formatNumber(c.ep_status), volume: formatNumber(c.vol_status), score: c.rate || null, note: c.comment || null, private: Boolean(c.private),
});

const fetchUser = (ctx: V.Context): Promise<any> => fetchAsUser("me", ctx);

/** Guesses the format from user tags, because library entries don't contain it. */
function guessFormat(s: any): "comic" | "novel" | undefined {
  const tags: string[] = (s.tags ?? []).map((t: any) => t.name);
  if (tags.some((t) => /漫画|漫畫|韩漫|国漫|コミック|マンガ/.test(t) && !/漫画改/.test(t))) return "comic";
  return tags.some((t) => /^(轻小说|小说|輕小說|日本轻小说|文学)$/.test(t)) ? "novel" : undefined;
}
/** Stands in for a series that was deleted or that this account may not see. */
const toPlaceholder = (s: any) => ({ ...s, platform: guessFormat(s) === "comic" ? "漫画" : undefined, series: true });

const LIBRARY_PAGE_SIZE = 50;
export const library = {
  async list(cursor, ctx) {
    const translate = translator(ctx);
    // The cursor contains the user name, so that it is only fetched once.
    const [offset, username] = cursor ? [Number(cursor.split(" ")[0]), cursor.slice(cursor.indexOf(" ") + 1)] : [0, (await fetchUser(ctx)).username as string];
    const collections = await fetchAsUser<any>(
      `users/${encodeURIComponent(username)}/collections`, ctx, { query: { subject_type: 1, limit: LIBRARY_PAGE_SIZE, offset } },
    );
    const entries = await Promise.all(collections.data.filter((c: any) => c.subject && guessFormat(c.subject) !== "novel").map(async (c: any): Promise<V.LibraryEntry | null> => {
      // Cached for 30 days, because each series needs its own request.
      const subject = (await nullIfNotFound(fetchJson(`subjects/${c.subject_id}`, 30 * DAY, ctx))) ?? toPlaceholder(c.subject);
      if (!isComic(subject)) return null;
      const publication = publicationTag(subject);
      return {
        item: toSeriesItem(
          subject, ctx,
          {
            chapter: formatNumber(c.subject.eps) ?? undefined,
            facets: { Type: typeName(subject, ctx), [translate("status")]: translate(publication ?? "unknown") },
          },
        ),
        tracking: toTracking(c),
        updatedAt: toIsoTime(c.updated_at),
      };
    }));
    const nextOffset = offset + LIBRARY_PAGE_SIZE;
    return { entries: entries.filter((e) => e !== null), cursor: nextOffset < collections.total ? `${nextOffset} ${username}` : null };
  },
  async get(id, ctx) {
    const { username } = await fetchUser(ctx);
    const entry = await nullIfNotFound(fetchAsUser<any>(`users/${encodeURIComponent(username)}/collections/${Number(id)}`, ctx));
    return entry && toTracking(entry);
  },
  save(id, wanted, current, ctx) {
    // Omitted fields keep their value. Bangumi only counts whole chapters.
    const { status, chapter, volume, score } = diffProgress(wanted, current);
    const { note, private: isPrivate } = diffDetails(wanted, current);
    const entry = {
      type: status && SITE_STATUSES[status], ep_status: toWholeNumber(chapter), vol_status: toWholeNumber(volume),
      rate: score === undefined ? undefined : Math.round(score ?? 0), comment: note === null ? "" : note, private: isPrivate,
    };
    return ctx.http.request(`${API}/users/-/collections/${Number(id)}`, {
      method: current ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entry),
    });
  },
  async remove(_id, ctx) {
    throw new Error(translator(ctx)("cannotRemove"));
  },
} satisfies V.Plugin["library"];

export async function account(ctx: V.Context): Promise<V.Account> {
  const user = await fetchUser(ctx);
  return { id: String(user.id), name: user.nickname || user.username, avatar: user.avatar?.large ?? undefined };
}
