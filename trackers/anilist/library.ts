import type * as V from "../../sdk/vendetta";
import { changes, details, label, reversed, whole } from "../../shared/library";
import { unlessMissing } from "../../shared/missing";
import { unique } from "../../shared/text";
import { isoTime } from "../../shared/time";
import { COUNTRIES, ITEM, STATUSES, askSigned } from "./api";
import { item } from "./mapping";

const TRACKING: Record<string, V.TrackingStatus> = {
  CURRENT: "reading", REPEATING: "rereading", COMPLETED: "completed", PAUSED: "onHold", DROPPED: "dropped", PLANNING: "planned",
};
const STATUS = reversed(TRACKING);

// Readers can choose how they see scores. This is the same for all of them.
const ENTRY = `id status score(format:POINT_10_DECIMAL) progress progressVolumes startedAt{year month day} completedAt{year month day} repeat notes private customLists(asArray:true)`;
/** Any part of a date can be missing on AniList. */
const day = (d: any): string | null => (d?.year ? [d.year, d.month, d.month && d.day].filter(Boolean).map((n) => String(n).padStart(2, "0")).join("-") : null);
const parts = (iso?: string | null) => {
  if (iso === undefined) return undefined;
  const [year = null, month = null, day = null] = iso?.split("-").map(Number) ?? [];
  return { year, month, day };
};
const tracking = (e: any): V.Tracking => ({
  status: TRACKING[e.status] ?? "planned",
  chapter: label(e.progress),
  volume: label(e.progressVolumes),
  score: e.score || null,
  startedAt: day(e.startedAt),
  finishedAt: day(e.completedAt),
  rereads: e.repeat || null,
  note: e.notes || null,
  private: Boolean(e.private),
  lists: (e.customLists ?? []).filter((l: any) => l.enabled).map((l: any) => l.name),
});

export async function account(ctx: V.Context): Promise<V.Account> {
  const { Viewer } = await askSigned(`{Viewer{id name avatar{large}}}`, {}, ctx);
  return { id: String(Viewer.id), name: Viewer.name, avatar: Viewer.avatar?.large ?? undefined };
}

const entryOf = async (id: string, ctx: V.Context) =>
  (await unlessMissing(askSigned(`query($id:Int){Media(id:$id,type:MANGA){mediaListEntry{${ENTRY}}}}`, { id: Number(id) }, ctx)))?.Media?.mediaListEntry ?? null;

const ownLists = async (ctx: V.Context): Promise<string[]> => (await askSigned(`{Viewer{mediaListOptions{mangaList{customLists}}}}`, {}, ctx)).Viewer.mediaListOptions?.mangaList?.customLists ?? [];

export const library = {
  async list(cursor, ctx) {
    // The cursor keeps whose list it is, so that isn't asked for again.
    const [user, chunk] = cursor ? cursor.split(" ").map(Number) : [Number((await account(ctx)).id), 1];
    const found = (await askSigned(
      `query($user:Int,$chunk:Int){MediaListCollection(userId:$user,type:MANGA,forceSingleCompletedList:true,chunk:$chunk,perChunk:500){
        hasNextChunk lists{entries{${ENTRY} updatedAt createdAt media{${ITEM} synonyms status chapters}}}}}`,
      { user, chunk }, ctx,
    )).MediaListCollection;
    // Readers' own lists repeat what is in the others.
    const entries = new Map<number, any>(found.lists.flatMap((l: any) => l.entries).map((e: any) => [e.id, e]));
    return {
      entries: [...entries.values()].filter((e) => e.media && e.media.format !== "NOVEL").map((e): V.LibraryEntry => ({
        item: item(e.media, {
          otherTitles: unique<string>([e.media.title.romaji, e.media.title.english, e.media.title.native, ...(e.media.synonyms ?? [])]),
          chapter: label(e.media.chapters) ?? undefined,
          facets: { Type: e.media.format === "ONE_SHOT" ? "One-shot" : COUNTRIES[e.media.countryOfOrigin] ?? "Other", Publication: STATUSES[e.media.status] ?? "Unknown" },
        }),
        tracking: tracking(e),
        updatedAt: isoTime(e.updatedAt),
        addedAt: isoTime(e.createdAt),
      })),
      cursor: found.hasNextChunk ? `${user} ${chunk! + 1}` : null,
    };
  },
  async get(id, ctx) {
    const entry = await entryOf(id, ctx);
    return entry && tracking(entry);
  },
  async save(id, wanted, current, ctx) {
    // Left out ones keep their value. AniList counts in whole chapters.
    const { status, chapter, volume, score } = changes(wanted, current);
    const { startedAt, finishedAt, rereads, note, private: hidden, lists } = details(wanted, current);
    if (lists?.length) {
      const known = await ownLists(ctx), added = lists.filter((l) => !known.includes(l));
      if (added.length) await askSigned(`mutation($lists:[String]){UpdateUser(mangaListOptions:{customLists:$lists}){id}}`, { lists: [...known, ...added] }, ctx);
    }
    const variables = {
      id: Number(id), status: status && STATUS[status], progress: whole(chapter), volumes: whole(volume), score: score === undefined ? undefined : Math.round((score ?? 0) * 10),
      started: parts(startedAt), finished: parts(finishedAt), repeat: whole(rereads), notes: note === null ? "" : note, private: hidden, lists,
    };
    const { SaveMediaListEntry: saved } = await askSigned(
      `mutation($id:Int,$status:MediaListStatus,$progress:Int,$volumes:Int,$score:Int,$started:FuzzyDateInput,$finished:FuzzyDateInput,$repeat:Int,$notes:String,$private:Boolean,$lists:[String]){SaveMediaListEntry(mediaId:$id,status:$status,progress:$progress,progressVolumes:$volumes,scoreRaw:$score,startedAt:$started,completedAt:$finished,repeat:$repeat,notes:$notes,private:$private,customLists:$lists){id repeat}}`,
      variables, ctx,
    );
    // In case the site counted on its own as well.
    if (variables.repeat !== undefined && (saved.repeat ?? variables.repeat) !== variables.repeat) {
      await askSigned(`mutation($id:Int,$repeat:Int){SaveMediaListEntry(mediaId:$id,repeat:$repeat){id}}`, { id: Number(id), repeat: variables.repeat }, ctx);
    }
  },
  lists: ownLists,
  async remove(id, ctx) {
    const entry = await entryOf(id, ctx);
    if (entry) await askSigned(`mutation($id:Int){DeleteMediaListEntry(id:$id){deleted}}`, { id: entry.id }, ctx);
  },
} satisfies V.Plugin["library"];
