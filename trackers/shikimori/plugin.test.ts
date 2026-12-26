// The responses follow Shikimori's GraphQL schema as of December 2026.
import { expect, test } from "bun:test";
import type { Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import { bbcodeToMarkdown } from "./mapping";
import plugin from "./plugin";

const rate = { id: "7", status: "on_hold", score: 8, chapters: 12, volumes: 2, createdAt: "2026-01-01T03:00:00+03:00", updatedAt: "2026-02-01T03:00:00+03:00", rewatches: 1, text: "mine" };
const manga = {
  id: "126287", name: "Sousou no Frieren", russian: "Провожающая в последний путь Фрирен", english: "Frieren", japanese: "葬送のフリーレン", synonyms: ["Frieren at the Funeral"], kind: "manga",
  status: "ongoing", score: 9.1, isCensored: false, chapters: 0, airedOn: { year: 2020 }, poster: { main2xUrl: "https://x/y.webp" }, genres: [{ name: "Shounen", russian: "Сёнен", kind: "demographic" }],
};
const saved: Tracking = { status: "onHold", chapter: "12", volume: "2", score: 8, rereads: 1, note: "mine" };

function mockSite(response: unknown, own = {}) {
  const calls: any[] = [];
  const respond = async (url: string, options: any = {}) => {
    calls.push({ url: url.replace("https://shikimori.io/api/", ""), ...options, body: options.body && JSON.parse(options.body) });
    if (response instanceof Error) throw response;
    return { data: response };
  };
  return { calls, ctx: { locale: "en", settings: { matureContent: false, own }, memo: (_: string, __: number, compute: () => unknown) => compute(), http: { json: respond, request: respond } } as unknown as Context };
}
const userRateResponse = (userRate: unknown) => ({ currentUser: { id: "5" }, mangas: [{ userRate }] });

test("library lists entries without novels and always sends the login", async () => {
  const { ctx, calls } = mockSite({ currentUser: { id: "5" }, userRates: [{ ...rate, manga }, { ...rate, manga: { ...manga, kind: "light_novel" } }, { ...rate, manga: null }] });
  const page = await plugin.library.list("2", ctx);
  expect(page.cursor).toBeNull();
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("graphql?viewer");
  expect(calls[0].body.query).toContain("page:2");
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({
    item: { id: "126287", title: "Провожающая в последний путь Фрирен", country: "JP", titles: { english: "Frieren", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, genres: ["Сёнен"], facets: { Type: "Манга", Статус: "Онгоинг" } },
    tracking: saved, updatedAt: "2026-02-01T00:00:00.000Z", addedAt: "2026-01-01T00:00:00.000Z",
  });
  expect(page.entries[0]!.item.otherTitles).toEqual(["Sousou no Frieren", "Frieren", "葬送のフリーレン", "Frieren at the Funeral"]);
});

test("library uses the chosen language", async () => {
  const item = async (own: object, m = manga) => (await plugin.library.list(null, mockSite({ currentUser: { id: "5" }, userRates: [{ ...rate, manga: m }] }, own).ctx)).entries[0]!.item;
  expect(await item({ language: "en", titles: "english" })).toMatchObject({ title: "Frieren", genres: ["Shounen"], facets: { Type: "Manga", Status: "Ongoing" } });
  expect(await item({ titles: "original" })).toMatchObject({ title: "葬送のフリーレン", kind: "Манга" });
  // The romanized title replaces a missing Russian title, like on the site.
  expect((await item({}, { ...manga, russian: null as any })).title).toBe("Sousou no Frieren");
});

test("a missing entry is null, errors are thrown", async () => {
  expect(await plugin.library.get("1", mockSite(userRateResponse(null)).ctx)).toBeNull();
  expect(await plugin.library.get("1", mockSite(userRateResponse(rate)).ctx)).toEqual(saved);
  expect(plugin.library.get("1", mockSite(Object.assign(new Error(), { status: 500 })).ctx)).rejects.toThrow();
  expect(plugin.library.get("1", mockSite({ currentUser: null, mangas: [] }).ctx)).rejects.toThrow();
});

test("saving sends only changed fields", async () => {
  const { ctx, calls } = mockSite(userRateResponse(rate));
  const save = (wanted: Tracking, current: Tracking | null) => plugin.library.save("126287", wanted, current, ctx);
  // An unknown volume doesn't clear the volume on the site.
  await save({ ...saved, chapter: "13.5", volume: null }, saved);
  await save({ ...saved, volume: null, score: 9 }, saved);
  await save({ ...saved, chapter: "Extra", score: null }, saved);
  await save({ ...saved, chapter: null, status: "rereading" }, saved);
  expect(calls.filter((c) => c.method !== "POST").map((c) => [c.method, c.url, c.body.user_rate])).toEqual([
    ["PATCH", "v2/user_rates/7", { chapters: 13 }],
    ["PATCH", "v2/user_rates/7", { volumes: 0, score: 9 }],
    ["PATCH", "v2/user_rates/7", { score: 0 }],
    ["PATCH", "v2/user_rates/7", { status: "rewatching", chapters: 0 }],
  ]);
});

test("a reread is counted once, even if the site raises the count itself", async () => {
  const { ctx, calls } = mockSite(userRateResponse({ ...rate, status: "rewatching" }));
  const request = async (url: string, options: any) => (await ctx.http.request(url, options), { body: JSON.stringify({ id: 7, rewatches: 3 }) });
  const countingContext = { ...ctx, http: { ...ctx.http, request } } as unknown as Context;
  await plugin.library.save("126287", { ...saved, status: "completed", rereads: 2, note: null }, { ...saved, status: "rereading" }, countingContext);
  expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body.user_rate)).toEqual([{ status: "completed", rewatches: 2, text: "" }, { rewatches: 2 }]);
});

test("entries can be added and removed", async () => {
  const withoutEntry = mockSite(userRateResponse(null));
  await plugin.library.save("126287", { status: "planned", chapter: null, volume: null, score: null }, null, withoutEntry.ctx);
  expect(withoutEntry.calls[1]).toMatchObject({ method: "POST", url: "v2/user_rates", body: { user_rate: { user_id: "5", target_id: 126287, target_type: "Manga", status: "planned" } } });
  await plugin.library.remove("126287", withoutEntry.ctx);
  expect(withoutEntry.calls).toHaveLength(3);
  const withEntry = mockSite(userRateResponse(rate));
  await plugin.library.remove("126287", withEntry.ctx);
  expect(withEntry.calls[1]).toMatchObject({ method: "DELETE", url: "v2/user_rates/7" });
});

test("BBCode is converted to Markdown with hidden spoilers", () => {
  const intro = ">?c1;2;Name\n[comment=13078;1674], [manga=2 berserk]Берсерк[/manga] и [character=3 guts] :oh:\n[spoiler=конец]умер[/spoiler] [b]да[/b] [image=5]\n\n[replies=1,2]";
  expect(bbcodeToMarkdown(intro)).toBe("Берсерк и guts\n||умер|| **да**");
  // Nested, unclosed, and containing only an image
  expect(bbcodeToMarkdown("a [spoiler]b [spoiler=x]c[/spoiler] d[/spoiler] e")).toBe("a ||b c d|| e");
  expect(bbcodeToMarkdown("a [spoiler=x]b\n\nc")).toBe("a ||b\n\nc||");
  expect(bbcodeToMarkdown("a[spoiler][image=5][/spoiler]")).toBe("a");
  expect(bbcodeToMarkdown("[quote=c1;2;Name]one\ntwo[/quote]three")).toBe("> one\n> two\n\nthree");
});

test("series page works without scores and with unknown statuses and relations", async () => {
  const newManga = { ...manga, score: 0, url: "https://shikimori.io/mangas/1", scoresStats: [], statusesStats: [{ status: "wanted", count: 5 }], related: [{ relationKind: "remake", manga: { ...manga, id: "8" } }] };
  const { ctx } = mockSite({ mangas: [newManga] });
  const graphql = ctx.http.json;
  ctx.http.json = (async (url: string, options: any) => url.includes("graphql") ? graphql(url, options) : []) as typeof graphql;
  const form = await plugin.series("1", ctx) as SeriesForm;
  expect(form).toMatchObject({ score: undefined, lists: [] });
  expect(form.parts!.scores).toBeUndefined();
  expect(((await plugin.section({ id: "series" }, "related:1", {}, null, ctx)).component as any).items[0].relation).toBe("Прочее");
});

test("filter values can't inject GraphQL", async () => {
  const { ctx, calls } = mockSite({ mangas: [] });
  const query = (sort: string) => plugin.search.query('a"){b', { sort: { type: "select", value: sort } }, null, ctx);
  await query("ranked_shiki");
  await query("ranked){id} users(limit:1");
  expect(calls.map((c) => c.body.query.split("{id")[0])).toEqual([
    '{mangas(kind:"!novel,!light_novel",search:"a\\"){b",order:ranked_shiki,limit:30,page:1,censored:true)', '{mangas(kind:"!novel,!light_novel",search:"a\\"){b",limit:30,page:1,censored:true)',
  ]);
});

test("series page shows scores, people and related series", async () => {
  const poster = { mainUrl: "https://x/p.webp" };
  const fullManga = {
    ...manga, url: "https://shikimori.io/mangas/126287", description: "", scoresStats: [{ score: 9, count: 3 }, { score: 10, count: 1 }], statusesStats: [{ status: "watching", count: 5 }],
    personRoles: [{ rolesEn: ["Story"], person: { id: "1", name: "Kanehito Yamada", russian: "Канэхито Ямада", poster } }], characterRoles: [{ rolesEn: ["Main"], character: { id: "7", name: "Frieren", russian: "Фрирен", poster } }],
    related: [{ relationKind: "other", manga: { ...manga, id: "8", airedOn: { year: 2001 } } }, { relationKind: "sequel", manga: { ...manga, id: "9", airedOn: { year: 2024 } } }, { relationKind: "other", manga: null }, { relationKind: "sequel", manga: { ...manga, id: "10", kind: "light_novel" } }],
    topic: { id: "4", commentsCount: 0 },
  };
  const ctx = { locale: "en", settings: { matureContent: false, own: {} }, memo: (_: string, __: number, compute: () => unknown) => compute(), http: { json: async (url: string) => (url.includes("graphql") ? { data: { mangas: [fullManga] } } : []) } } as unknown as Context;
  const form = await plugin.series("126287", ctx) as SeriesForm;
  expect(form).toMatchObject({ language: "ru", lists: [{ status: "reading", title: "Читаю", count: 5 }], writers: [{ name: "Канэхито Ямада", detail: "Автор", image: poster.mainUrl }], artists: [] });
  expect(form.score!.counts!.slice(0, 3)).toEqual([{ label: "10", count: 1 }, { label: "9", count: 3 }, { label: "8", count: 0 }]);
  expect(form.parts).toMatchObject({ scores: { count: "4", subtitle: "9.1 · Великолепно" }, related: { load: "related:126287", count: "2" } });
  expect(form.parts!.comments).toBeUndefined();
  const relatedBy = async (sort: string) => ((await plugin.section({ id: "series" }, "related:126287", { sort }, null, ctx)).component as any).items.map((i: any) => [i.id, i.relation]);
  expect(await relatedBy("relation")).toEqual([["9", "Продолжение"], ["8", "Прочее"]]);
  expect(await relatedBy("year")).toEqual([["8", "Прочее"], ["9", "Продолжение"]]);
});

test("character pages show a description and appearances", async () => {
  const characterResponse = { id: 7, name: "Frieren", russian: "Фрирен", japanese: "フリーレン", altname: "", image: { original: "/system/7.jpg" }, url: "/characters/7", description: "[spoiler=x]End[/spoiler]", mangas: [{ id: 1, kind: "light_novel" }] };
  const requestedUrls: string[] = [];
  const json = async (url: string) => (requestedUrls.push(url), characterResponse);
  const ctx = { locale: "ru", settings: { matureContent: false, own: {} }, memo: (_: string, __: number, compute: () => unknown) => compute(), http: { json } } as unknown as Context;
  const page = { id: "character", params: { id: "7" } };
  const intro = (await plugin.section(page, "character", {}, null, ctx)).component;
  expect(intro).toMatchObject({ layout: "intro", title: "Фрирен", note: "Frieren · フリーレン", image: "https://shikimori.io/system/7.jpg" });
  expect((intro as any).text).toContain("||End||");
  // The only appearance is in a novel, which can't be read in the app.
  expect(await plugin.section(page, "appearances", {}, null, ctx)).toEqual({ component: { type: "series", layout: "grid", items: [] }, cursor: null });
  expect(requestedUrls[0]).toBe("https://shikimori.io/api/characters/7");
});
