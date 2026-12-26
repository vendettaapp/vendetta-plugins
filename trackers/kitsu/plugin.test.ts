// The responses follow Kitsu's API and the source code of its server as of December 2026.
import { expect, test } from "bun:test";
import type { Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import { parseTitleLanguage } from "./mapping";
import plugin from "./plugin";

const user = { data: [{ id: "5", type: "users", attributes: { name: "reader", avatar: null } }] };
const manga = (id: string, attributes = {}) => ({
  id, type: "manga", relationships: { categories: { data: [{ type: "collections", layout: "tiles", id: "1" }] } },
  attributes: { titles: { en: "Frieren", en_jp: "Sousou no Frieren", ja_jp: "葬送のフリーレン" }, canonicalTitle: "Sousou no Frieren", abbreviatedTitles: ["Frieren at the Funeral"], subtype: "manga", status: "current", chapterCount: null, ...attributes },
});
const entry = (id = "7", mangaId = "9", attributes = {}) => ({
  id, type: "libraryEntries", relationships: { manga: { data: { type: "manga", id: mangaId } } },
  attributes: { status: "on_hold", progress: 12, ratingTwenty: 15, reconsuming: false, reconsumeCount: 1, progressedAt: "2026-02-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-02-02T00:00:00Z", ...attributes },
});
const categories = [{ id: "1", type: "collections", layout: "tiles", attributes: { title: "Adventure" } }];
const emptyDetails = { startedAt: null, finishedAt: null, note: null, private: false };
const saved: Tracking = { status: "onHold", chapter: "12", volume: null, score: 7.5, rereads: 1, ...emptyDetails };

/** Responds by path. Saved entries are returned like from Kitsu, which also changes the status when progress is saved. */
function mockSite(entries: any[], media = [manga("9")], hasMore = false) {
  const calls: any[] = [];
  const respond = (url: string, options: any = {}) => {
    const path = url.replace("https://kitsu.app/api/edge", "");
    const body = options.body && JSON.parse(options.body).data;
    calls.push({ method: options.method ?? "GET", path, query: options.query, body });
    if (path === "/users") return user;
    if (path.startsWith("/manga/")) return { data: media[0] };
    if (options.method === "DELETE") return "";
    if (body) return { data: { ...entry(), attributes: { ...entry().attributes, ...(body.attributes.progress !== undefined && !body.attributes.status ? { status: "current" } : {}), ...body.attributes } } };
    return { data: entries, included: [...media, ...categories], links: hasMore ? { next: "x" } : {} };
  };
  const http = { json: async (url: string, options: any) => respond(url, options), request: async (url: string, options: any) => ({ body: JSON.stringify(respond(url, options) || undefined) ?? "" }) };
  const sentRequests = () => calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path, c.body?.attributes]);
  return { calls, sentRequests, ctx: { locale: "en", settings: { matureContent: false }, http } as unknown as Context };
}

test("library lists entries without novels", async () => {
  const { ctx, calls } = mockSite([entry(), entry("8", "10")], [manga("9"), manga("10", { subtype: "novel" })], true);
  const page = await plugin.library.list(null, ctx);
  expect(page.cursor).toBe("5 100");
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({
    item: { id: "9", title: "Frieren", country: "JP", titles: { english: "Frieren", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, genres: ["Adventure"], facets: { Type: "Manga", Publication: "Ongoing" } },
    tracking: saved, readAt: "2026-02-01T00:00:00Z", addedAt: "2026-01-01T00:00:00Z",
  });
  expect(page.entries[0]!.item.otherTitles).toContain("Frieren at the Funeral");
  expect(calls[1].query).toMatchObject({ "filter[userId]": "5", "filter[kind]": "manga" });

  const nextPage = mockSite([]);
  expect(await plugin.library.list("5 100", nextPage.ctx)).toEqual({ entries: [], cursor: null });
  expect(nextPage.calls).toHaveLength(1);
});

test("an entry is read, and a missing entry is null", async () => {
  expect(await plugin.library.get("9", mockSite([entry()]).ctx)).toEqual(saved);
  expect(await plugin.library.get("9", mockSite([]).ctx)).toBeNull();
  expect(await plugin.library.get("9", mockSite([entry("7", "9", { status: "current", reconsuming: true, progress: 0, ratingTwenty: null })]).ctx))
    .toEqual({ status: "rereading", chapter: null, volume: null, score: null, rereads: 1, ...emptyDetails });
});

test("saving sends only changed fields and keeps the status", async () => {
  const save = async (wanted: Tracking, current: Tracking = saved, attributes = {}, media?: any[]) => {
    const { ctx, sentRequests } = mockSite([entry("7", "9", attributes)], media);
    await plugin.library.save("9", wanted, current, ctx);
    return sentRequests();
  };
  const patch = (attributes: unknown) => ["PATCH", "/library-entries/7", attributes];
  // Kitsu sets the status to reading, which is corrected with a second request.
  expect(await save({ ...saved, chapter: "13.5" })).toEqual([patch({ progress: 13 }), patch({ status: "on_hold" })]);
  expect(await save({ ...saved, score: 8.5 })).toEqual([patch({ ratingTwenty: 17 })]);
  expect(await save({ ...saved, chapter: "Extra", score: null })).toEqual([patch({ ratingTwenty: null })]);
  expect(await save({ ...saved, status: "rereading" })).toEqual([patch({ status: "current", reconsuming: true })]);
  // An old app doesn't send the reread count.
  const fromOldApp: Tracking = { status: "completed", chapter: "12", volume: null, score: 7.5 };
  expect(await save(fromOldApp, { ...saved, status: "rereading" })).toEqual([patch({ status: "completed", reconsuming: false, reconsumeCount: 2 })]);
  expect(await save({ ...saved, status: "completed", rereads: 5 }, { ...saved, status: "rereading" })).toEqual([patch({ status: "completed", reconsuming: false, reconsumeCount: 5 })]);
  const details = { startedAt: "2026-03-08", finishedAt: "2026", note: "mine", private: true };
  expect(await save({ ...saved, ...details })).toEqual([patch({ startedAt: "2026-03-08", notes: "mine", private: true })]);
  expect(await save(saved, { ...saved, ...details })).toEqual([patch({ startedAt: null, finishedAt: null, notes: "", private: false })]);
  expect(await save({ ...saved, status: "reading", chapter: "99" }, saved, {}, [manga("9", { chapterCount: 60 })])).toEqual([patch({ status: "current", reconsuming: false, progress: 60 })]);
});

test("entries can be added and removed", async () => {
  const withoutEntry = mockSite([]);
  await plugin.library.save("9", { status: "planned", chapter: null, volume: null, score: null }, null, withoutEntry.ctx);
  expect(withoutEntry.sentRequests()).toEqual([["POST", "/library-entries", { status: "planned", reconsuming: false }]]);
  await plugin.library.remove("9", withoutEntry.ctx);
  expect(withoutEntry.sentRequests()).toHaveLength(1);
  const withEntry = mockSite([entry()]);
  await plugin.library.remove("9", withEntry.ctx);
  expect(withEntry.sentRequests()).toEqual([["DELETE", "/library-entries/7", undefined]]);
  expect(await plugin.account(withEntry.ctx)).toEqual({ id: "5", name: "reader", avatar: undefined });
});

test("language codes of titles are parsed", () => {
  expect(["en", "en_us", "en_jp", "ja_jp", "en_kr", "zh_cn", "pt_br"].map(parseTitleLanguage)).toEqual(["en", "en", "ja-Latn", "ja", "ko-Latn", "zh", "pt-br"]);
});

test("series page only has sections with content", async () => {
  const respond = (hasContent: boolean) => async (url: string) => {
    const path = url.replace("https://kitsu.app/api/edge", "");
    if (path === "/manga/9") return { data: manga("9", { slug: "frieren", averageRating: "84.2", description: "A story.\n\n(Source: Kitsu)" }) };
    if (!hasContent) return { data: [] };
    const link = (type: string, id: string) => ({ data: { type, id } });
    if (path === "/manga/9/characters")
      return { meta: { count: 40 }, data: [{ id: "1", type: "mediaCharacters", attributes: { role: "main" }, relationships: { character: link("characters", "2") } }], included: [{ id: "2", type: "characters", attributes: { canonicalName: "Frieren", image: { medium: "https://x/broken.jpg", original: "https://x/f.jpg" } } }] };
    if (path === "/media-reactions")
      return { meta: { count: 1 }, data: [{ id: "1", type: "mediaReactions", attributes: { reaction: " Lovely ", upVotesCount: 3 }, relationships: { user: link("users", "5") } }], included: [{ id: "5", type: "users", attributes: { name: "reader" } }] };
    return { data: [] };
  };
  const loadSeries = async (hasContent: boolean) => await plugin.series("9", { settings: { matureContent: false }, http: { json: respond(hasContent) } } as unknown as Context) as SeriesForm;
  const emptyForm = await loadSeries(false);
  expect(emptyForm).toMatchObject({ title: "Frieren", otherTitle: "葬送のフリーレン", description: "A story.", score: { value: "84%", exact: "84.2%" }, characters: [], related: [], extras: [] });

  const fullForm = await loadSeries(true);
  expect(fullForm.extras!.map((s) => s.id)).toEqual(["said", "characters:9"]);
  expect(fullForm.characters).toEqual([{ name: "Frieren", image: "https://x/f.jpg", detail: "Main" }]);
  expect(fullForm.extras![0]!.component).toMatchObject({ layout: "votes", items: [{ author: "reader", text: "Lovely", likes: 3 }] });
});
