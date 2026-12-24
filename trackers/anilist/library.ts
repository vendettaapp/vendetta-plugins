import type * as V from "../../sdk/vendetta";
import { changes, label, reversed, whole } from "../../shared/library";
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
const ENTRY = `id status score(format:POINT_10_DECIMAL) progress progressVolumes`;
const tracking = (e: any): V.Tracking => ({
  status: TRACKING[e.status] ?? "planned",
  chapter: label(e.progress),
  volume: label(e.progressVolumes),
  score: e.score || null,
});

export async function account(ctx: V.Context): Promise<V.Account> {
  const { Viewer } = await askSigned(`{Viewer{id name avatar{large}}}`, {}, ctx);
  return { id: String(Viewer.id), name: Viewer.name, avatar: Viewer.avatar?.large ?? undefined };
}

const entryOf = async (id: string, ctx: V.Context) =>
  (await unlessMissing(askSigned(`query($id:Int){Media(id:$id,type:MANGA){mediaListEntry{${ENTRY}}}}`, { id: Number(id) }, ctx)))?.Media?.mediaListEntry ?? null;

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
  save(id, wanted, current, ctx) {
    // Left out ones keep their value. AniList counts in whole chapters.
    const { status, chapter, volume, score } = changes(wanted, current);
    const variables = { id: Number(id), status: status && STATUS[status], progress: whole(chapter), volumes: whole(volume), score: score === undefined ? undefined : Math.round((score ?? 0) * 10) };
    return askSigned(
      `mutation($id:Int,$status:MediaListStatus,$progress:Int,$volumes:Int,$score:Int){SaveMediaListEntry(mediaId:$id,status:$status,progress:$progress,progressVolumes:$volumes,scoreRaw:$score){id}}`,
      variables, ctx,
    );
  },
  async remove(id, ctx) {
    const entry = await entryOf(id, ctx);
    if (entry) await askSigned(`mutation($id:Int){DeleteMediaListEntry(id:$id){deleted}}`, { id: entry.id }, ctx);
  },
} satisfies V.Plugin["library"];
