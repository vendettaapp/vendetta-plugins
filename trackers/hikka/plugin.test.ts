// The responses follow Hikka's OpenAPI document as of December 2026.
import { expect, test } from "bun:test";
import type { Context, Tracking } from "../../sdk/vendetta";
import { toMarkdown } from "./mapping";
import { compareUkrainian } from "./pages";
import comments from "../../comments/hikka/plugin";
import plugin from "./plugin";
import { relationBetween } from "./series";
import { nounForNumber } from "./texts";

const entry = {
  reference: "r", note: "good", status: "on_hold", chapters: 12, volumes: 2, rereads: 1, score: 7,
  start_date: 1_700_000_000, end_date: null, created: 1_767_225_600, updated: 1_769_904_000,
};
const content = {
  data_type: "manga", slug: "sousou-no-frieren-1", media_type: "manga", status: "paused", chapters: null, image: "https://x/y.jpg", score: 8.87, genres: [{ slug: "fantasy", name_en: "Fantasy", name_ua: "Фентезі", type: "genre" }],
  title_en: "Frieren", title_original: "Sousou no Frieren", title_native: "葬送のフリーレン", title_ua: "Проводжальниця Фрірен",
};
const saved: Tracking = { status: "onHold", chapter: "12", volume: "2", score: 7, startedAt: "2023-11-14", finishedAt: null, rereads: 1, note: "good" };

function mockSite(...responses: unknown[]) {
  return mockSiteWithSettings({ language: "uk", titles: "uk" }, ...responses);
}
function mockSiteWithSettings(own: Record<string, string>, ...responses: unknown[]) {
  const calls: any[] = [];
  const json = async (url: string, options: any = {}) => {
    calls.push({ url: url.replace("https://api.hikka.io", ""), method: options.method ?? "GET", body: options.body && JSON.parse(options.body) });
    const response = responses.length > 1 ? responses.shift() : responses[0];
    if (response instanceof Error) throw response;
    return response;
  };
  return { calls, ctx: { locale: "en", settings: { matureContent: false, own }, http: { json, request: json } } as unknown as Context };
}
const createError = (status: number) => Object.assign(new Error(), { status });

test("library lists entries without novels, and the cursor contains the user name", async () => {
  const { ctx, calls } = mockSite(
    { reference: "u", username: "some reader", avatar: "https://x/a.jpg" },
    { pagination: { page: 1, pages: 2, total: 101 }, list: [{ ...entry, content }, { ...entry, content: { ...content, media_type: "light_novel" } }] },
    { pagination: { page: 2, pages: 2, total: 101 }, list: [] },
  );
  const page = await plugin.library.list(null, ctx);
  expect(page.cursor).toBe("2 some reader");
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({
    item: { id: "sousou-no-frieren-1", title: "Проводжальниця Фрірен", country: "JP", titles: { english: "Frieren", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, kind: "Манґа", genres: ["Фентезі"], facets: { Type: "Манґа", Статус: "Призупинено" } },
    tracking: saved, updatedAt: "2026-02-01T00:00:00.000Z", addedAt: "2026-01-01T00:00:00.000Z",
  });
  expect(page.entries[0]!.item.otherTitles).toEqual(["Frieren", "Sousou no Frieren", "葬送のフリーレン"]);
  expect(await plugin.library.list(page.cursor!, ctx)).toEqual({ entries: [], cursor: null });
  expect(calls.map((c) => c.url)).toEqual(["/user/me", "/read/manga/some%20reader/list?page=1&size=100", "/read/manga/some%20reader/list?page=2&size=100"]);
});

test("a missing entry is null, other errors are thrown", async () => {
  expect(await plugin.library.get("1", mockSite(createError(404)).ctx)).toBeNull();
  expect(plugin.library.get("1", mockSite(createError(500)).ctx)).rejects.toThrow();
  expect(await plugin.library.get("1", mockSite(entry).ctx)).toEqual(saved);
});

test("saving keeps unchanged fields", async () => {
  const unchangedFields = { note: "good", rereads: 1, start_date: 1_700_000_000, end_date: null, status: "on_hold", chapters: 12, volumes: 2, score: 7 };
  const save = async (wanted: Tracking, current: Tracking | null, existingEntry: unknown = entry) => {
    const { ctx, calls } = mockSite(existingEntry, {});
    await plugin.library.save("a", wanted, current, ctx);
    expect(calls.map((c) => c.method)).toEqual(["GET", "PUT"]);
    return calls[1].body;
  };
  // An unknown volume doesn't clear the volume on Hikka.
  expect(await save({ ...saved, chapter: "13.5", volume: null }, saved)).toEqual({ ...unchangedFields, chapters: 13 });
  expect(await save({ ...saved, volume: null, score: 9 }, saved)).toEqual({ ...unchangedFields, volumes: 0, score: 9 });
  expect(await save({ ...saved, chapter: "Extra", score: null }, saved)).toEqual({ ...unchangedFields, score: 0 });
  expect(await save({ ...saved, chapter: null, status: "completed" }, saved)).toEqual({ ...unchangedFields, chapters: 0, status: "completed" });
  expect(await save({ ...saved, startedAt: null, finishedAt: "2026-04-01", rereads: 2, note: null }, saved)).toEqual({ ...unchangedFields, start_date: null, end_date: "2026-04-01T00:00:00Z", rereads: 2, note: null });
  expect(await save({ status: "onHold", chapter: "13", volume: "2", score: 7 }, saved)).toEqual({ ...unchangedFields, chapters: 13 });
  expect(await save({ status: "planned", chapter: null, volume: null, score: null }, null, createError(404)))
    .toEqual({ note: null, rereads: 0, start_date: null, end_date: null, status: "planned", chapters: 0, volumes: 0, score: 0 });
});

test("removing a missing entry isn't an error", async () => {
  await plugin.library.remove("a", mockSite(createError(404)).ctx);
  expect(plugin.library.remove("a", mockSite(createError(500)).ctx)).rejects.toThrow();
});

test("texts are converted to Markdown without links and with hidden spoilers", () => {
  expect(toMarkdown("[Ґатс](https://hikka.io/characters/guts) іде.&#x20;\n\n:::spoiler\nHe dies.\n:::\n\nA :spoiler[secret]\\\nend\\:")).toBe("Ґатс іде. \n\n||He dies.||\n\nA ||secret||\nend:");
  expect(toMarkdown(":::spoiler\n![](https://x/y.png)\n:::\nrest")).toBe("rest");
});

test("relations are named from the direction of the series", () => {
  const list = [{ content_type: "manga", related_content_type: "manga", relation_type: "sequel", slug: "one", related_slug: "two" }];
  expect([relationBetween(list, "one", "two"), relationBetween(list, "two", "one"), relationBetween(list, "one", "three")]).toEqual(["sequel", "prequel", "universe"]);
});

test("library uses the chosen language", async () => {
  const listResponse = { pagination: { page: 1, pages: 1 }, list: [{ ...entry, content }] };
  const firstItem = async (own: Record<string, string>) => (await plugin.library.list("1 a", mockSiteWithSettings(own, listResponse).ctx)).entries[0]!.item;
  expect(await firstItem({ language: "en", titles: "en" })).toMatchObject({ title: "Frieren", kind: "Manga", genres: ["Fantasy"], facets: { Type: "Manga", Status: "Hiatus" } });
  expect(await firstItem({ language: "uk", titles: "original" })).toMatchObject({ title: "Sousou no Frieren", kind: "Манґа" });
  listResponse.list[0]!.content = { ...content, title_ua: null as any, title_original: null as any };
  expect((await firstItem({ language: "uk", titles: "original" })).title).toBe("Frieren");
});

test("nouns match their number", () => {
  const { ctx } = mockSite();
  expect([1, 3, 5, 12, 21, 112, 2000].map((n) => nounForNumber(n, "series", ctx))).toEqual(["тайтл", "тайтли", "тайтлів", "тайтлів", "тайтл", "тайтлів", "тайтлів"]);
});

test("genres are sorted by the Ukrainian alphabet", () => {
  expect(["Їжа", "Школа", "Історичне", "Жахи", "Ґ", "Драма", "Гонки"].sort(compareUkrainian)).toEqual(["Гонки", "Ґ", "Драма", "Жахи", "Історичне", "Їжа", "Школа"]);
});

test("reviews have opinions, and comments have votes and depths", async () => {
  const author = { username: "a", avatar: null };
  const comment = { text: "Добре", author: author, created: 1_767_225_600, hidden: false };
  const createContext = (...responses: unknown[]) => ({ ...mockSite(...responses).ctx, memo: (_: string, __: number, compute: () => unknown) => compute() }) as Context;
  const list = [{ ...comment, depth: 1, vote_score: 3 }, { ...comment, depth: 2, vote_score: -2 }, { ...comment, depth: 2, vote_score: 0, hidden: true }];
  const page = await comments.comments("best/x", null, createContext({ pagination: { page: 1, pages: 2 }, list }));
  expect(page.cursor).toBe("2");
  expect(page.comments.map((c) => [c.depth, c.upvotes, c.downvotes])).toEqual([[0, 3, undefined], [1, undefined, 2]]);
  const reviews = await plugin.section({ id: "home" }, "reviews", {}, null, createContext([{ ...comment, vote_score: 1, total_replies: 4, review: { recommended: "maybe", score: 7 }, preview: { slug: "x" } }], content));
  expect(reviews.component).toMatchObject({ layout: "cards", items: [{ opinion: "neutral", opinionText: "Має змішані враження", score: "7/10", upvotes: 1, replies: 4, series: { originalTitle: "Sousou no Frieren" } }] });
});

test("friends are the people whom the user follows", async () => {
  const user = { reference: "u", username: "some reader", avatar: "https://x/a.jpg", read: [entry] };
  const { ctx, calls } = mockSite({ pagination: { page: 1, pages: 1, total: 2 }, list: [user, { ...user, read: [] }] });
  expect(await plugin.friends("frieren-1", ctx)).toEqual([
    { name: "some reader", avatar: "https://x/a.jpg", address: "https://hikka.io/u/some%20reader", tracking: { status: "onHold", chapter: "12", score: 7 } },
  ]);
  expect(calls.map((c) => c.url)).toEqual(["/read/manga/frieren-1/following?page=1&size=50"]);
});
