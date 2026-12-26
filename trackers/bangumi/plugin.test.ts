// The responses follow Bangumi's API as of December 2026.
import { expect, test } from "bun:test";
import type { Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import { englishName, isRomanized, isVolume } from "./mapping";
import plugin from "./plugin";

const collection = { subject_id: 305429, subject_type: 1, type: 4, rate: 8, ep_status: 12, vol_status: 2, updated_at: "2026-02-01T08:00:00+08:00", comment: "好看", private: true };
const subject = {
  id: 305429, type: 1, name: "葬送のフリーレン", name_cn: "葬送的芙莉莲", platform: "漫画", series: true, nsfw: false, date: "2020-08-18", eps: 0, summary: "",
  images: { common: "https://x/y.jpg", large: "https://x/z.jpg" }, meta_tags: ["日本", "漫画", "少年", "奇幻", "连载中"], tags: [],
  infobox: [{ key: "别名", value: [{ v: "葬送者芙莉莲" }, { v: "Sousou no Frieren" }, { k: "美版", v: "Frieren: Beyond Journey's End" }] }],
};
const listSubject = { id: 305429, type: 1, name: subject.name, name_cn: subject.name_cn, eps: 140, tags: [{ name: "漫画", count: 9 }] };
const saved: Tracking = { status: "onHold", chapter: "12", volume: "2", score: 8, note: "好看", private: true };

/** Responds to the paths in `responses`, and with HTTP 404 to all others. */
function mockSite(responses: Record<string, unknown>, own = {}, matureContent = false) {
  const calls: any[] = [];
  const respond = async (url: string, options: any = {}) => {
    const path = url.replace("https://api.bgm.tv/v0/", "");
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) });
    if (!(path in responses)) throw Object.assign(new Error(path), { status: 404 });
    if (responses[path] instanceof Error) throw responses[path];
    return responses[path];
  };
  const memo = (_: string, __: number, compute: () => unknown) => compute();
  return { calls, ctx: { locale: "en", settings: { matureContent, own }, memo, http: { json: respond, request: respond } } as unknown as Context };
}

test("library lists entries without novels, also if a series was deleted", async () => {
  const otherEntry = (id: number, tag: string) => ({ ...collection, subject_id: id, subject: { ...listSubject, id, name: `s${id}`, tags: [{ name: tag, count: 1 }] } });
  const { ctx, calls } = mockSite({
    me: { id: 5, username: "reader one", nickname: "R" },
    "users/reader%20one/collections": { total: 60, data: [{ ...collection, subject: listSubject }, otherEntry(1, "轻小说"), otherEntry(2, "2020"), otherEntry(3, "漫画"), otherEntry(4, "2020")] },
    "subjects/305429": subject,
    "subjects/2": { ...subject, id: 2, platform: "小说" },
  });
  const page = await plugin.library.list(null, ctx);
  expect(page.cursor).toBe("50 reader one");
  expect(page.entries.map((e) => e.item.id)).toEqual(["305429", "3"]);
  expect(page.entries[0]).toMatchObject({
    item: { title: "葬送的芙莉莲", kind: "日漫", country: "JP", titles: { english: "Frieren: Beyond Journey's End", romanized: undefined, original: "葬送のフリーレン" }, chapter: "140", genres: ["少年", "奇幻"], facets: { Type: "日漫", 状态: "连载中" } }, tracking: saved, updatedAt: "2026-02-01T00:00:00.000Z",
  });
  expect(page.entries[0]!.item.otherTitles).toEqual(["葬送のフリーレン", "Frieren: Beyond Journey's End", "葬送者芙莉莲", "Sousou no Frieren"]);
  expect(calls.some((c) => c.path === "subjects/1")).toBe(false);
});

test("library uses the chosen language", async () => {
  const responses = { "users/r/collections": { total: 1, data: [{ ...collection, subject: listSubject }] }, "subjects/305429": subject };
  const firstItem = async (own: object) => (await plugin.library.list("0 r", mockSite(responses, own).ctx)).entries[0]!.item;
  expect(await firstItem({ language: "en", titles: "english" })).toMatchObject({ title: "Frieren: Beyond Journey's End", kind: "Manga", genres: ["Shounen", "Fantasy"], facets: { Type: "Manga", Status: "Ongoing" } });
  expect(await firstItem({ titles: "original" })).toMatchObject({ title: "葬送のフリーレン", kind: "日漫" });
});

test("a missing entry is null, other errors are thrown", async () => {
  const me = { username: "r" };
  expect(await plugin.library.get("1", mockSite({ me }).ctx)).toBeNull();
  expect(plugin.library.get("1", mockSite({ me, "users/r/collections/1": Object.assign(new Error(), { status: 500 }) }).ctx)).rejects.toThrow();
  expect(await plugin.library.get("1", mockSite({ me, "users/r/collections/1": collection }).ctx)).toEqual(saved);
});

test("saving sends only changed fields", async () => {
  const { ctx, calls } = mockSite({ "users/-/collections/305429": {} });
  const save = (wanted: Tracking, current: Tracking | null) => plugin.library.save("305429", wanted, current, ctx);
  // An unknown volume doesn't clear the volume on Bangumi.
  await save({ ...saved, chapter: "13.5", volume: null }, saved);
  await save({ status: "planned", chapter: null, volume: null, score: null }, null);
  await save({ ...saved, volume: null, score: 9 }, saved);
  await save({ ...saved, chapter: "Extra", score: null }, saved);
  await save({ ...saved, chapter: null, status: "completed" }, saved);
  await save({ ...saved, note: null, private: false }, saved);
  expect(calls.map((c) => [c.method, c.body])).toEqual([
    ["PATCH", { ep_status: 13 }], ["POST", { type: 1 }], ["PATCH", { vol_status: 0, rate: 9 }], ["PATCH", { rate: 0 }], ["PATCH", { type: 2, ep_status: 0 }],
    ["PATCH", { comment: "", private: false }],
  ]);
});

test("removing an entry fails with an explanation", () => {
  expect(plugin.library.remove("1", mockSite({}, { language: "en" }).ctx)).rejects.toThrow("can't delete");
});

test("search only sends the login for mature content, and works without a login", async () => {
  const path = "search/subjects?limit=20&offset=0";
  const response = { total: 2, data: [subject, { ...subject, id: 9, nsfw: true }, { ...subject, id: 10, platform: "小说" }] };
  const withMature = mockSite({ [path]: response }, {}, true);
  expect((await plugin.search.query("", {}, null, withMature.ctx)).items.map((i) => i.id)).toEqual(["305429", "9"]);
  expect(withMature.calls.map((c) => c.path)).toEqual(["search/subjects?viewer&limit=20&offset=0", path]);
  const withoutMature = mockSite({ [path]: response });
  expect((await plugin.search.query("", {}, null, withoutMature.ctx)).items.map((i) => i.id)).toEqual(["305429"]);
  expect(withoutMature.calls).toHaveLength(1);
});

test("volumes and English titles are detected", () => {
  expect(["進撃の巨人 (22)", "ONE PIECE 第3巻", "Coral's Reef Vol. 2", "ルックバック"].map((name) => isVolume({ name }))).toEqual([true, true, true, false]);
  expect(isVolume({ name: "20世紀少年 1", series: true })).toBe(false);
  const englishNameOf = (...value: object[]) => englishName({ name: "漫画", infobox: [{ key: "别名", value }] });
  expect(englishNameOf({ v: "Yagate Kimi ni Naru" }, { v: "Bloom Into You" })).toBe("Bloom Into You");
  expect(englishNameOf({ v: "Yagate Kimi ni Naru" })).toBe("Yagate Kimi ni Naru");
  expect(englishNameOf({ k: "印尼版", v: "Lee Doona!" }, { v: "漫" })).toBeUndefined();
});

test("isRomanized is fast for long titles", () => {
  expect(["Sousou no Frieren", "Shingeki no Kyojin", "Kin'yōbi", "nna", "Honya!", "n", "Bloom", "", "- a"].map(isRomanized)).toEqual([false, true, true, true, true, true, false, false, false]);
  const start = Date.now();
  expect(isRomanized(`${"na".repeat(500)}x`)).toBe(false);
  expect(isRomanized(`${"Sono Kanojo no ".repeat(50)}Bisque`)).toBe(false);
  expect(Date.now() - start).toBeLessThan(100);
});

test("ranking rows show rank, both titles and details", async () => {
  const rankedSubject = { ...subject, eps: 140, rating: { rank: 47, score: 8.73, total: 1931 }, infobox: [{ key: "作者", value: "山田鐘人（原作）" }, { key: "出版社", value: "小学館" }] };
  const otherSubjects = [{ ...rankedSubject, id: 1, platform: "小说" }, { ...rankedSubject, id: 2, name: "葬送のフリーレン (3)", series: false }];
  const { ctx, calls } = mockSite({ "subjects": { total: 3, data: [otherSubjects[0], rankedSubject, otherSubjects[1]] } });
  const { component } = await plugin.section({ id: "home" }, "rated", {}, null, ctx);
  expect(component).toMatchObject({ type: "series", layout: "ranking", items: [{
    rank: 47, title: "葬送的芙莉莲", originalTitle: "葬送のフリーレン", subtitle: "140话 / 2020-08-18 / 山田鐘人 / 小学館", stats: [{ value: "8.7" }, { value: "(1931人评分)" }],
  }] });
  expect((component as any).items).toHaveLength(1);
  // Searching by the tag for manga would miss series without tags.
  expect(calls).toHaveLength(1);
  expect(calls[0].query).toMatchObject({ cat: 1001, sort: "rank" });
});

test("series page shows scores, lists, volumes and characters", async () => {
  const images = { common: "https://x/v.jpg", medium: "https://x/m.jpg" };
  const loadSeries = async (characters: object[]) => await plugin.series("305429", mockSite({
    "subjects/305429": { ...subject, tags: [{ name: "治愈", count: 12 }], rating: { rank: 47, score: 8.7, total: 4, count: { 1: 1, 10: 3 } }, collection: { doing: 5, wish: 2 } },
    "subjects/305429/persons": [], "subjects/305429/characters": characters,
    "subjects/305429/subjects": [2, 1].map((n) => ({ id: n, type: 1, name: `葬送のフリーレン (${n})`, relation: "单行本", images })),
  }).ctx) as SeriesForm;
  expect((await loadSeries([])).characters).toEqual([]);
  const form = await loadSeries([{ id: 2, name: "B", relation: "配角", images }, { id: 1, name: "A", relation: "主角", images }]);
  expect(form).toMatchObject({
    language: "zh-Hans", tags: [{ text: "治愈", count: "12" }], score: { votes: 4, counts: [{ label: "10", count: 3 }, { label: "1", count: 1 }] }, readers: 7,
    lists: [{ status: "planned" }, { status: "reading" }], characters: [{ name: "A", detail: "主角", image: images.medium }, { name: "B" }], extras: [{ id: "volumes", component: { items: [{ caption: "第 1 卷" }, { caption: "第 2 卷" }] } }],
  });
});
