// The responses follow https://myanimelist.net/apiconfig/references/api/v2 as of December 2026.
import { expect, test } from "bun:test";
import type { Component, Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import plugin from "./plugin";

const manga = (id: number, more = {}) => ({
  id, title: "Sousou no Frieren", main_picture: { medium: "https://cdn/m.jpg", large: "https://cdn/l.jpg" }, media_type: "manga", status: "currently_publishing", mean: 8.7, nsfw: "white",
  alternative_titles: { synonyms: ["Frieren at the Funeral"], en: "Frieren: Beyond Journey's End", ja: "葬送のフリーレン" }, start_date: "2020-04-28", num_chapters: 0,
  genres: [{ id: 2, name: "Adventure" }, { id: 27, name: "Shounen" }], ...more,
});
const listStatus = {
  status: "completed", is_rereading: false, num_volumes_read: 3, num_chapters_read: 21, score: 8, updated_at: "2026-11-02T10:00:00+00:00",
  start_date: "2026-01-05", finish_date: "2026-02", priority: 2, num_times_reread: 1, comments: "Lovely",
};
const saved: Tracking = {
  status: "completed", chapter: "21", volume: "3", score: 8, startedAt: "2026-01-05", finishedAt: "2026-02", rereads: 1, note: "Lovely", priority: "high",
};

/** Responds by the start of the path. Saved entries are returned with `serverChanges`, like from the site. */
function mockSite(responses: Record<string, any>, matureContent = false, serverChanges = {}) {
  const calls: { method: string; url: string; query?: any; headers?: any; body?: Record<string, string> }[] = [];
  const respond = (url: string, options: any = {}) => {
    const path = url.replace("https://api.myanimelist.net/v2", "");
    const body = options.body && Object.fromEntries(options.body.split("&").map((f: string) => f.split("=").map(decodeURIComponent)));
    calls.push({ method: options.method ?? "GET", url: path, query: options.query, headers: options.headers, body });
    if (options.method === "PATCH") return { ...listStatus, ...body, is_rereading: body.is_rereading === "true", num_times_reread: Number(body.num_times_reread ?? 1), ...serverChanges };
    if (options.method === "DELETE") throw Object.assign(new Error("404"), { status: 404 });
    const matchingPath = Object.keys(responses).find((start) => path.startsWith(start));
    if (!matchingPath) throw new Error(`nothing for ${path}`);
    return responses[matchingPath];
  };
  const http = { json: async (url: string, options: any) => respond(url, options), request: async (url: string, options: any) => ({ body: JSON.stringify(respond(url, options)) }) };
  const sentRequests = () => calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.url, c.body]);
  return { calls, sentRequests, ctx: { locale: "en", settings: { matureContent, own: {} }, http } as unknown as Context };
}

test("library lists entries with all fields, without novels", async () => {
  const { ctx, calls } = mockSite({ "/users/@me/mangalist": { data: [{ node: manga(1, { authors: [{ node: { id: 5, first_name: "Kanehito", last_name: "Yamada" }, role: "Story" }] }), list_status: listStatus }, { node: manga(2, { media_type: "light_novel" }), list_status: listStatus }], paging: { next: "x" } } });
  const page = await plugin.library.list(null, ctx);
  expect(page.cursor).toBe("500");
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({ item: { id: "1", title: "Frieren: Beyond Journey's End", authors: ["Kanehito Yamada"], country: "JP", titles: { english: "Frieren: Beyond Journey's End", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, facets: { Type: "Manga", Publication: "Ongoing" } }, tracking: saved });
  // The site only returns notes and dates if they are requested. The library also contains mature series.
  expect(calls[0]!.query.fields).toContain("comments");
  expect(calls[0]!.query.nsfw).toBe(true);
});

test("an entry is read, and a missing entry is null", async () => {
  const rereading = mockSite({ "/manga/1?fields=my_list_status{": { my_list_status: { ...listStatus, status: "reading", is_rereading: true, score: 0, comments: "", num_volumes_read: 0 } } });
  expect(await plugin.library.get("1", rereading.ctx)).toEqual({ ...saved, status: "rereading", score: null, note: null, volume: null });
  expect(await plugin.library.get("1", mockSite({ "/manga/1?fields=my_list_status": { id: 1 } }).ctx)).toBeNull();
});

test("saving sends only changed fields", async () => {
  const save = async (wanted: Tracking, current: Tracking | null = saved, serverChanges = {}) => {
    const { ctx, sentRequests } = mockSite({}, false, serverChanges);
    await plugin.library.save("1", wanted, current, ctx);
    return sentRequests().map(([method, url, body]) => (expect([method, url]).toEqual(["PATCH", "/manga/1/my_list_status"]), body));
  };
  expect(await save(saved)).toEqual([]);
  expect(await save({ ...saved, chapter: "22.5", volume: null, score: null })).toEqual([{ num_chapters_read: "22", score: "0" }]);
  expect(await save({ ...saved, startedAt: null, finishedAt: "2026-02-03", note: null, priority: "low" })).toEqual([{ start_date: "", finish_date: "2026-02-03", comments: "", priority: "0" }]);
  expect(await save({ ...saved, status: "rereading" }, saved, { status: "reading" })).toEqual([{ status: "reading", is_rereading: "true" }]);
  expect(await save({ status: "planned" }, null)).toEqual([{ status: "plan_to_read", is_rereading: "false" }]);
  // The site changed the status and the reread count, which a second request corrects.
  expect(await save({ ...saved, rereads: 2 }, { ...saved, status: "rereading" }, { status: "reading", num_times_reread: 3 }))
    .toEqual([{ status: "completed", is_rereading: "false", num_times_reread: "2" }, { status: "completed", is_rereading: "false", num_times_reread: "2" }]);
});

test("removing a missing entry isn't an error", async () => {
  const { ctx, sentRequests } = mockSite({});
  await plugin.library.remove("1", ctx);
  expect(sentRequests()).toEqual([["DELETE", "/manga/1/my_list_status", undefined]]);
});

test("series page shows details, relations and recommendations", async () => {
  const fullManga = manga(1, {
    end_date: "2026-05", rank: 20, background: "Won a prize.\n\nPublished in English.", popularity: 90, num_scoring_users: 5, num_list_users: 1200, synopsis: "An elf.\n\n[Written by MAL Rewrite]\n\nIncluded one-shot:\nVolume 4: Moon", serialization: [{ node: { id: 1, name: "Shounen Sunday" } }],
    authors: [{ node: { id: 5, first_name: "Kanehito", last_name: "Yamada" }, role: "Story" }, { node: { id: 6, first_name: "Tsukasa", last_name: "Abe" }, role: "Art" }, { node: { id: 7 }, role: "Art" }],
    related_manga: [{ node: manga(2), relation_type: "side_story", relation_type_formatted: "Side story" }, { node: manga(3, { media_type: "novel" }), relation_type: "other", relation_type_formatted: "Other" }],
    recommendations: [{ node: manga(4), num_recommendations: 7 }, { node: manga(5, { nsfw: "black" }), num_recommendations: 1 }, { node: manga(6, { nsfw: "gray", genres: [{ id: 49, name: "Erotica" }] }), num_recommendations: 1 }],
    genres: [{ id: 2, name: "Adventure" }, { id: 84, name: "Eligible Titles for You Should Read This" }, { id: 27, name: "Shounen" }],
  });
  const form = await plugin.series("1", mockSite({ "/manga/1": fullManga }).ctx) as SeriesForm;
  expect(form).toMatchObject({
    title: "Frieren: Beyond Journey's End", otherTitle: "葬送のフリーレン", flag: "JP", description: "An elf.\n\nIncluded one-shot:\nVolume 4: Moon", authors: ["Kanehito Yamada", "Tsukasa Abe"], score: { value: "8.70", votes: 5 },
    status: "releasing", started: "2020", ended: "2026", genres: ["Adventure", "Shounen"], writers: [{ name: "Kanehito Yamada" }], artists: [{ name: "Tsukasa Abe" }],
  });
  const search = (id: string, value: object) => ({ type: "openSearch", filters: { [id]: value } });
  expect([form.audience, form.tags]).toEqual([
    [{ text: "Shounen", action: search("demographic", { type: "select", value: "Shounen" }) }], [{ text: "Adventure", action: search("genres", { type: "multiSelect", include: ["Adventure"] }) }],
  ] as any);
  expect(form.names!.map((g) => [g.title, g.chips.map((c) => c.text)])).toEqual([
    ["Japanese", ["葬送のフリーレン"]], ["Japanese (Romanized)", ["Sousou no Frieren"]], ["English", ["Frieren: Beyond Journey's End"]], ["Other Names", ["Frieren at the Funeral"]],
  ]);
  expect(form.extras).toEqual([{ id: "background", title: "Background", component: { type: "text", text: "Won a prize.\n\nPublished in English." } }]);
  expect(form.related!.map((r) => [r.id, r.relation, r.relationKind])).toEqual([["2", "Side story", "sideStory"]]);
  expect(form.recommended!.map((r) => [r.id, r.note, r.votes])).toEqual([["4", "7 readers", 7]]);
  expect(plugin.series("1", mockSite({ "/manga/1": manga(1, { media_type: "novel" }) }).ctx)).rejects.toThrow("Novels");
});

test("a paused series has no end, and a title in other letters isn't another title", async () => {
  const paused = manga(1, { status: "on_hiatus", end_date: "2025-10-15", title: "One Piece", alternative_titles: { synonyms: [], en: "One Piece", ja: "ONE PIECE" } });
  const form = await plugin.series("1", mockSite({ "/manga/1": paused }).ctx) as SeriesForm;
  expect([form.status, form.started, form.ended, form.otherTitle, form.altTitles]).toEqual(["hiatus", "2020", undefined, undefined, []]);
});

test("search filters the results of the site", async () => {
  const items = [manga(1), manga(2, { media_type: "manhwa" }), manga(3, { media_type: "manhwa", nsfw: "black" })];
  const mock = mockSite({ "/manga": { data: items.map((node) => ({ node })), paging: {} } });
  const ids = async (text: string, filters = {}) => (await plugin.search.query(text, filters, null, mock.ctx)).items.map((i) => i.id);
  expect(await ids("frieren")).toEqual(["1", "2"]);
  expect(await ids("frieren", { type: { type: "select", value: "manhwa" } })).toEqual(["2"]);
  expect(await ids("", { sort: { type: "select", value: "rated" }, type: { type: "select", value: "manhwa" } })).toEqual(["2"]);
  expect(mock.calls.map((c) => [c.url, c.query.q ?? c.query.ranking_type])).toEqual([["/manga", "frieren"], ["/manga", "frieren"], ["/manga/ranking", "manhwa"]]);
  // The site rejects requests without a client ID.
  expect(mock.calls.every((c) => "x-mal-client-id" in c.headers)).toBe(true);
});

const select = (value: string) => ({ type: "select" as const, value });

test("titles that the site finds too short are repeated", async () => {
  const items = [manga(1, { alternative_titles: { ja: "銀魂" } }), manga(2)];
  const { ctx, calls } = mockSite({ "/manga": { data: items.map((node) => ({ node })), paging: {} } });
  const ids = async (text: string) => (await plugin.search.query(text, {}, null, ctx)).items.map((i) => i.id);
  expect([await ids(" 銀魂 "), await ids("x".repeat(70))]).toEqual([["1"], ["1", "2"]]);
  expect(calls.map((c) => c.query.q)).toEqual(["銀魂 銀魂", "x".repeat(64)]);
});

test("genres, demographics, scores and years are filtered", async () => {
  const items = [
    manga(1), manga(2, { genres: [{ name: "Adventure" }, { name: "Drama" }], mean: 7.5, start_date: "1999" }), manga(3, { genres: [{ name: "Erotica" }], mean: undefined, start_date: undefined }),
  ];
  const ids = async (filters: any, isMature = false) =>
    (await plugin.search.query("", filters, null, mockSite({ "/manga/ranking": { data: items.map((node) => ({ node })), paging: {} } }, isMature).ctx)).items.map((i) => i.id);
  expect([await ids({}), await ids({}, true)]).toEqual([["1", "2"], ["1", "2", "3"]]);
  expect(await ids({ genres: { type: "multiSelect", include: ["Adventure"], exclude: ["Drama"] } })).toEqual(["1"]);
  expect(await ids({ genres: { type: "multiSelect", include: ["Adventure", "Drama"] } })).toEqual(["2"]);
  expect(await ids({ demographic: select("Shounen") })).toEqual(["1"]);
  expect([await ids({ score: { type: "range", min: 8 } }, true), await ids({ score: { type: "range", max: 8 } }, true)]).toEqual([["1"], ["2"]]);
  expect([await ids({ year: { type: "range", max: 1999 } }, true), await ids({ year: { type: "range", min: 2000, max: 2020 } }, true)]).toEqual([["2"], ["1"]]);
  const genres = (isMature: boolean) => (plugin.search.filters(mockSite({}, isMature).ctx).find((f) => f.type !== "note" && f.id === "genres") as any).options.map((o: any) => o.id);
  expect([genres(false).includes("Erotica"), genres(true).includes("Erotica"), genres(false).includes("Isekai")]).toEqual([false, true, true]);
});

test("the ranking of a type is sorted by users or favorites and shown in parts", async () => {
  const items = Array.from({ length: 60 }, (_, i) => manga(i, { media_type: "manhua", num_list_users: i, num_favorites: 100 - i }));
  const { ctx, calls } = mockSite({ "/manga/ranking": { data: items.map((node) => ({ node })), paging: { next: "x" } } });
  const search = async (sort: string, cursor: string | null) => {
    const { items, cursor: next } = await plugin.search.query("", { type: select("manhua"), sort: select(sort) }, cursor, ctx);
    return [items.length, items[0]!.id, next];
  };
  expect(await search("", null)).toEqual([50, "59", "0:50"]);
  expect(await search("", "0:50")).toEqual([10, "9", "500"]);
  expect([await search("favorite", null), await search("rated", null)]).toEqual([[50, "0", "0:50"], [50, "0", "0:50"]]);
  expect(calls.every((c) => c.query.ranking_type === "manhua" && c.query.limit === 500)).toBe(true);
});

test("a search for a rare combination ends", async () => {
  const { ctx, calls } = mockSite({ "/manga": { data: [{ node: manga(1) }], paging: { next: "x" } } });
  const results = await plugin.search.query("", { status: select("discontinued") }, null, ctx);
  expect([results.items, results.cursor, results.note]).toEqual([[], null, "MyAnimeList can't filter, so only its first 2000 series were checked."]);
  expect(calls.map((c) => c.query.offset)).toEqual([0, 500, 1000, 1500]);
  // Without filters, there is always a next page.
  expect((await plugin.search.query("", {}, "2000", ctx)).cursor).toBe("2050");
});

test("home lists are filtered and paged", async () => {
  const mock = mockSite({ "/manga/ranking": { data: [{ node: manga(1) }, { node: manga(2, { status: "finished" }) }], paging: { next: "x" } } });
  const home = plugin.page({ id: "home" });
  expect(home.sections[0]!.component).toMatchObject({ library: "history" });
  const shownIds = async (id: string) => (((await plugin.section({ id: "home" }, id, {}, null, mock.ctx)).component as Extract<Component, { type: "series" }>).items ?? []).map((i) => i.id);
  expect([await shownIds("ongoing"), await shownIds("popular")]).toEqual([["1"], ["1", "2"]]);
  expect((await plugin.section({ id: "list", params: { list: "rated" } }, "list", {}, "50", mock.ctx)).cursor).toBe("100");
  expect((await plugin.section({ id: "list", params: { list: "ongoing" } }, "list", {}, null, mock.ctx)).cursor).toBe("100");
});
