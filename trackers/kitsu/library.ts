import type * as V from "../../sdk/vendetta";
import { changes, details, label, whole, wholeDate } from "../../shared/library";
import { unique } from "../../shared/text";
import { HOUR } from "../../shared/time";
import { API, HEADERS, ITEM, type Item, type Query, STATUSES, TYPES, get, unpack } from "./api";
import { image, item } from "./mapping";

const TRACKING: Record<string, V.TrackingStatus> = { current: "reading", completed: "completed", on_hold: "onHold", dropped: "dropped", planned: "planned" };
const STATUS: Record<V.TrackingStatus, string> = { reading: "current", rereading: "current", completed: "completed", onHold: "on_hold", dropped: "dropped", planned: "planned" };

const tracking = (e: Item): V.Tracking => ({
  status: e.reconsuming && e.status === "current" ? "rereading" : TRACKING[e.status] ?? "planned",
  chapter: label(e.progress),
  // Kitsu only keeps which volumes someone owns.
  volume: null,
  score: e.ratingTwenty ? e.ratingTwenty / 2 : null,
  startedAt: e.startedAt?.slice(0, 10) ?? null,
  finishedAt: e.finishedAt?.slice(0, 10) ?? null,
  rereads: e.reconsumeCount || null,
  note: e.notes || null,
  private: Boolean(e.private),
});

const FIELDS = "status,progress,ratingTwenty,reconsuming,reconsumeCount,startedAt,finishedAt,notes,private";
/** The app adds the login to everything below. */
const signed = async (path: string, query: Query, ctx: V.Context) => unpack(await ctx.http.json(`${API}${path}`, { query, headers: HEADERS }));
const send = async (method: string, path: string, data: unknown, ctx: V.Context): Promise<Item | undefined> => {
  const { body } = await ctx.http.request(`${API}/library-entries${path}`, {
    method, headers: { ...HEADERS, "content-type": "application/vnd.api+json" }, body: data ? JSON.stringify({ data }) : undefined,
  });
  return body ? unpack(JSON.parse(body)).data[0] : undefined;
};

export async function account(ctx: V.Context): Promise<V.Account> {
  const me = (await signed("/users", { "filter[self]": true, "fields[users]": "name,avatar" }, ctx)).data[0];
  if (!me) throw new Error("Kitsu doesn't say who is signed in");
  return { id: me.id, name: me.name, avatar: image(me.avatar) };
}

const entryOf = async (id: string, ctx: V.Context): Promise<{ user: string; entry?: Item }> => {
  const user = (await account(ctx)).id;
  const found = await signed("/library-entries", {
    "filter[userId]": user, "filter[mangaId]": id, include: "manga", "fields[manga]": "chapterCount",
    "fields[libraryEntries]": `${FIELDS},manga`,
  }, ctx);
  return { user, entry: found.data[0] };
};

export const library = {
  async list(cursor, ctx) {
    // The cursor keeps whose list it is, so that isn't asked for again.
    const [user, offset] = cursor ? cursor.split(" ") : [(await account(ctx)).id, "0"];
    const found = await signed("/library-entries", {
      "filter[userId]": user, "filter[kind]": "manga", sort: "createdAt", include: "manga.categories", "page[limit]": 100, "page[offset]": offset,
      "fields[libraryEntries]": `${FIELDS},progressedAt,createdAt,updatedAt,manga`,
      "fields[manga]": `${ITEM["fields[manga]"]},abbreviatedTitles,chapterCount`, "fields[categories]": "title",
    }, ctx);
    return {
      entries: found.data.filter((e) => e.manga && e.manga.subtype in TYPES).map((e): V.LibraryEntry => ({
        item: item(e.manga, {
          otherTitles: unique<string>([...Object.values<string>(e.manga.titles ?? {}), e.manga.canonicalTitle, ...(e.manga.abbreviatedTitles ?? [])]),
          chapter: label(e.manga.chapterCount) ?? undefined,
          facets: { Type: TYPES[e.manga.subtype]!, Publication: STATUSES[e.manga.status] ?? "Unknown" },
        }),
        tracking: tracking(e),
        updatedAt: e.updatedAt ?? undefined,
        readAt: e.progressedAt ?? undefined,
        addedAt: e.createdAt ?? undefined,
      })),
      cursor: found.more ? `${user} ${Number(offset) + 100}` : null,
    };
  },
  async get(id, ctx) {
    const { entry } = await entryOf(id, ctx);
    return entry ? tracking(entry) : null;
  },
  async save(id, wanted, current, ctx) {
    const { user, entry } = await entryOf(id, ctx);
    const attributes: Record<string, unknown> = {};
    const { status, chapter, score } = changes(wanted, current);
    if (!entry || status) {
      attributes.status = STATUS[wanted.status];
      attributes.reconsuming = wanted.status === "rereading";
      // Older apps leave counting to the plugin.
      if (entry && wanted.rereads === undefined && current?.status === "rereading" && wanted.status === "completed") attributes.reconsumeCount = (entry.reconsumeCount ?? 0) + 1;
    }
    if (chapter !== undefined) {
      // Kitsu counts in whole chapters, and refuses more than it knows of.
      const manga = entry?.manga ?? (chapter ? (await get(`/manga/${encodeURIComponent(id)}`, { "fields[manga]": "chapterCount" }, HOUR, ctx)).data[0] : undefined);
      attributes.progress = Math.min(whole(chapter)!, manga?.chapterCount || Infinity);
    }
    if (score !== undefined) attributes.ratingTwenty = score && Math.min(20, Math.max(2, Math.round(score * 2)));
    const { startedAt, finishedAt, rereads, note, private: hidden } = details(wanted, current);
    const more = { startedAt: wholeDate(startedAt), finishedAt: wholeDate(finishedAt), reconsumeCount: whole(rereads), notes: note === null ? "" : note, private: hidden };
    Object.assign(attributes, Object.fromEntries(Object.entries(more).filter(([, value]) => value !== undefined)));
    if (entry && !Object.keys(attributes).length) return;
    const change = (entry: string, attributes: Record<string, unknown>) => send("PATCH", `/${entry}`, { type: "libraryEntries", id: entry, attributes }, ctx);
    const relationships = { user: { data: { type: "users", id: user } }, media: { data: { type: "manga", id } } };
    const saved = entry ? await change(entry.id, attributes) : await send("POST", "", { type: "libraryEntries", attributes, relationships }, ctx);
    // Progress alone makes Kitsu choose a status of its own, and it may count on its own too.
    const isMiscounted = saved && more.reconsumeCount !== undefined && (saved.reconsumeCount ?? more.reconsumeCount) !== more.reconsumeCount;
    if (saved && (saved.status !== STATUS[wanted.status] || isMiscounted)) await change(saved.id, { status: STATUS[wanted.status], reconsumeCount: isMiscounted ? more.reconsumeCount : undefined });
  },
  async remove(id, ctx) {
    const { entry } = await entryOf(id, ctx);
    if (entry) await send("DELETE", `/${entry.id}`, undefined, ctx);
  },
} satisfies V.Plugin["library"];
