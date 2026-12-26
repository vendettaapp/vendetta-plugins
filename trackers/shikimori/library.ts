import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, invertStatuses, toWholeNumber } from "../../shared/library";
import { toIsoTime } from "../../shared/time";
import { ITEM_FIELDS, SITE, runQueryAsUser, isComic } from "./api";
import { toSeriesItem, typeName, statusName } from "./mapping";
import { translator } from "./texts";

const TRACKING_STATUSES: Record<string, V.TrackingStatus> = {
  watching: "reading", rewatching: "rereading", completed: "completed", on_hold: "onHold", dropped: "dropped", planned: "planned",
};
const SITE_STATUSES = invertStatuses(TRACKING_STATUSES);

const RATE_FIELDS = "id status score chapters volumes rewatches text";
const toTracking = (rate: any): V.Tracking => ({
  status: TRACKING_STATUSES[rate.status] ?? "planned", chapter: formatNumber(rate.chapters), volume: formatNumber(rate.volumes), score: rate.score || null, rereads: rate.rewatches || null, note: rate.text || null,
});

const requireUser = (user: any): any => {
  if (!user) throw new Error("Shikimori didn't return the signed-in user");
  return user;
};
export const account = async (ctx: V.Context): Promise<V.Account> => {
  const user = requireUser((await runQueryAsUser("{currentUser{id nickname avatarUrl}}", ctx)).currentUser);
  return { id: user.id, name: user.nickname, avatar: user.avatarUrl ?? undefined };
};
/** Fetches the user's id and their entry for a series. */
const fetchUserRate = async (id: string, ctx: V.Context) => {
  const response = await runQueryAsUser(`{currentUser{id} mangas(ids:"${Number(id)}",censored:false){userRate{${RATE_FIELDS}}}}`, ctx);
  return { user: requireUser(response.currentUser).id, rate: response.mangas[0]?.userRate ?? null };
};
const sendRate = (method: string, path: string, rate: Record<string, unknown> | undefined, ctx: V.Context) =>
  ctx.http.request(
    `${SITE}/api/v2/user_rates${path}`,
    { method, headers: { "content-type": "application/json" }, body: rate && JSON.stringify({ user_rate: rate }) },
  );

export const library = {
  async list(cursor, ctx) {
    const translate = translator(ctx);
    const page = Number(cursor ?? 1);
    const response = await runQueryAsUser(
      `{currentUser{id} userRates(targetType:Manga,page:${page},limit:50,order:{field:id,order:asc}){${RATE_FIELDS} createdAt updatedAt manga{${ITEM_FIELDS}}}}`, ctx,
    );
    requireUser(response.currentUser);
    return {
      entries: response.userRates.filter((r: any) => isComic(r.manga)).map((r: any): V.LibraryEntry => ({
        item: toSeriesItem(r.manga, ctx, {
          chapter: formatNumber(r.manga.chapters) ?? undefined,
          // The app looks for a facet called "Type", so this name isn't translated.
          facets: { Type: typeName(r.manga, ctx)!, [translate("status")]: statusName(r.manga, ctx) ?? translate("unknown") },
        }),
        tracking: toTracking(r),
        updatedAt: toIsoTime(r.updatedAt),
        addedAt: toIsoTime(r.createdAt),
      })),
      cursor: response.userRates.length === 50 ? String(page + 1) : null,
    };
  },
  async get(id, ctx) {
    const { rate } = await fetchUserRate(id, ctx);
    return rate && toTracking(rate);
  },
  async save(id, wanted, current, ctx) {
    // Omitted fields keep their value. Shikimori only counts whole chapters.
    const { status, chapter, volume, score } = diffProgress(wanted, current);
    const { rereads, note } = diffDetails(wanted, current);
    const rate = {
      status: status && SITE_STATUSES[status], chapters: toWholeNumber(chapter), volumes: toWholeNumber(volume), score: score === undefined ? undefined : Math.round(score ?? 0),
      rewatches: toWholeNumber(rereads), text: note === null ? "" : note,
    };
    const existing = await fetchUserRate(id, ctx);
    if (!existing.rate) return sendRate("POST", "", { user_id: existing.user, target_id: Number(id), target_type: "Manga", ...rate }, ctx);
    const { body } = await sendRate("PATCH", `/${existing.rate.id}`, rate, ctx);
    // The site may raise the reread count itself.
    const savedRereads = rate.rewatches === undefined || !body ? undefined : JSON.parse(body).rewatches;
    if (savedRereads !== undefined && savedRereads !== rate.rewatches) await sendRate("PATCH", `/${existing.rate.id}`, { rewatches: rate.rewatches }, ctx);
  },
  async remove(id, ctx) {
    const { rate } = await fetchUserRate(id, ctx);
    if (rate) await sendRate("DELETE", `/${rate.id}`, undefined, ctx);
  },
} satisfies V.Plugin["library"];
