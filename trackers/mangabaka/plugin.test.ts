// The responses follow MangaBaka's OpenAPI document as of December 2026.
import { expect, test } from "bun:test";
import type { Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import plugin from "./plugin";

const entry = {
  id: 1, series_id: 1995, note: null, state: "paused", priority: 20, is_private: false, number_of_rereads: 0, progress_chapter: 12.5, progress_volume: 2,
  rating: 73, start_date: null, finish_date: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-02-01T00:00:00Z",
};
const series = {
  id: 1995, state: "active", type: "manga", status: "releasing", content_rating: "safe", total_chapters: 147, authors: ["Kanehito Yamada"], artists: ["Tsukasa Abe"],
  titles: [
    { language: "ja", traits: ["native"], title: "葬送のフリーレン", is_primary: true },
    { language: "ja-Latn", traits: [], title: "Sousou no Frieren", is_primary: true },
    { language: "en", traits: [], title: "Frieren", is_primary: true },
    { language: "de", traits: [], title: "Frieren – Nach dem Ende der Reise", is_primary: true },
  ],
  cover: { url_template: "https://x/w{width}/y.{format}" },
};
const emptyDetails = { startedAt: null, finishedAt: null, rereads: null, note: null, private: false, lists: [], priority: "medium" as const };
const saved: Tracking = { status: "onHold", chapter: "12.5", volume: "2", score: 73, ...emptyDetails };

function mockSite(response: unknown, locale = "en-US") {
  const calls: any[] = [];
  const respond = async (url: string, options: any = {}) => {
    calls.push({ url: url.replace("https://api.mangabaka.org", ""), ...options, body: options.body && JSON.parse(options.body) });
    if (response instanceof Error) throw response;
    return response;
  };
  return { calls, ctx: { locale, settings: { matureContent: false }, http: { json: respond, request: respond } } as unknown as Context };
}

test("library lists entries with titles in the user's language", async () => {
  const { ctx, calls } = mockSite({ data: [{ entry, lists: [], series }], pagination: { next: "x", page: 2 } }, "de-DE");
  const page = await plugin.library.list("2", ctx);
  expect(calls[0]).toMatchObject({ url: "/v2/my/library", query: { page: 2, type_not: "novel" } });
  expect(page.cursor).toBe("3");
  expect(page.entries[0]).toMatchObject({
    item: { id: "1995", title: "Frieren – Nach dem Ende der Reise", authors: ["Kanehito Yamada", "Tsukasa Abe"], country: "JP", titles: { english: "Frieren", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, cover: "https://x/w360/y.jpg", chapter: "147", facets: { Type: "Manga", Publication: "Ongoing" } },
    tracking: saved,
    addedAt: "2026-01-01T00:00:00Z",
  });
  expect(page.entries[0]!.item.otherTitles).toContain("Sousou no Frieren");
});

test("a missing entry is null, other errors are thrown", async () => {
  const failWith = (status: number) => mockSite(Object.assign(new Error(), { status })).ctx;
  expect(await plugin.library.get("1", failWith(404))).toBeNull();
  expect(plugin.library.get("1", failWith(503))).rejects.toThrow();
  expect(await plugin.library.get("1", mockSite({ data: entry }).ctx)).toEqual(saved);
  expect(await plugin.library.get("1", mockSite({ data: { state: "considering", priority: 20, progress_chapter: 0, progress_volume: null, rating: null } }).ctx))
    .toEqual({ status: "planned", chapter: null, volume: null, score: null, ...emptyDetails });
});

test("saving sends only changed fields", async () => {
  const { ctx, calls } = mockSite({});
  const save = (wanted: Tracking, current: Tracking | null) => plugin.library.save("1995", wanted, current, ctx);
  // An unknown volume doesn't clear the volume on MangaBaka.
  await save({ ...saved, chapter: "13", volume: null }, saved);
  await save({ status: "planned", chapter: null, volume: null, score: null }, null);
  await save({ ...saved, volume: null }, saved);
  await save({ ...saved, chapter: "Extra", score: 90 }, saved);
  await save({ ...saved, chapter: null, status: "completed" }, saved);
  expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
    ["PATCH", "/v1/my/library/1995", { progress_chapter: 13 }],
    ["POST", "/v1/my/library/1995", { state: "plan_to_read" }],
    ["PATCH", "/v1/my/library/1995", { progress_volume: null }],
    ["PATCH", "/v1/my/library/1995", { rating: 90 }],
    ["PATCH", "/v1/my/library/1995", { state: "completed", progress_chapter: null }],
  ]);
});

test("dates, notes and custom lists are read, saved and cleared", async () => {
  const lists = [{ id: 4, name: "Best" }, { id: 5, name: "Later" }];
  const fullEntry = { ...entry, start_date: "2026-03-08T00:00:00.000Z", number_of_rereads: 2, note: "mine", is_private: true, priority: 30, Entries: [{ library_list_id: 5 }] };
  const calls: any[] = [];
  const respond = async (url: string, options: any = {}) => {
    calls.push([options.method ?? "GET", url.split("/library")[1], options.body && JSON.parse(options.body)]);
    if (options.method === "POST") lists.push({ id: 6, name: JSON.parse(options.body).name });
    return { data: url.endsWith("/lists") ? [...lists] : fullEntry };
  };
  const ctx = { settings: {}, http: { json: respond, request: respond } } as unknown as Context;
  const current = (await plugin.library.get("1995", ctx))!;
  expect(current).toEqual({ ...saved, startedAt: "2026-03-08", rereads: 2, note: "mine", private: true, lists: ["Later"], priority: "high" });
  calls.length = 0;
  await plugin.library.save("1995", { ...current, startedAt: "2026", finishedAt: "2026-04-01", rereads: 3, note: null, lists: ["Later", "New"], priority: "low" }, current, ctx);
  expect(calls).toEqual([
    ["GET", "/lists", undefined], ["POST", "/lists", { name: "New" }], ["GET", "/lists", undefined],
    ["PATCH", "/1995", { finish_date: "2026-04-01", number_of_rereads: 3, note: null, priority: 10, lists: [5, 6] }],
  ]);
  expect(await plugin.library.lists(ctx)).toEqual(["Best", "Later", "New"]);
});

test("series page works without a content rating and without tag paths", async () => {
  const minimalSeries = { ...series, content_rating: null, tags: [{ name: "Elves", weight: "core" }], canonical_url: "https://mangabaka.org/1995" };
  const http = { json: async (url: string) => (url.endsWith("/v2/series/1995") ? { data: minimalSeries } : { data: [] }) };
  const form = await plugin.series("1995", { locale: "en", settings: { matureContent: false }, http } as unknown as Context) as SeriesForm;
  expect(form.warning).toBeUndefined();
  expect(form.tagGroups).toMatchObject([{ title: "Other", chips: [{ text: "Elves" }] }]);
});

test("upcoming volumes include those without a date", async () => {
  const http = { json: async (url: string) => (url.endsWith("/works/upcoming") ? { data: [{ series_id: 1995, sequence_string: "15", release_date: null }], pagination: {} } : { data: [series] }) };
  const { component } = await plugin.section({ id: "releases" }, "upcoming", {}, null, { locale: "en", settings: { matureContent: false }, http } as unknown as Context);
  expect(component).toMatchObject({ items: [{ id: "1995", chapter: "Vol. 15", subtitle: "" }] });
});

test("entries can be removed and the account can be read", async () => {
  const { ctx, calls } = mockSite({ data: { id: "u", nickname: null, preferred_username: "reader", picture: null } });
  await plugin.library.remove("1995", ctx);
  expect(calls[0]).toMatchObject({ method: "DELETE", url: "/v1/my/library/1995" });
  expect(await plugin.account(ctx)).toEqual({ id: "u", name: "reader", avatar: undefined });
});
