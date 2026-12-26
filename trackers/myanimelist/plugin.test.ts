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
    end_date: "2026-05", rank: 20, popularity: 90, num_scoring_users: 5, num_list_users: 1200, synopsis: "An elf.\n\n[Written by MAL Rewrite]", serialization: [{ node: { id: 1, name: "Shounen Sunday" } }],
    authors: [{ node: { id: 5, first_name: "Kanehito", last_name: "Yamada" }, role: "Story" }, { node: { id: 6, first_name: "Tsukasa", last_name: "Abe" }, role: "Art" }],
    related_manga: [{ node: manga(2), relation_type: "side_story", relation_type_formatted: "Side story" }, { node: manga(3, { media_type: "novel" }), relation_type: "other", relation_type_formatted: "Other" }],
    recommendations: [{ node: manga(4), num_recommendations: 7 }, { node: manga(5, { nsfw: "black" }), num_recommendations: 1 }],
  });
  const form = await plugin.series("1", mockSite({ "/manga/1": fullManga }).ctx) as SeriesForm;
  expect(form).toMatchObject({
    title: "Frieren: Beyond Journey's End", otherTitle: "葬送のフリーレン", flag: "JP", description: "An elf.", authors: ["Kanehito Yamada", "Tsukasa Abe"], score: { value: "8.70", votes: 5 },
    status: "releasing", started: "2020", audience: [{ text: "Shounen" }], tags: [{ text: "Adventure" }], writers: [{ name: "Kanehito Yamada" }], artists: [{ name: "Tsukasa Abe" }],
  });
  expect(form.related!.map((r) => [r.id, r.relation, r.relationKind])).toEqual([["2", "Side story", "sideStory"]]);
  expect(form.recommended!.map((r) => [r.id, r.note, r.votes])).toEqual([["4", "7 readers", 7]]);
  expect(plugin.series("1", mockSite({ "/manga/1": manga(1, { media_type: "novel" }) }).ctx)).rejects.toThrow("Novels");
});

test("search filters the results of the site", async () => {
  const items = [manga(1), manga(2, { media_type: "manhwa" }), manga(3, { media_type: "manhwa", nsfw: "black" })];
  const mock = mockSite({ "/manga": { data: items.map((node) => ({ node })), paging: {} } });
  const ids = async (text: string, filters = {}) => (await plugin.search.query(text, filters, null, mock.ctx)).items.map((i) => i.id);
  expect(await ids("frieren")).toEqual(["1", "2"]);
  expect(await ids("frieren", { type: { type: "select", value: "manhwa" } })).toEqual(["2"]);
  expect(await ids("ab")).toEqual([]);
  expect(await ids("", { sort: { type: "select", value: "rated" }, type: { type: "select", value: "manhwa" } })).toEqual(["2"]);
  expect(mock.calls.map((c) => [c.url, c.query.q ?? c.query.ranking_type])).toEqual([["/manga", "frieren"], ["/manga", "frieren"], ["/manga/ranking", "manhwa"]]);
  // The site rejects requests without a client ID.
  expect(mock.calls.every((c) => "x-mal-client-id" in c.headers)).toBe(true);
});

test("home lists are filtered and paged", async () => {
  const mock = mockSite({ "/manga/ranking": { data: [{ node: manga(1) }, { node: manga(2, { status: "finished" }) }], paging: { next: "x" } } });
  const home = plugin.page({ id: "home" });
  expect(home.sections[0]!.component).toMatchObject({ library: "history" });
  const shownIds = async (id: string) => (((await plugin.section({ id: "home" }, id, {}, null, mock.ctx)).component as Extract<Component, { type: "series" }>).items ?? []).map((i) => i.id);
  expect([await shownIds("ongoing"), await shownIds("popular")]).toEqual([["1"], ["1", "2"]]);
  expect((await plugin.section({ id: "list", params: { list: "rated" } }, "list", {}, "50", mock.ctx)).cursor).toBe("100");
});
