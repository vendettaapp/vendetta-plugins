import type * as V from "../../sdk/vendetta";
import { diffProgress, diffDetails, formatNumber, toWholeNumber, fullDateOnly } from "../../shared/library";
import { unique } from "../../shared/text";
import { HOUR } from "../../shared/time";
import { API, HEADERS, ITEM_QUERY, type Resource, type Query, STATUSES, TYPES, fetchResources, flattenResources } from "./api";
import { imageUrl, toSeriesItem } from "./mapping";

const TRACKING_STATUSES: Record<string, V.TrackingStatus> = {
  current: "reading", completed: "completed", on_hold: "onHold", dropped: "dropped", planned: "planned",
};
const SITE_STATUSES: Record<V.TrackingStatus, string> = {
  reading: "current", rereading: "current", completed: "completed", onHold: "on_hold", dropped: "dropped", planned: "planned",
};

const toTracking = (e: Resource): V.Tracking => ({
  status: e.reconsuming && e.status === "current" ? "rereading" : TRACKING_STATUSES[e.status] ?? "planned",
  chapter: formatNumber(e.progress),
  // Kitsu only stores which volumes the user owns, not which ones were read.
  volume: null,
  score: e.ratingTwenty ? e.ratingTwenty / 2 : null,
  startedAt: e.startedAt?.slice(0, 10) ?? null,
  finishedAt: e.finishedAt?.slice(0, 10) ?? null,
  rereads: e.reconsumeCount || null,
  note: e.notes || null,
  private: Boolean(e.private),
});

const ENTRY_FIELDS = "status,progress,ratingTwenty,reconsuming,reconsumeCount,startedAt,finishedAt,notes,private";
// The app adds the login to all requests below.
const fetchAsUser = async (path: string, query: Query, ctx: V.Context) => flattenResources(await ctx.http.json(`${API}${path}`, { query, headers: HEADERS }));
const sendEntry = async (method: string, path: string, data: unknown, ctx: V.Context): Promise<Resource | undefined> => {
  const { body } = await ctx.http.request(`${API}/library-entries${path}`, {
    method, headers: { ...HEADERS, "content-type": "application/vnd.api+json" }, body: data ? JSON.stringify({ data }) : undefined,
  });
  return body ? flattenResources(JSON.parse(body)).data[0] : undefined;
};

export async function account(ctx: V.Context): Promise<V.Account> {
  const user = (await fetchAsUser("/users", { "filter[self]": true, "fields[users]": "name,avatar" }, ctx)).data[0];
  if (!user) throw new Error("Kitsu didn't return the signed-in user");
  return { id: user.id, name: user.name, avatar: imageUrl(user.avatar) };
}

const fetchEntry = async (id: string, ctx: V.Context): Promise<{ userId: string; entry?: Resource }> => {
  const userId = (await account(ctx)).id;
  const response = await fetchAsUser("/library-entries", {
    "filter[userId]": userId, "filter[mangaId]": id, include: "manga", "fields[manga]": "chapterCount",
    "fields[libraryEntries]": `${ENTRY_FIELDS},manga`,
  }, ctx);
  return { userId, entry: response.data[0] };
};

export const library = {
  async list(cursor, ctx) {
    // The cursor contains the user id, so that it is only fetched once.
    const [userId, offset] = cursor ? cursor.split(" ") : [(await account(ctx)).id, "0"];
    const response = await fetchAsUser("/library-entries", {
      "filter[userId]": userId, "filter[kind]": "manga", sort: "createdAt", include: "manga.categories", "page[limit]": 100, "page[offset]": offset,
      "fields[libraryEntries]": `${ENTRY_FIELDS},progressedAt,createdAt,updatedAt,manga`,
      "fields[manga]": `${ITEM_QUERY["fields[manga]"]},abbreviatedTitles,chapterCount`, "fields[categories]": "title",
    }, ctx);
    return {
      entries: response.data.filter((e) => e.manga && e.manga.subtype in TYPES).map((e): V.LibraryEntry => ({
        item: toSeriesItem(e.manga, {
          otherTitles: unique<string>([...Object.values<string>(e.manga.titles ?? {}), e.manga.canonicalTitle, ...(e.manga.abbreviatedTitles ?? [])]),
          chapter: formatNumber(e.manga.chapterCount) ?? undefined,
          facets: { Type: TYPES[e.manga.subtype]!, Publication: STATUSES[e.manga.status] ?? "Unknown" },
        }),
        tracking: toTracking(e),
        updatedAt: e.updatedAt ?? undefined,
        readAt: e.progressedAt ?? undefined,
        addedAt: e.createdAt ?? undefined,
      })),
      cursor: response.hasMore ? `${userId} ${Number(offset) + 100}` : null,
    };
  },
  async get(id, ctx) {
    const { entry } = await fetchEntry(id, ctx);
    return entry ? toTracking(entry) : null;
  },
  async save(id, wanted, current, ctx) {
    const { userId, entry } = await fetchEntry(id, ctx);
    const attributes: Record<string, unknown> = {};
    const { status, chapter, score } = diffProgress(wanted, current);
    if (!entry || status) {
      attributes.status = SITE_STATUSES[wanted.status];
      attributes.reconsuming = wanted.status === "rereading";
      // Older versions of the app don't send the reread count.
      if (entry && wanted.rereads === undefined && current?.status === "rereading" && wanted.status === "completed") attributes.reconsumeCount = (entry.reconsumeCount ?? 0) + 1;
    }
    if (chapter !== undefined) {
      // Kitsu only counts whole chapters, and rejects numbers above the chapter count.
      const manga = entry?.manga ?? (chapter
        ? (await fetchResources(`/manga/${encodeURIComponent(id)}`, { "fields[manga]": "chapterCount" }, HOUR, ctx)).data[0]
        : undefined);
      attributes.progress = Math.min(toWholeNumber(chapter)!, manga?.chapterCount || Infinity);
    }
    if (score !== undefined) attributes.ratingTwenty = score && Math.min(20, Math.max(2, Math.round(score * 2)));
    const { startedAt, finishedAt, rereads, note, private: isPrivate } = diffDetails(wanted, current);
    const detailAttributes = {
      startedAt: fullDateOnly(startedAt), finishedAt: fullDateOnly(finishedAt), reconsumeCount: toWholeNumber(rereads),
      notes: note === null ? "" : note, private: isPrivate,
    };
    Object.assign(attributes, Object.fromEntries(Object.entries(detailAttributes).filter(([, value]) => value !== undefined)));
    if (entry && !Object.keys(attributes).length) return;
    const updateEntry = (entryId: string, attributes: Record<string, unknown>) =>
      sendEntry("PATCH", `/${entryId}`, { type: "libraryEntries", id: entryId, attributes }, ctx);
    const relationships = { user: { data: { type: "users", id: userId } }, media: { data: { type: "manga", id } } };
    const saved = entry ? await updateEntry(entry.id, attributes) : await sendEntry("POST", "", { type: "libraryEntries", attributes, relationships }, ctx);
    // When progress is saved, Kitsu may change the status and raise the reread count itself.
    const isMiscounted = saved && detailAttributes.reconsumeCount !== undefined && (saved.reconsumeCount ?? detailAttributes.reconsumeCount) !== detailAttributes.reconsumeCount;
    if (saved && (saved.status !== SITE_STATUSES[wanted.status] || isMiscounted)) await updateEntry(
      saved.id, { status: SITE_STATUSES[wanted.status], reconsumeCount: isMiscounted ? detailAttributes.reconsumeCount : undefined },
    );
  },
  async remove(id, ctx) {
    const { entry } = await fetchEntry(id, ctx);
    if (entry) await sendEntry("DELETE", `/${entry.id}`, undefined, ctx);
  },
} satisfies V.Plugin["library"];
