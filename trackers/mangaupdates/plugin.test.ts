// The shapes come from MangaUpdates' API description and the public lists on it, December 2026.
import { expect, test } from "bun:test";
import { hideSpoilers } from "../../shared/text";
import type { Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import { numberOf } from "./api";
import { languageOf, readDescription } from "./description";
import { publication } from "./mapping";
import comments from "../../comments/mangaupdates/plugin";
import plugin from "./plugin";

const FRIEREN = "66296374554";
const series = (id: number, extra = {}) => ({
  series_id: id, title: "Sousou no Frieren", type: "Manga", genres: [{ genre: "Fantasy" }, { genre: "Shounen" }], bayesian_rating: 8.6, latest_chapter: 147, status: "15 Volumes (Hiatus)",
  associated: [{ title: "Frieren at the Funeral" }], ...extra,
});
const LISTS = [{ list_id: 0, title: "Reading List", type: "read" }, { list_id: 101, title: "Best", type: "read", custom: true }];
const saved: Tracking = { status: "reading", chapter: "59", volume: "6", score: 9.5, lists: [] };

/** `entry` is what the library has of a series, `pages` what is on each list. */
function site({ entry, rating, pages = {}, known = [series(Number(FRIEREN))] }: { entry?: any; rating?: number; pages?: Record<string, any>; known?: any[] }) {
  const calls: any[] = [], made: any[] = [];
  const fail = () => { throw Object.assign(new Error("404"), { status: 404 }); };
  const answer = (url: string, { method = "GET", body }: any = {}): any => {
    const path = url.replace("https://api.mangaupdates.com/v1", "");
    calls.push([method, path, body && JSON.parse(body)]);
    if (path === "/lists") return method === "GET" ? [...LISTS, ...made] : made.push({ list_id: 102, custom: true, ...JSON.parse(body) });
    if (path.startsWith("/lists/series/") && method === "GET") return entry ?? fail();
    if (path.includes("/rating")) return rating ? { rating } : {};
    if (path.endsWith("/search")) return pages[path] ?? { total_hits: 0, results: [] };
    if (path.startsWith("/series/")) return known.find((s) => path === `/series/${s.series_id}`) ?? fail();
    return { status: "success" };
  };
  const http = { json: async (url: string, o: any) => answer(url, o), request: async (url: string, o: any) => ({ body: JSON.stringify(answer(url, o)) }) };
  const memo = (_: string, __: number, compute: () => unknown) => compute();
  return { calls, sent: () => calls.filter(([method]) => method !== "GET"), ctx: { locale: "en", settings: { matureContent: false }, http, memo } as unknown as Context };
}
const entry = (list_id = 0, list_type = "read") => ({ series: { id: Number(FRIEREN) }, list_id, list_type, status: { volume: 6, chapter: 59 } });

test("lists every list, without novels", async () => {
  const { ctx } = site({
    known: [series(Number(FRIEREN)), series(20839856266, { type: "Novel" })],
    pages: {
      "/lists/0/search": { total_hits: 30, list: { type: "read" }, results: [
        { record: { series: { id: Number(FRIEREN), title: "Sousou no Frieren" }, list_id: 0, status: { volume: 6, chapter: 59 }, time_added: { as_rfc3339: "2026-01-01T00:00:00Z" } }, metadata: { user_rating: 9.5 } },
        { record: { series: { id: 5, title: "Something (Novel)" }, status: {} } },
        { record: { series: { id: 20839856266, title: "Sneaky" }, status: {} } },
        { record: { series: { id: 30839856266, title: "Deleted" }, status: {} } },
      ] },
      // Like in the answers for public lists.
      "/lists/101/search": { total_hits: 1, list: { type: "wish" }, results: [{ series_id: Number(FRIEREN), series_title: "Sousou no Frieren", volume: 0, chapter: 0, metadata: { user_rating: null } }] },
    },
  });
  const first = await plugin.library.list(null, ctx);
  expect(first.cursor).toBe("2 0,101");
  expect(first.entries).toHaveLength(1);
  expect(first.entries[0]).toMatchObject({
    item: { id: FRIEREN, genres: ["Shounen", "Fantasy"], chapter: "147", otherTitles: ["Frieren at the Funeral"], facets: { Type: "Manga", Publication: "Hiatus" } },
    tracking: saved, addedAt: "2026-01-01T00:00:00Z",
  });
  expect((await plugin.library.list("2 0,101", ctx)).cursor).toBe("1 101");
  const last = await plugin.library.list("1 101", ctx);
  expect(last.cursor).toBeNull();
  expect(last.entries[0]!.tracking).toEqual({ status: "planned", chapter: null, volume: null, score: null, lists: ["Best"] });
  expect(await plugin.library.lists(ctx)).toEqual(["Best"]);
});

test("reads an entry, and null without one", async () => {
  expect(await plugin.library.get(FRIEREN, site({ entry: entry(), rating: 9.5 }).ctx)).toEqual(saved);
  expect(await plugin.library.get(FRIEREN, site({ entry: entry(4, "hold") }).ctx)).toEqual({ ...saved, status: "onHold", score: null });
  expect(await plugin.library.get(FRIEREN, site({}).ctx)).toBeNull();
});

test("saves in one change, and keeps someone's own list", async () => {
  const save = async (wanted: Partial<Tracking>, list = 0) => {
    const { ctx, sent } = site({ entry: entry(list), rating: 9.5 });
    const current = await plugin.library.get(FRIEREN, ctx);
    await plugin.library.save(FRIEREN, { ...current!, ...wanted }, current, ctx);
    return sent();
  };
  const update = (list_id: number, status: unknown) => ["POST", "/lists/series/update", [{ series: { id: Number(FRIEREN) }, list_id, status }]];
  const rating = `/series/${FRIEREN}/rating?own`;
  expect(await save({ ...saved, chapter: "60.5" })).toEqual([update(0, { chapter: 60, volume: 6 })]);
  expect(await save({ chapter: "60" }, 101)).toEqual([update(101, { chapter: 60, volume: 6 })]);
  expect(await save({ status: "dropped" }, 101)).toEqual([update(3, { chapter: 59, volume: 6 })]);
  // Onto one of their own, onto a new one, and back to where everyone's are.
  expect(await save({ lists: ["Best"] })).toEqual([update(101, { chapter: 59, volume: 6 })]);
  expect(await save({ lists: ["Later"], status: "onHold" })).toEqual([["POST", "/lists", { title: "Later", type: "hold" }], update(102, { chapter: 59, volume: 6 })]);
  expect(await save({ lists: [] }, 101)).toEqual([update(0, { chapter: 59, volume: 6 })]);
  expect(await save({ ...saved, chapter: "Extra" })).toEqual([]);
  // The next chapter doesn't say its volume. The one on the site stays.
  expect(await save({ ...saved, chapter: "60", volume: null })).toEqual([update(0, { chapter: 60, volume: 6 })]);
  expect(await save({ ...saved, volume: null })).toEqual([update(0, { chapter: 59, volume: 0 })]);
  expect(await save({ ...saved, chapter: null, volume: null })).toEqual([update(0, { chapter: 0, volume: 0 })]);
  expect(await save({ ...saved, score: 8 })).toEqual([["PUT", rating, { rating: 8 }]]);
  expect(await save({ ...saved, score: null })).toEqual([["DELETE", rating, undefined]]);
  expect(await save(saved)).toEqual([]);
});

test("adds and removes", async () => {
  const none = site({});
  await plugin.library.save(FRIEREN, { status: "planned", chapter: null, volume: null, score: null }, null, none.ctx);
  await plugin.library.remove(FRIEREN, none.ctx);
  expect(none.sent()).toEqual([["POST", "/lists/series", [{ series: { id: Number(FRIEREN) }, list_id: 1, status: {} }]]]);
  const some = site({ entry: entry() });
  await plugin.library.remove(FRIEREN, some.ctx);
  expect(some.sent()).toEqual([["POST", "/lists/series/delete", [Number(FRIEREN)]]]);
});

test("numbers from addresses", () => {
  expect(numberOf("ugf5dzu")).toBe(FRIEREN);
  expect(numberOf(FRIEREN)).toBe(FRIEREN);
  expect(() => numberOf("33")).toThrow("old address");
});

test("status and languages that people typed", () => {
  expect(["15 Volumes (Hiatus)", "3 Volumes (Complete)\nS2 (Ongoing)", "Season 1\n12 Chapters (Ongoing)", "2 Volumes (Discontinued)", ""].map(publication)).toEqual(["hiatus", "completed", "releasing", "cancelled", undefined]);
  expect([languageOf("葬送のフリーレン"), languageOf("장송의 프리렌"), languageOf("葬送的芙莉莲", "ja"), languageOf("我独自升级", "zh"), languageOf("Když (Czech)"), languageOf("Frieren (Movie)")]).toEqual(["ja", "ko", null, "zh", "cs", null]);
});

test("takes the links out of a description", () => {
  const { text, links } = readDescription(
    "A story:  \nabout [one](https://www.mangaupdates.com/series/ugf5dzu).\n\n**Original Webtoon:**  \n[Daum](https://daum.net/a_(b)), [KakaoPage](https://page.kakao.com/1)\n\n**Official Translations:**  \n"
      + "[English](https://www.viz.com/x), Korean ([RIDI](https://ridibooks.com/1), [MrBlue](https://mrblue.com/1)), [French](https://www.ono.live/x)\n- S.Chinese: [AC.QQ](https://ac.qq.com/1)\n\nNote: Won a prize.",
    "ko",
  );
  expect(text).toBe("A story:\nabout one.\n\nNote: Won a prize.");
  expect(links.map((l) => [l.group, l.name, l.language])).toEqual([
    ["Raws", "Daum", "ko"], ["Raws", "KakaoPage", "ko"], ["English", "VIZ", "en"], ["Raws", "RIDI", "ko"], ["Raws", "MrBlue", "ko"], ["Other Languages", "Ono", "fr"], ["Other Languages", "AC.QQ", "zh-hans"],
  ]);
  expect(links[0]!.url).toBe("https://daum.net/a_(b)");
});

test("releases have their groups, and each series once", async () => {
  const release = (id: number, title: string, chapter: string, extra = {}) =>
    ({ record: { title, volume: "3", chapter, groups: [{ name: "Some &amp; Group", group_id: 7 }, { name: "Nobody" }], time_added: { as_rfc3339: "2026-12-23T00:00:00Z" }, ...extra }, metadata: { series: { series_id: id, title } } });
  const { ctx, calls } = site({ pages: { "/releases/search": { total_hits: 4, results: [
    release(Number(FRIEREN), "Sousou no Frieren", "148"), release(Number(FRIEREN), "Sousou no Frieren", "147"), release(5, "Something (Novel)", "1"),
  ] } } });
  const { component, cursor } = await plugin.section({ id: "releases" }, "releases", {}, null, ctx) as any;
  expect(component).toMatchObject({ type: "series", layout: "updates", days: true });
  expect(component.items).toHaveLength(1);
  expect(component.items[0]).toMatchObject({ id: FRIEREN, chapter: "Vol. 3 Ch. 148", by: [{ text: "Some & Group", action: { page: { id: "group", params: { id: "7" } } } }, { text: "Nobody" }] });
  expect(component.items[0].by[1].action).toBeUndefined();
  expect(calls.filter(([, path]) => path.startsWith("/series/"))).toHaveLength(1);
  expect(cursor).toBeNull();
});

test("comments hide spoilers, and can be found useless", async () => {
  const comment = { record: { subject: "Why", content: "Good.\n\n>! He dies\n> twice\n\nRead it.", useful: -1, author: { user_info: { username: "reader" } }, time_added: {} }, metadata: { author_series_rating: 9 } };
  const { ctx } = site({ pages: { [`/series/${FRIEREN}/comments/search`]: { total_hits: 1, results: [comment] } } });
  const { id } = (await comments.thread("ugf5dzu", null, ctx))!;
  expect((await comments.comments(id, null, ctx)).comments[0]).toMatchObject({ author: "reader", title: "Why", score: "9/10", likes: -1, text: "Good.\n\n||He dies\ntwice||\n\nRead it." });
  expect(hideSpoilers("> only a quote")).toBe("> only a quote");
});

test("a series has only what there is", async () => {
  const bare = await plugin.series(FRIEREN, site({}).ctx) as SeriesForm;
  expect(bare).toMatchObject({ id: FRIEREN, status: "hiatus", licensed: false, lists: [], tags: [], extras: [] });
  expect(bare.started).toBeUndefined();
  expect(Object.keys(bare.parts!)).toEqual(["tags", "releases"]);

  const rank = { position: { week: 59, year: 3 }, old_position: { week: 42, year: 5000 }, lists: { reading: 1517, wish: 20 } };
  const known = [series(Number(FRIEREN), { rank, licensed: true, year: "2020", recommendations: [{ series_id: 9, series_name: "Mushishi", weight: 2 }] })];
  const full = await plugin.series("ugf5dzu", site({ known }).ctx) as SeriesForm;
  expect(full).toMatchObject({ kind: { text: "Manga" }, score: { value: "8.6" }, started: "2020", latestChapter: "147", licensed: true });
  expect((full.extras![0]!.component as any).items).toEqual([{ label: "Week", value: "#59", change: -17 }, { label: "Year", value: "#3", change: undefined }]);
  expect(full.lists).toEqual([{ status: "reading", title: undefined, count: 1517 }, { status: "planned", title: "Wish list", count: 20 }]);
  expect(full.parts!.recommended!.load).toBe(`recommended:${FRIEREN}`);
});
