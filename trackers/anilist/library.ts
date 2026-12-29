import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, invertStatuses, toWholeNumber } from "../../shared/library";
import { nullIfNotFound } from "../../shared/errors";
import { toIsoTime } from "../../shared/time";
import { TYPE_NAMES, ITEM_FIELDS, STATUSES, runQueryAsUser } from "./api";
import { allTitles, toSeriesItem } from "./mapping";

const TRACKING_STATUSES: Record<string, V.TrackingStatus> = {
  CURRENT: "reading", REPEATING: "rereading", COMPLETED: "completed", PAUSED: "onHold", DROPPED: "dropped", PLANNING: "planned",
};
const SITE_STATUSES = invertStatuses(TRACKING_STATUSES);

// Users choose their own score format on AniList, so the format is always requested explicitly.
const ENTRY_FIELDS = `id status score(format:POINT_10_DECIMAL) progress progressVolumes startedAt{year month day} completedAt{year month day} repeat notes private customLists(asArray:true)`;
/** Formats a date of which the month and the day may be missing. */
const formatPartialDate = (d: any): string | null =>
  (d?.year ? [d.year, d.month, d.month && d.day].filter(Boolean).map((n) => String(n).padStart(2, "0")).join("-") : null);
const parsePartialDate = (iso?: string | null) => {
  if (iso === undefined) return undefined;
  const [year = null, month = null, day = null] = iso?.split("-").map(Number) ?? [];
  return { year, month, day };
};
const toTracking = (e: any): V.Tracking => ({
  status: TRACKING_STATUSES[e.status] ?? "planned",
  chapter: formatNumber(e.progress),
  volume: formatNumber(e.progressVolumes),
  score: e.score || null,
  startedAt: formatPartialDate(e.startedAt),
  finishedAt: formatPartialDate(e.completedAt),
  rereads: e.repeat || null,
  note: e.notes || null,
  private: Boolean(e.private),
  lists: (e.customLists ?? []).filter((l: any) => l.enabled).map((l: any) => l.name),
});

export async function account(ctx: V.Context): Promise<V.Account> {
  const { Viewer } = await runQueryAsUser(`{Viewer{id name avatar{large}}}`, {}, ctx);
  return { id: String(Viewer.id), name: Viewer.name, avatar: Viewer.avatar?.large ?? undefined };
}

const fetchEntry = async (id: string, ctx: V.Context) =>
  (await nullIfNotFound(runQueryAsUser(
    `query($id:Int){Media(id:$id,type:MANGA){mediaListEntry{${ENTRY_FIELDS}}}}`, { id: Number(id) }, ctx,
  )))?.Media?.mediaListEntry ?? null;

const fetchCustomLists = async (ctx: V.Context): Promise<string[]> =>
  (await runQueryAsUser(`{Viewer{mediaListOptions{mangaList{customLists}}}}`, {}, ctx)).Viewer.mediaListOptions?.mangaList?.customLists ?? [];

export const library = {
  async list(cursor, ctx) {
    // The cursor contains the user id, so that it is only fetched once.
    const [userId, chunk] = cursor ? cursor.split(" ").map(Number) : [Number((await account(ctx)).id), 1];
    const collection = (await runQueryAsUser(
      `query($user:Int,$chunk:Int){MediaListCollection(userId:$user,type:MANGA,forceSingleCompletedList:true,chunk:$chunk,perChunk:500){
        hasNextChunk lists{entries{${ENTRY_FIELDS} updatedAt createdAt media{${ITEM_FIELDS} synonyms chapters}}}}}`,
      { user: userId, chunk }, ctx,
    )).MediaListCollection;
    // Entries in custom lists are also in the status lists.
    const entries = new Map<number, any>(collection.lists.flatMap((l: any) => l.entries).map((e: any) => [e.id, e]));
    return {
      entries: [...entries.values()].filter((e) => e.media && e.media.format !== "NOVEL").map((e): V.LibraryEntry => ({
        item: toSeriesItem(e.media, {
          otherTitles: allTitles(e.media),
          chapter: formatNumber(e.media.chapters) ?? undefined,
          facets: {
            Type: e.media.format === "ONE_SHOT" ? "One-shot" : TYPE_NAMES[e.media.countryOfOrigin] ?? "Other",
            Publication: STATUSES[e.media.status] ?? "Unknown",
          },
        }),
        tracking: toTracking(e),
        updatedAt: toIsoTime(e.updatedAt),
        addedAt: toIsoTime(e.createdAt),
      })),
      cursor: collection.hasNextChunk ? `${userId} ${chunk! + 1}` : null,
    };
  },
  async get(id, ctx) {
    const entry = await fetchEntry(id, ctx);
    return entry && toTracking(entry);
  },
  async save(id, wanted, current, ctx) {
    // Omitted fields keep their value. AniList only counts whole chapters.
    const { status, chapter, volume, score } = diffProgress(wanted, current);
    const { startedAt, finishedAt, rereads, note, private: isPrivate, lists } = diffDetails(wanted, current);
    if (lists?.length) {
      const existingLists = await fetchCustomLists(ctx), newLists = lists.filter((l) => !existingLists.includes(l));
      if (newLists.length) await runQueryAsUser(
        `mutation($lists:[String]){UpdateUser(mangaListOptions:{customLists:$lists}){id}}`, { lists: [...existingLists, ...newLists] }, ctx,
      );
    }
    const variables = {
      id: Number(id), status: status && SITE_STATUSES[status], progress: toWholeNumber(chapter), volumes: toWholeNumber(volume), score: score === undefined ? undefined : Math.round((score ?? 0) * 10),
      started: parsePartialDate(startedAt), finished: parsePartialDate(finishedAt), repeat: toWholeNumber(rereads), notes: note === null ? "" : note, private: isPrivate, lists,
    };
    const { SaveMediaListEntry: saved } = await runQueryAsUser(
      `mutation($id:Int,$status:MediaListStatus,$progress:Int,$volumes:Int,$score:Int,$started:FuzzyDateInput,$finished:FuzzyDateInput,$repeat:Int,$notes:String,$private:Boolean,$lists:[String]){SaveMediaListEntry(mediaId:$id,status:$status,progress:$progress,progressVolumes:$volumes,scoreRaw:$score,startedAt:$started,completedAt:$finished,repeat:$repeat,notes:$notes,private:$private,customLists:$lists){id repeat}}`,
      variables, ctx,
    );
    // AniList may have raised the reread count itself.
    if (variables.repeat !== undefined && (saved.repeat ?? variables.repeat) !== variables.repeat) {
      await runQueryAsUser(
        `mutation($id:Int,$repeat:Int){SaveMediaListEntry(mediaId:$id,repeat:$repeat){id}}`, { id: Number(id), repeat: variables.repeat }, ctx,
      );
    }
  },
  lists: fetchCustomLists,
  async remove(id, ctx) {
    const entry = await fetchEntry(id, ctx);
    if (entry) await runQueryAsUser(`mutation($id:Int){DeleteMediaListEntry(id:$id){deleted}}`, { id: entry.id }, ctx);
  },
} satisfies V.Plugin["library"];

/** The user's own entry is left out, because AniList may return it as well. */
export const friends = async (id: string, ctx: V.Context): Promise<V.Friend[]> => {
  const { Viewer, Page } = await runQueryAsUser(
    `query($id:Int){Viewer{id} Page(perPage:50){mediaList(mediaId:$id,type:MANGA,isFollowing:true,sort:UPDATED_TIME_DESC){
      status score(format:POINT_10_DECIMAL) progress user{id name avatar{large} siteUrl}}}}`, { id: Number(id) }, ctx, true,
  );
  return Page.mediaList.filter((e: any) => e.user && e.user.id !== Viewer.id).map((e: any): V.Friend => ({
    name: e.user.name,
    avatar: e.user.avatar?.large ?? undefined,
    address: e.user.siteUrl ?? undefined,
    tracking: { status: TRACKING_STATUSES[e.status] ?? "planned", chapter: formatNumber(e.progress), score: e.score || null },
  }));
};
