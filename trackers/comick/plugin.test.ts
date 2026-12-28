// The responses follow Comick's OpenAPI document, version 1.1.0.
import { expect, test } from "bun:test";
import type { Context, Tracking } from "../../sdk/vendetta";
import plugin from "./plugin";
import { linkRows } from "./sites";

const entry = {
  hid: "aB3dE5gH", title: "Romaji Name", slug: "name", media_type: "manga", status: 3, status_name: "on_hold", rating: 7.5,
  progress: { unit: "chapter", hid: null, number: "12.5", volume: null }, followed_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-02-01T00:00:00Z", progressed_at: null, publication_status: 1, bayesian_rating: 8.1, cover_url: "https://x/y.jpg",
  country: "kr", last_released_at: "2026-03-01T00:00:00Z", last_released_number: "51",
  titles: [{ title: "English Name", lang: "en", is_default: true }], url: "https://comick.dev/comic/name", continue_entry: null,
};
const saved: Tracking = { status: "onHold", chapter: "12.5", volume: null, score: 7.5 };

function mockSite(response: unknown) {
  const calls: any[] = [];
  const respond = async (url: string, options: any = {}) => {
    calls.push({ url: url.replace("https://api.comick.dev/integrations/v1", ""), ...options, body: options.body && JSON.parse(options.body) });
    if (response instanceof Error) throw response;
    return response;
  };
  return { calls, ctx: { locale: "en", http: { json: respond, request: respond } } as unknown as Context };
}

test("library lists entries", async () => {
  const { ctx } = mockSite({ data: [entry], next_cursor: "n" });
  const page = await plugin.library!.list(null, ctx);
  expect(page.cursor).toBe("n");
  expect(page.entries[0]).toMatchObject({ item: { id: "aB3dE5gH", title: "English Name", country: "KR", titles: { english: "English Name" }, otherTitles: ["Romaji Name", "English Name"], subtitle: "Manhwa", chapter: "51", facets: { Type: "Manhwa", Publication: "Ongoing" } }, tracking: saved });
});

test("a cover without a name comes from the series", async () => {
  const urls: string[] = [];
  const respond = async (url: string) => {
    urls.push(url);
    if (url.endsWith("/v1.0/comic/fails/")) throw new Error();
    if (url.includes("/v1.0/comic/")) return { comic: { md_covers: [{ b2key: "abc.webp" }] } };
    return { data: [entry, { ...entry, hid: "nameless", cover_url: "https://meo.comick.pictures/-s.jpg" }, { ...entry, hid: "fails", cover_url: null }] };
  };
  const page = await plugin.library!.list(null, { locale: "en", http: { json: respond } } as unknown as Context);
  expect(page.entries.map((e) => e.item.cover)).toEqual(["https://x/y.jpg", "https://meo.comick.pictures/abc-s.jpg", undefined]);
  expect(urls).toHaveLength(3);
});

test("a missing entry is null, other errors are thrown", async () => {
  const failWith = (status: number) => mockSite(Object.assign(new Error(), { status })).ctx;
  expect(await plugin.library!.get("x", failWith(404))).toBeNull();
  expect(plugin.library!.get("x", failWith(503))).rejects.toThrow();
  expect(await plugin.library!.get("x", mockSite({ data: entry }).ctx)).toEqual(saved);
});

test("saving sends only changed fields, so that an imported decimal score isn't rounded", async () => {
  const { ctx, calls } = mockSite({});
  await plugin.library!.save("x", { ...saved, chapter: "13" }, saved, ctx);
  await plugin.library!.save("x", { status: "planned", chapter: null, volume: null, score: null }, null, ctx);
  await plugin.library!.save("x", { ...saved, chapter: null, score: 9 }, saved, ctx);
  expect(calls.map((c) => [c.method, c.body])).toEqual([
    ["PATCH", { progress: { number: "13", volume: null } }],
    ["PUT", { status: 5 }],
    ["PATCH", { progress: null, rating: 9 }],
  ]);
});

test("chapter uploads have groups and stats", async () => {
  const chapter = {
    hid: "5N_wGCXG", chap: "200.5", title: "", vol: null, lang: "en", created_at: "2024-07-13T07:26:03+02:00", up_count: 2094,
    group_name: ["somescans"], md_chapters_groups: [{ md_groups: { title: "Some Scans", slug: "some-scans", official: false } }],
  };
  const { ctx } = mockSite({ checkVol2Chap1: false, chapters: [chapter, { ...chapter, chap: null, vol: "3", md_chapters_groups: [], group_name: ["Official"], up_count: 0 }] });
  const { uploads } = await plugin.chapters("aB3dE5gH", "en", ctx);
  expect(uploads[0]).toMatchObject({ number: "200.5", groups: [{ name: "Some Scans", page: { id: "group", title: "Some Scans", params: { slug: "some-scans" } } }], official: false, releasedAt: "2024-07-13T05:26:03.000Z", stats: [{ value: "2.1k" }] });
  expect(uploads[0]!.title).toBeUndefined();
  expect(uploads[1]).toMatchObject({ volume: "3", groups: ["Official"], official: true, stats: [] });
});

test("covers are labelled with volume and language", async () => {
  const { ctx } = mockSite({ comic: { slug: "name" }, md_covers: [{ b2key: "zevXM.jpg", vol: "4.1", locale: "en" }, { b2key: "x.webp", vol: null, locale: null }] });
  expect(await plugin.covers("aB3dE5gH", ctx)).toEqual([
    { image: "https://meo.comick.pictures/zevXM.jpg", thumbnail: "https://meo.comick.pictures/zevXM-s.jpg", label: "Volume 4.1 · English" },
    { image: "https://meo.comick.pictures/x.webp", thumbnail: "https://meo.comick.pictures/x-s.jpg", label: undefined },
  ]);
});

test("previews leave out spoilers, and tags leave out mature ones", async () => {
  const respond = async (url: string) => {
    if (url.endsWith("/previews")) return { previews: [{ b2key: "a/0.jpg", spoiler: false }, { b2key: "a/1.jpg", spoiler: true }] };
    return url.includes("/genre") ? [] : { comic: { hid: "x", slug: "x", md_titles: [], mu_comic_categories: [{ score: 48, mu_categories: { title: "Level System", slug: "level-system" } }, { score: 9, mu_categories: { title: "Nudity", slug: "nudity" } }] } };
  };
  const ctx = { locale: "en", settings: { matureContent: false, own: {} }, memo: (_: string, __: number, compute: () => unknown) => compute(), http: { json: respond, request: respond } } as unknown as Context;
  const page = await plugin.series("x", ctx) as any;
  const pageWithMature = await plugin.series("x", { ...ctx, settings: { ...ctx.settings, matureContent: true } }) as any;
  expect(pageWithMature.tags.map((t: any) => t.text)).toEqual(["Level System", "Nudity"]);
  expect(page.samples).toEqual([{ image: "https://meo.comick.pictures/a/0-s.jpg", full: "https://meo.comick.pictures/a/0.jpg" }]);
  expect(page.tags).toMatchObject([{ text: "Level System", count: "48" }]);
});

test("links are grouped by language and type", () => {
  const rows = linkRows({
    al: "1", mu: "n50wl4o", engtl: "https://tapas.io/series/x",
    urls: { raw: [{ url: "https://comic.naver.com/a", lang: "ko" }], othertl: [
      { url: "https://www.webtoons.com/fr/a", lang: "fr" }, { url: "https://www.webtoons.com/fr/b", lang: "fr" }, { url: "https://th.kakaowebtoon.com/a", lang: "th" },
    ] },
    resolved_external_links: { resources: [{ url: "https://unknown.example/a" }, { url: "javascript:alert(1)" }] },
  });
  expect(rows[1]!.chips![0]!.image).toEndWith("&url=https://tapas.io");
  const names = Object.fromEntries(rows.map((r) => [r.label, r.chips!.map((c) => [c.text, c.flag, Boolean(c.image)])]));
  expect(names).toEqual({
    Raws: [["Naver Webtoon", "KR", true]],
    English: [["Tapas", "GB", true]],
    "Other Languages": [["Webtoon", "FR", true], ["Kakao Webtoon", "TH", true]],
    Trackers: [["MangaUpdates", undefined, true], ["AniList", undefined, true]],
    Resources: [["unknown.example", undefined, true]],
  });
});

test("home lists leave out mature series and unselected demographics", async () => {
  const comic = (hid: string, demographic: number | null, genres: number[] = [], content_rating = "safe") => ({ hid, title: hid, demographic, genres, content_rating });
  const comics = [comic("shounen", 1), comic("mature", 1, [3], "suggestive"), comic("erotica", 1, [], "erotica"), comic("shoujo", 2), comic("seinen", 3), comic("unstated", null)];
  const loadHome = async (own: Record<string, boolean>, matureContent = false, demographic = "all") => {
    let gender: unknown;
    const json = async (url: string, options: any) => {
      if (url.includes("/genre")) return [];
      if (url.endsWith("/chapter/")) gender = options.query.gender;
      if (url.endsWith("/chapter/")) return options.query.page > 1 ? [] : comics.map((c) => ({ md_comics: c }));
      return { news: comics, completions: [], recentReviews: [], recentCustomLists: [], trending: { 7: comics } };
    };
    const ctx = { locale: "en", settings: { matureContent, own }, memo: (_: string, __: number, compute: () => unknown) => compute(), http: { json } } as unknown as Context;
    const ids = async (id: string, selected = {}) => ((await plugin.section({ id: "home" }, id, selected, null, ctx)).component as any).items.map((i: any) => i.id);
    const updateIds = await ids("updates", { demographic });
    if (demographic === "all") for (const id of ["trending", "latest"]) expect(await ids(id)).toEqual(updateIds);
    return [updateIds, gender];
  };
  expect(await loadHome({})).toEqual([["shounen", "shoujo", "seinen", "unstated"], undefined]);
  expect((await loadHome({}, true))[0]).toHaveLength(6);
  expect(await loadHome({ shoujo: false, josei: false, unstated: false })).toEqual([["shounen", "seinen"], 1]);
  expect(await loadHome({ shounen: false, seinen: false, josei: false })).toEqual([["shoujo", "unstated"], 2]);
  expect(await loadHome({ shounen: false })).toEqual([["shoujo", "seinen", "unstated"], undefined]);
  expect(await loadHome({ shounen: false }, false, "1")).toEqual([["shounen"], 1]);
});

test("group page merges chapters into releases", async () => {
  const upload = (slug: string, chap: string | null, lang = "en") => ({ chap, vol: chap ? null : "2", hid: `${slug}${chap}`, lang, created_at: "2026-12-24T22:13:28.679Z", md_comics: { slug } });
  const pages = [
    [upload("a", "9 - 10"), upload("a", "8"), upload("a", "7.5"), upload("b", "1"), upload("a", "7", "es"), upload("mature", "1"), upload("gone", "1")],
    [upload("b", null)],
  ];
  const comics = [["b", "jp", 5], ["a", "kr", 9], ["mature", "kr", 7], ["gone", "kr", 1]].map(([slug, country, user_follow_count]) => ({ slug, country, user_follow_count }));
  const json = async (url: string, { query }: any = {}) => {
    if (url.includes("/genre")) return [];
    if (url.endsWith("/rating")) throw new Error("not today");
    const slug = url.split("/").at(-2)!;
    if (slug === "gone") throw Object.assign(new Error(), { status: 404 });
    if (url.includes("/v1.0/comic/")) return { comic: { hid: `id-${slug}`, slug, title: slug, country: slug === "b" ? "jp" : "kr", content_rating: "safe", md_comic_md_genres: [{ md_genres: slug === "mature" ? { name: "Mature", slug: "mature" } : { name: "Drama", slug: "drama" } }] } };
    return { comics, chapters: pages[query.page - 1], total: 8, limit: 6, group: { title: "G", chapter_count: 8, follow_count: 1200 } };
  };
  const list = async (selected: Record<string, string>, matureContent = false) => {
    const ctx = { locale: "en", settings: { matureContent, own: {} }, memo: (_: string, __: number, compute: () => unknown) => compute(), http: { json } } as unknown as Context;
    const ref = { id: "group", params: { slug: "g" } };
    const firstPage = await plugin.section(ref, "groupReleases", selected, null, ctx) as any;
    const numbers = (await plugin.section(ref, "groupNumbers", {}, null, ctx) as any).component.items.map((i: any) => i.value);
    expect(numbers).toEqual(["4", "8", "1.2k"]);
    expect(firstPage.cursor).toBeNull();
    return firstPage.component.items.map((i: any) => [i.id, i.chapter, i.subtitle, i.mature]);
  };
  const [releaseA, releaseB, spanishRelease, volumeRelease] = [["id-a", "Ch. 7.5–10", "Manhwa", false], ["id-b", "Ch. 1", "Manga", false], ["id-a", "Ch. 7", "Manhwa · Spanish", false], ["id-b", "Vol. 2", "Manga", false]];
  expect(await list({})).toEqual([releaseA, releaseB, spanishRelease, volumeRelease]);
  expect(await list({}, true)).toEqual([releaseA, releaseB, spanishRelease, ["id-mature", "Ch. 1", "Manhwa", true], volumeRelease]);
  expect(await list({ origin: "Manga" })).toEqual([releaseB, volumeRelease]);
  expect((await list({ show: "series" }, true)).map((i: any) => i[0])).toEqual(["id-a", "id-mature", "id-b"]);
});

test("custom lists can be browsed, searched and sorted", async () => {
  let recentQuery: any;
  const lists = [["mine", "safe", 2], ["other", "safe", 1], ["hot", "erotica", 3], ["empty", "safe", 0]].map(([slug, content_rating, follows_count]) => ({ slug, title: slug, content_rating, follows_count, follow_count: 1, user_id: "u" }));
  const json = async (url: string, { query }: any = {}) => {
    if (url.includes("/genre")) return [];
    if (url.endsWith("/follows")) return query.custom_list === "mine" ? [
      { type: 5, created_at: "2026-03-01", chap: "1", md_comics: { hid: "z", title: "Z", content_rating: "safe", last_chapter: 5, uploaded_at: "2026-04-01" } },
      { type: 1, read_at: "2026-02-01", score: null, reviews: { rating: "8" }, md_chapters2: { chap: "12" }, md_comics: { hid: "x", title: "X", content_rating: "safe", last_chapter: 40, uploaded_at: "2026-05-01" } },
      { type: 1, md_comics: { hid: "y", title: "Y", content_rating: "erotica" } },
    ] : [];
    if (url.endsWith("/list/list")) return lists;
    if (url.endsWith("/list/recent")) recentQuery = query;
    if (url.endsWith("/list/recent")) return query.q === "nothing" ? [] : lists;
    return { traits: { username: "Someone" } };
  };
  const ctx = { locale: "en", settings: { matureContent: false, own: {} }, memo: (_: string, __: number, compute: () => unknown) => compute(), http: { json } } as unknown as Context;
  const loadSection = async (id: string, slug = "mine", selected = {}) => (await plugin.section({ id: "list", params: { user: "u", slug } }, id, selected, null, ctx)).component as any;
  expect((await loadSection("allLists")).items.map((l: any) => [l.title, l.source])).toEqual([["mine", "2 series · 1 follower"], ["other", "1 series · 1 follower"]]);
  expect(recentQuery).toMatchObject({ sort: "updated_at", page: 1 });
  const loadAllLists = async (selected: Record<string, string>) => (await plugin.section({ id: "lists" }, "allLists", selected, null, ctx)).component as any;
  await loadAllLists({ q: " cats ", type: "manhwa", genre: "drama", demographic: "2" });
  expect(recentQuery).toMatchObject({ q: "cats", sort: "best_match", types: "manhwa", genres_in: "drama", demographics: "2" });
  expect(recentQuery.accept_erotic_content).toBeUndefined();
  expect((await loadAllLists({ q: "nothing", sort: "created_at" })).title).toBe("No Lists Found");
  expect(await loadSection("listAbout")).toMatchObject({ layout: "intro", title: "mine", note: "2 series · 1 follower", by: [{ text: "Someone", action: { page: { id: "listsOf", params: { user: "u" } } } }] });
  expect((await loadSection("listSeries")).items.map((i: any) => [i.id, i.progress])).toEqual([
    ["x", { status: "reading", chapter: "12", total: "40", score: "8", updatedAt: "2026-05-01" }],
    ["z", { status: "planned", chapter: undefined, total: "5", score: undefined, updatedAt: "2026-04-01" }],
  ]);
  expect((await loadSection("listSeries", "mine", { status: "5" })).items.map((i: any) => i.id)).toEqual(["z"]);
  expect((await loadSection("listSeries", "mine", { sort: "read" })).items.map((i: any) => i.id)).toEqual(["z", "x"]);
  expect((await loadSection("listSeries", "hot")).button.action.url).toBe("https://comick.dev/user/u/list/hot");
  expect((await loadSection("listsOf")).items.map((l: any) => l.title)).toEqual(["mine", "other"]);
});
