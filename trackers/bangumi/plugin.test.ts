// The shapes come from Bangumi's API of December 2026.
import { expect, test } from "bun:test";
import type { Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import { englishName, isRomanised, isVolume } from "./mapping";
import plugin from "./plugin";

const collection = { subject_id: 305429, subject_type: 1, type: 4, rate: 8, ep_status: 12, vol_status: 2, updated_at: "2026-02-01T08:00:00+08:00", comment: "好看", private: true };
const subject = {
  id: 305429, type: 1, name: "葬送のフリーレン", name_cn: "葬送的芙莉莲", platform: "漫画", series: true, nsfw: false, date: "2020-08-18", eps: 0, summary: "",
  images: { common: "https://x/y.jpg", large: "https://x/z.jpg" }, meta_tags: ["日本", "漫画", "少年", "奇幻", "连载中"], tags: [],
  infobox: [{ key: "别名", value: [{ v: "葬送者芙莉莲" }, { v: "Sousou no Frieren" }, { k: "美版", v: "Frieren: Beyond Journey's End" }] }],
};
const slim = { id: 305429, type: 1, name: subject.name, name_cn: subject.name_cn, eps: 140, tags: [{ name: "漫画", count: 9 }] };
const saved: Tracking = { status: "onHold", chapter: "12", volume: "2", score: 8, note: "好看", private: true };

/** Answers by the end of the address. */
function site(answers: Record<string, unknown>, own = {}, matureContent = false) {
  const calls: any[] = [];
  const answer = async (url: string, options: any = {}) => {
    const path = url.replace("https://api.bgm.tv/v0/", "");
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) });
    if (!(path in answers)) throw Object.assign(new Error(path), { status: 404 });
    if (answers[path] instanceof Error) throw answers[path];
    return answers[path];
  };
  const memo = (_: string, __: number, compute: () => unknown) => compute();
  return { calls, ctx: { locale: "en", settings: { matureContent, own }, memo, http: { json: answer, request: answer } } as unknown as Context };
}

test("lists entries without novels, also when a page is gone", async () => {
  const other = (id: number, tag: string) => ({ ...collection, subject_id: id, subject: { ...slim, id, name: `s${id}`, tags: [{ name: tag, count: 1 }] } });
  const { ctx, calls } = site({
    me: { id: 5, username: "reader one", nickname: "R" },
    "users/reader%20one/collections": { total: 60, data: [{ ...collection, subject: slim }, other(1, "轻小说"), other(2, "2020"), other(3, "漫画"), other(4, "2020")] },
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

test("writes in the chosen language", async () => {
  const answers = { "users/r/collections": { total: 1, data: [{ ...collection, subject: slim }] }, "subjects/305429": subject };
  const entry = async (own: object) => (await plugin.library.list("0 r", site(answers, own).ctx)).entries[0]!.item;
  expect(await entry({ language: "en", titles: "english" })).toMatchObject({ title: "Frieren: Beyond Journey's End", kind: "Manga", genres: ["Shounen", "Fantasy"], facets: { Type: "Manga", Status: "Ongoing" } });
  expect(await entry({ titles: "original" })).toMatchObject({ title: "葬送のフリーレン", kind: "日漫" });
});

test("a missing entry is null, other failures are not", async () => {
  const me = { username: "r" };
  expect(await plugin.library.get("1", site({ me }).ctx)).toBeNull();
  expect(plugin.library.get("1", site({ me, "users/r/collections/1": Object.assign(new Error(), { status: 500 }) }).ctx)).rejects.toThrow();
  expect(await plugin.library.get("1", site({ me, "users/r/collections/1": collection }).ctx)).toEqual(saved);
});

test("sends only what changed", async () => {
  const { ctx, calls } = site({ "users/-/collections/305429": {} });
  const save = (wanted: Tracking, current: Tracking | null) => plugin.library.save("305429", wanted, current, ctx);
  // The next chapter doesn't say its volume. The one on Bangumi stays.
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

test("says that entries can't be removed", () => {
  expect(plugin.library.remove("1", site({}, { language: "en" }).ctx)).rejects.toThrow("can't delete");
});

test("only asks as the reader for mature content, and does without", async () => {
  const path = "search/subjects?limit=20&offset=0";
  const found = { total: 2, data: [subject, { ...subject, id: 9, nsfw: true }, { ...subject, id: 10, platform: "小说" }] };
  const adult = site({ [path]: found }, {}, true);
  expect((await plugin.search.query("", {}, null, adult.ctx)).items.map((i) => i.id)).toEqual(["305429", "9"]);
  expect(adult.calls.map((c) => c.path)).toEqual(["search/subjects?viewer&limit=20&offset=0", path]);
  const usual = site({ [path]: found });
  expect((await plugin.search.query("", {}, null, usual.ctx)).items.map((i) => i.id)).toEqual(["305429"]);
  expect(usual.calls).toHaveLength(1);
});

test("tells volumes and English names", () => {
  expect(["進撃の巨人 (22)", "ONE PIECE 第3巻", "Coral's Reef Vol. 2", "ルックバック"].map((name) => isVolume({ name }))).toEqual([true, true, true, false]);
  expect(isVolume({ name: "20世紀少年 1", series: true })).toBe(false);
  const named = (...value: object[]) => englishName({ name: "漫画", infobox: [{ key: "别名", value }] });
  expect(named({ v: "Yagate Kimi ni Naru" }, { v: "Bloom Into You" })).toBe("Bloom Into You");
  expect(named({ v: "Yagate Kimi ni Naru" })).toBe("Yagate Kimi ni Naru");
  expect(named({ k: "印尼版", v: "Lee Doona!" }, { v: "漫" })).toBeUndefined();
});

test("long names don't take longer", () => {
  expect(["Sousou no Frieren", "Shingeki no Kyojin", "Kin'yōbi", "nna", "Honya!", "n", "Bloom", "", "- a"].map(isRomanised)).toEqual([false, true, true, true, true, true, false, false, false]);
  const start = Date.now();
  expect(isRomanised(`${"na".repeat(500)}x`)).toBe(false);
  expect(isRomanised(`${"Sono Kanojo no ".repeat(50)}Bisque`)).toBe(false);
  expect(Date.now() - start).toBeLessThan(100);
});

test("rows have the site's own rank, both names and its line of facts", async () => {
  const known = { ...subject, eps: 140, rating: { rank: 47, score: 8.73, total: 1931 }, infobox: [{ key: "作者", value: "山田鐘人（原作）" }, { key: "出版社", value: "小学館" }] };
  const others = [{ ...known, id: 1, platform: "小说" }, { ...known, id: 2, name: "葬送のフリーレン (3)", series: false }];
  const { ctx, calls } = site({ "subjects": { total: 3, data: [others[0], known, others[1]] } });
  const { component } = await plugin.section({ id: "home" }, "rated", {}, null, ctx);
  expect(component).toMatchObject({ type: "series", layout: "ranking", items: [{
    rank: 47, title: "葬送的芙莉莲", originalTitle: "葬送のフリーレン", subtitle: "140话 / 2020-08-18 / 山田鐘人 / 小学館", stats: [{ value: "8.7" }, { value: "(1931人评分)" }],
  }] });
  expect((component as any).items).toHaveLength(1);
  // Searching by the tag for manga would miss those without tags.
  expect(calls).toHaveLength(1);
  expect(calls[0].query).toMatchObject({ cat: 1001, sort: "rank" });
});

test("a series page has numbers, volumes and people, and only tabs with content", async () => {
  const images = { common: "https://x/v.jpg", medium: "https://x/m.jpg" };
  const form = async (characters: object[]) => await plugin.series("305429", site({
    "subjects/305429": { ...subject, tags: [{ name: "治愈", count: 12 }], rating: { rank: 47, score: 8.7, total: 4, count: { 1: 1, 10: 3 } }, collection: { doing: 5, wish: 2 } },
    "subjects/305429/persons": [], "subjects/305429/characters": characters,
    "subjects/305429/subjects": [2, 1].map((n) => ({ id: n, type: 1, name: `葬送のフリーレン (${n})`, relation: "单行本", images })),
  }).ctx) as SeriesForm;
  expect((await form([])).characters).toEqual([]);
  const full = await form([{ id: 2, name: "B", relation: "配角", images }, { id: 1, name: "A", relation: "主角", images }]);
  expect(full).toMatchObject({
    language: "zh-Hans", tags: [{ text: "治愈", count: "12" }], score: { votes: 4, counts: [{ label: "10", count: 3 }, { label: "1", count: 1 }] }, readers: 7,
    lists: [{ status: "planned" }, { status: "reading" }], characters: [{ name: "A", detail: "主角", image: images.medium }, { name: "B" }], extras: [{ id: "volumes", component: { items: [{ caption: "第 1 卷" }, { caption: "第 2 卷" }] } }],
  });
});
