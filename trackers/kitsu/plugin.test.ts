// The shapes come from Kitsu's API and the source of its server, December 2026.
import { expect, test } from "bun:test";
import type { Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import { languageOf } from "./mapping";
import plugin from "./plugin";

const user = { data: [{ id: "5", type: "users", attributes: { name: "reader", avatar: null } }] };
const manga = (id: string, attributes = {}) => ({
  id, type: "manga", relationships: { categories: { data: [{ type: "collections", layout: "tiles", id: "1" }] } },
  attributes: { titles: { en: "Frieren", en_jp: "Sousou no Frieren", ja_jp: "葬送のフリーレン" }, canonicalTitle: "Sousou no Frieren", abbreviatedTitles: ["Frieren at the Funeral"], subtype: "manga", status: "current", chapterCount: null, ...attributes },
});
const entry = (id = "7", of = "9", attributes = {}) => ({
  id, type: "libraryEntries", relationships: { manga: { data: { type: "manga", id: of } } },
  attributes: { status: "on_hold", progress: 12, ratingTwenty: 15, reconsuming: false, reconsumeCount: 1, progressedAt: "2026-02-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-02-02T00:00:00Z", ...attributes },
});
const categories = [{ id: "1", type: "collections", layout: "tiles", attributes: { title: "Adventure" } }];
const nothing = { startedAt: null, finishedAt: null, note: null, private: false };
const saved: Tracking = { status: "onHold", chapter: "12", volume: null, score: 7.5, rereads: 1, ...nothing };

/** Answers by the start of `METHOD /path`; what is sent comes back like from Kitsu. */
function site(entries: any[], media = [manga("9")], more = false) {
  const calls: any[] = [];
  const answer = (url: string, options: any = {}) => {
    const path = url.replace("https://kitsu.app/api/edge", "");
    const body = options.body && JSON.parse(options.body).data;
    calls.push({ method: options.method ?? "GET", path, query: options.query, body });
    if (path === "/users") return user;
    if (path.startsWith("/manga/")) return { data: media[0] };
    if (options.method === "DELETE") return "";
    if (body) return { data: { ...entry(), attributes: { ...entry().attributes, ...(body.attributes.progress !== undefined && !body.attributes.status ? { status: "current" } : {}), ...body.attributes } } };
    return { data: entries, included: [...media, ...categories], links: more ? { next: "x" } : {} };
  };
  const http = { json: async (url: string, o: any) => answer(url, o), request: async (url: string, o: any) => ({ body: JSON.stringify(answer(url, o) || undefined) ?? "" }) };
  const sent = () => calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path, c.body?.attributes]);
  return { calls, sent, ctx: { locale: "en", settings: { matureContent: false }, http } as unknown as Context };
}

test("lists entries without novels", async () => {
  const { ctx, calls } = site([entry(), entry("8", "10")], [manga("9"), manga("10", { subtype: "novel" })], true);
  const page = await plugin.library.list(null, ctx);
  expect(page.cursor).toBe("5 100");
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({
    item: { id: "9", title: "Frieren", country: "JP", titles: { english: "Frieren", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, genres: ["Adventure"], facets: { Type: "Manga", Publication: "Ongoing" } },
    tracking: saved, readAt: "2026-02-01T00:00:00Z", addedAt: "2026-01-01T00:00:00Z",
  });
  expect(page.entries[0]!.item.otherTitles).toContain("Frieren at the Funeral");
  expect(calls[1].query).toMatchObject({ "filter[userId]": "5", "filter[kind]": "manga" });

  const next = site([]);
  expect(await plugin.library.list("5 100", next.ctx)).toEqual({ entries: [], cursor: null });
  expect(next.calls).toHaveLength(1);
});

test("reads an entry, and null without one", async () => {
  expect(await plugin.library.get("9", site([entry()]).ctx)).toEqual(saved);
  expect(await plugin.library.get("9", site([]).ctx)).toBeNull();
  expect(await plugin.library.get("9", site([entry("7", "9", { status: "current", reconsuming: true, progress: 0, ratingTwenty: null })]).ctx))
    .toEqual({ status: "rereading", chapter: null, volume: null, score: null, rereads: 1, ...nothing });
});

test("sends only what changed, and keeps the status", async () => {
  const save = async (wanted: Tracking, current: Tracking = saved, attributes = {}, media?: any[]) => {
    const { ctx, sent } = site([entry("7", "9", attributes)], media);
    await plugin.library.save("9", wanted, current, ctx);
    return sent();
  };
  const patch = (attributes: unknown) => ["PATCH", "/library-entries/7", attributes];
  // Kitsu answers that it is being read again, which nobody asked for.
  expect(await save({ ...saved, chapter: "13.5" })).toEqual([patch({ progress: 13 }), patch({ status: "on_hold" })]);
  expect(await save({ ...saved, score: 8.5 })).toEqual([patch({ ratingTwenty: 17 })]);
  expect(await save({ ...saved, chapter: "Extra", score: null })).toEqual([patch({ ratingTwenty: null })]);
  expect(await save({ ...saved, status: "rereading" })).toEqual([patch({ status: "current", reconsuming: true })]);
  // Older apps leave counting to the plugin.
  const older: Tracking = { status: "completed", chapter: "12", volume: null, score: 7.5 };
  expect(await save(older, { ...saved, status: "rereading" })).toEqual([patch({ status: "completed", reconsuming: false, reconsumeCount: 2 })]);
  expect(await save({ ...saved, status: "completed", rereads: 5 }, { ...saved, status: "rereading" })).toEqual([patch({ status: "completed", reconsuming: false, reconsumeCount: 5 })]);
  const full = { startedAt: "2026-03-08", finishedAt: "2026", note: "mine", private: true };
  expect(await save({ ...saved, ...full })).toEqual([patch({ startedAt: "2026-03-08", notes: "mine", private: true })]);
  expect(await save(saved, { ...saved, ...full })).toEqual([patch({ startedAt: null, finishedAt: null, notes: "", private: false })]);
  expect(await save({ ...saved, status: "reading", chapter: "99" }, saved, {}, [manga("9", { chapterCount: 60 })])).toEqual([patch({ status: "current", reconsuming: false, progress: 60 })]);
});

test("adds and removes", async () => {
  const none = site([]);
  await plugin.library.save("9", { status: "planned", chapter: null, volume: null, score: null }, null, none.ctx);
  expect(none.sent()).toEqual([["POST", "/library-entries", { status: "planned", reconsuming: false }]]);
  await plugin.library.remove("9", none.ctx);
  expect(none.sent()).toHaveLength(1);
  const some = site([entry()]);
  await plugin.library.remove("9", some.ctx);
  expect(some.sent()).toEqual([["DELETE", "/library-entries/7", undefined]]);
  expect(await plugin.account(some.ctx)).toEqual({ id: "5", name: "reader", avatar: undefined });
});

test("title codes", () => {
  expect(["en", "en_us", "en_jp", "ja_jp", "en_kr", "zh_cn", "pt_br"].map(languageOf)).toEqual(["en", "en", "ja-Latn", "ja", "ko-Latn", "zh", "pt-br"]);
});

test("a series has tabs for what there is", async () => {
  const answers = (some: boolean) => async (url: string) => {
    const path = url.replace("https://kitsu.app/api/edge", "");
    if (path === "/manga/9") return { data: manga("9", { slug: "frieren", averageRating: "84.2", description: "A story.\n\n(Source: Kitsu)" }) };
    if (!some) return { data: [] };
    const link = (type: string, id: string) => ({ data: { type, id } });
    if (path === "/manga/9/characters")
      return { meta: { count: 40 }, data: [{ id: "1", type: "mediaCharacters", attributes: { role: "main" }, relationships: { character: link("characters", "2") } }], included: [{ id: "2", type: "characters", attributes: { canonicalName: "Frieren", image: { medium: "https://x/broken.jpg", original: "https://x/f.jpg" } } }] };
    if (path === "/media-reactions")
      return { meta: { count: 1 }, data: [{ id: "1", type: "mediaReactions", attributes: { reaction: " Lovely ", upVotesCount: 3 }, relationships: { user: link("users", "5") } }], included: [{ id: "5", type: "users", attributes: { name: "reader" } }] };
    return { data: [] };
  };
  const open = async (some: boolean) => await plugin.series("9", { settings: { matureContent: false }, http: { json: answers(some) } } as unknown as Context) as SeriesForm;
  const bare = await open(false);
  expect(bare).toMatchObject({ title: "Frieren", otherTitle: "葬送のフリーレン", description: "A story.", score: { value: "84%", exact: "84.2%" }, characters: [], related: [], extras: [] });

  const full = await open(true);
  expect(full.extras!.map((s) => s.id)).toEqual(["said", "characters:9"]);
  expect(full.characters).toEqual([{ name: "Frieren", image: "https://x/f.jpg", detail: "Main" }]);
  expect(full.extras![0]!.component).toMatchObject({ layout: "votes", items: [{ author: "reader", text: "Lovely", likes: 3 }] });
});
