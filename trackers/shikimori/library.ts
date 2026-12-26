import type * as V from "../../sdk/vendetta";
import { changes, details, label, reversed, whole } from "../../shared/library";
import { isoTime } from "../../shared/time";
import { ITEM, SITE, askSigned, isComic } from "./api";
import { item, kind, status } from "./mapping";
import { say } from "./texts";

const TRACKING: Record<string, V.TrackingStatus> = {
  watching: "reading", rewatching: "rereading", completed: "completed", on_hold: "onHold", dropped: "dropped", planned: "planned",
};
const STATUS = reversed(TRACKING);

const RATE = "id status score chapters volumes rewatches text";
const tracking = (r: any): V.Tracking => ({
  status: TRACKING[r.status] ?? "planned", chapter: label(r.chapters), volume: label(r.volumes), score: r.score || null, rereads: r.rewatches || null, note: r.text || null,
});

const viewer = (user: any): any => {
  if (!user) throw new Error("Shikimori doesn't say who is signed in");
  return user;
};
export const account = async (ctx: V.Context): Promise<V.Account> => {
  const user = viewer((await askSigned("{currentUser{id nickname avatarUrl}}", ctx)).currentUser);
  return { id: user.id, name: user.nickname, avatar: user.avatarUrl ?? undefined };
};
/** The reader and their entry for a series. */
const own = async (id: string, ctx: V.Context) => {
  const found = await askSigned(`{currentUser{id} mangas(ids:"${Number(id)}",censored:false){userRate{${RATE}}}}`, ctx);
  return { user: viewer(found.currentUser).id, rate: found.mangas[0]?.userRate ?? null };
};
const change = (method: string, path: string, rate: Record<string, unknown> | undefined, ctx: V.Context) =>
  ctx.http.request(`${SITE}/api/v2/user_rates${path}`, { method, headers: { "content-type": "application/json" }, body: rate && JSON.stringify({ user_rate: rate }) });

export const library = {
  async list(cursor, ctx) {
    const t = say(ctx);
    const page = Number(cursor ?? 1);
    const found = await askSigned(
      `{currentUser{id} userRates(targetType:Manga,page:${page},limit:50,order:{field:id,order:asc}){${RATE} createdAt updatedAt manga{${ITEM}}}}`, ctx,
    );
    viewer(found.currentUser);
    return {
      entries: found.userRates.filter((r: any) => isComic(r.manga)).map((r: any): V.LibraryEntry => ({
        item: item(r.manga, ctx, {
          chapter: label(r.manga.chapters) ?? undefined,
          // The app itself looks for one called "Type".
          facets: { Type: kind(r.manga, ctx)!, [t("status")]: status(r.manga, ctx) ?? t("unknown") },
        }),
        tracking: tracking(r),
        updatedAt: isoTime(r.updatedAt),
        addedAt: isoTime(r.createdAt),
      })),
      cursor: found.userRates.length === 50 ? String(page + 1) : null,
    };
  },
  async get(id, ctx) {
    const { rate } = await own(id, ctx);
    return rate && tracking(rate);
  },
  async save(id, wanted, current, ctx) {
    // Left out ones keep their value. The site counts in whole chapters.
    const { status, chapter, volume, score } = changes(wanted, current);
    const { rereads, note } = details(wanted, current);
    const rate = {
      status: status && STATUS[status], chapters: whole(chapter), volumes: whole(volume), score: score === undefined ? undefined : Math.round(score ?? 0),
      rewatches: whole(rereads), text: note === null ? "" : note,
    };
    const before = await own(id, ctx);
    if (!before.rate) return change("POST", "", { user_id: before.user, target_id: Number(id), target_type: "Manga", ...rate }, ctx);
    const { body } = await change("PATCH", `/${before.rate.id}`, rate, ctx);
    // The site may count on its own too when something was read again.
    const counted = rate.rewatches === undefined || !body ? undefined : JSON.parse(body).rewatches;
    if (counted !== undefined && counted !== rate.rewatches) await change("PATCH", `/${before.rate.id}`, { rewatches: rate.rewatches }, ctx);
  },
  async remove(id, ctx) {
    const { rate } = await own(id, ctx);
    if (rate) await change("DELETE", `/${rate.id}`, undefined, ctx);
  },
} satisfies V.Plugin["library"];
