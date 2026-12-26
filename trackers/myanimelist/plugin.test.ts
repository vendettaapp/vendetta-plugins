// The shapes come from https://myanimelist.net/apiconfig/references/api/v2, December 2026.
import { expect, test } from "bun:test";
import type { Component, Context, SeriesForm, Tracking } from "../../sdk/vendetta";
import plugin from "./plugin";

const manga = (id: number, more = {}) => ({
  id, title: "Sousou no Frieren", main_picture: { medium: "https://cdn/m.jpg", large: "https://cdn/l.jpg" }, media_type: "manga", status: "currently_publishing", mean: 8.7, nsfw: "white",
  alternative_titles: { synonyms: ["Frieren at the Funeral"], en: "Frieren: Beyond Journey's End", ja: "葬送のフリーレン" }, start_date: "2020-04-28", num_chapters: 0,
  genres: [{ id: 2, name: "Adventure" }, { id: 27, name: "Shounen" }], ...more,
});
const status = {
  status: "completed", is_rereading: false, num_volumes_read: 3, num_chapters_read: 21, score: 8, updated_at: "2026-11-02T10:00:00+00:00",
  start_date: "2026-01-05", finish_date: "2026-02", priority: 2, num_times_reread: 1, comments: "Lovely",
};
const kept: Tracking = {
  status: "completed", chapter: "21", volume: "3", score: 8, startedAt: "2026-01-05", finishedAt: "2026-02", rereads: 1, note: "Lovely", priority: "high",
};

/** `answers` by the start of the path; what is sent comes back as the site would keep it. */
function site(answers: Record<string, any>, matureContent = false, changed = {}) {
  const calls: { method: string; url: string; query?: any; headers?: any; body?: Record<string, string> }[] = [];
  const answer = (url: string, o: any = {}) => {
    const path = url.replace("https://api.myanimelist.net/v2", "");
    const body = o.body && Object.fromEntries(o.body.split("&").map((f: string) => f.split("=").map(decodeURIComponent)));
    calls.push({ method: o.method ?? "GET", url: path, query: o.query, headers: o.headers, body });
    if (o.method === "PATCH") return { ...status, ...body, is_rereading: body.is_rereading === "true", num_times_reread: Number(body.num_times_reread ?? 1), ...changed };
    if (o.method === "DELETE") throw Object.assign(new Error("404"), { status: 404 });
    const found = Object.keys(answers).find((start) => path.startsWith(start));
    if (!found) throw new Error(`nothing for ${path}`);
    return answers[found];
  };
  const http = { json: async (url: string, o: any) => answer(url, o), request: async (url: string, o: any) => ({ body: JSON.stringify(answer(url, o)) }) };
  const sent = () => calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.url, c.body]);
  return { calls, sent, ctx: { locale: "en", settings: { matureContent, own: {} }, http } as unknown as Context };
}

test("the list has everything that the site keeps, and no novels", async () => {
  const { ctx, calls } = site({ "/users/@me/mangalist": { data: [{ node: manga(1), list_status: status }, { node: manga(2, { media_type: "light_novel" }), list_status: status }], paging: { next: "x" } } });
  const page = await plugin.library.list(null, ctx);
  expect(page.cursor).toBe("500");
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({ item: { id: "1", title: "Frieren: Beyond Journey's End", country: "JP", titles: { english: "Frieren: Beyond Journey's End", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, facets: { Type: "Manga", Publication: "Ongoing" } }, tracking: kept });
  // Without asking for each by its name, the site leaves out notes and dates. What is for adults is in someone's own list too.
  expect(calls[0]!.query.fields).toContain("comments");
  expect(calls[0]!.query.nsfw).toBe(true);
});

test("one entry", async () => {
  const rereading = site({ "/manga/1?fields=my_list_status{": { my_list_status: { ...status, status: "reading", is_rereading: true, score: 0, comments: "", num_volumes_read: 0 } } });
  expect(await plugin.library.get("1", rereading.ctx)).toEqual({ ...kept, status: "rereading", score: null, note: null, volume: null });
  expect(await plugin.library.get("1", site({ "/manga/1?fields=my_list_status": { id: 1 } }).ctx)).toBeNull();
});

test("only what changed is sent", async () => {
  const save = async (wanted: Tracking, current: Tracking | null = kept, changed = {}) => {
    const { ctx, sent } = site({}, false, changed);
    await plugin.library.save("1", wanted, current, ctx);
    return sent().map(([method, url, body]) => (expect([method, url]).toEqual(["PATCH", "/manga/1/my_list_status"]), body));
  };
  expect(await save(kept)).toEqual([]);
  expect(await save({ ...kept, chapter: "22.5", volume: null, score: null })).toEqual([{ num_chapters_read: "22", score: "0" }]);
  expect(await save({ ...kept, startedAt: null, finishedAt: "2026-02-03", note: null, priority: "low" })).toEqual([{ start_date: "", finish_date: "2026-02-03", comments: "", priority: "0" }]);
  expect(await save({ ...kept, status: "rereading" }, kept, { status: "reading" })).toEqual([{ status: "reading", is_rereading: "true" }]);
  expect(await save({ status: "planned" }, null)).toEqual([{ status: "plan_to_read", is_rereading: "false" }]);
  // The site chose another status and counted on its own.
  expect(await save({ ...kept, rereads: 2 }, { ...kept, status: "rereading" }, { status: "reading", num_times_reread: 3 }))
    .toEqual([{ status: "completed", is_rereading: "false", num_times_reread: "2" }, { status: "completed", is_rereading: "false", num_times_reread: "2" }]);
});

test("removing what isn't there is fine", async () => {
  const { ctx, sent } = site({});
  await plugin.library.remove("1", ctx);
  expect(sent()).toEqual([["DELETE", "/manga/1/my_list_status", undefined]]);
});

test("a series", async () => {
  const m = manga(1, {
    end_date: "2026-05", rank: 20, popularity: 90, num_scoring_users: 5, num_list_users: 1200, synopsis: "An elf.\n\n[Written by MAL Rewrite]", serialization: [{ node: { id: 1, name: "Shounen Sunday" } }],
    authors: [{ node: { id: 5, first_name: "Kanehito", last_name: "Yamada" }, role: "Story" }, { node: { id: 6, first_name: "Tsukasa", last_name: "Abe" }, role: "Art" }],
    related_manga: [{ node: manga(2), relation_type: "side_story", relation_type_formatted: "Side story" }, { node: manga(3, { media_type: "novel" }), relation_type: "other", relation_type_formatted: "Other" }],
    recommendations: [{ node: manga(4), num_recommendations: 7 }, { node: manga(5, { nsfw: "black" }), num_recommendations: 1 }],
  });
  const form = await plugin.series("1", site({ "/manga/1": m }).ctx) as SeriesForm;
  expect(form).toMatchObject({
    title: "Frieren: Beyond Journey's End", otherTitle: "葬送のフリーレン", flag: "JP", description: "An elf.", authors: ["Kanehito Yamada", "Tsukasa Abe"], score: { value: "8.70", votes: 5 },
    status: "releasing", started: "2020", audience: [{ text: "Shounen" }], tags: [{ text: "Adventure" }], writers: [{ name: "Kanehito Yamada" }], artists: [{ name: "Tsukasa Abe" }],
  });
  expect(form.related!.map((r) => [r.id, r.relation, r.relationKind])).toEqual([["2", "Side story", "sideStory"]]);
  expect(form.recommended!.map((r) => [r.id, r.note, r.votes])).toEqual([["4", "7 readers", 7]]);
  expect(plugin.series("1", site({ "/manga/1": manga(1, { media_type: "novel" }) }).ctx)).rejects.toThrow("Novels");
});

test("search picks from what the site finds", async () => {
  const items = [manga(1), manga(2, { media_type: "manhwa" }), manga(3, { media_type: "manhwa", nsfw: "black" })];
  const s = site({ "/manga": { data: items.map((node) => ({ node })), paging: {} } });
  const ids = async (text: string, filters = {}) => (await plugin.search.query(text, filters, null, s.ctx)).items.map((i) => i.id);
  expect(await ids("frieren")).toEqual(["1", "2"]);
  expect(await ids("frieren", { type: { type: "select", value: "manhwa" } })).toEqual(["2"]);
  expect(await ids("ab")).toEqual([]);
  expect(await ids("", { sort: { type: "select", value: "rated" }, type: { type: "select", value: "manhwa" } })).toEqual(["2"]);
  expect(s.calls.map((c) => [c.url, c.query.q ?? c.query.ranking_type])).toEqual([["/manga", "frieren"], ["/manga", "frieren"], ["/manga/ranking", "manhwa"]]);
  // The site answers nothing without it.
  expect(s.calls.every((c) => "x-mal-client-id" in c.headers)).toBe(true);
});

test("home", async () => {
  const s = site({ "/manga/ranking": { data: [{ node: manga(1) }, { node: manga(2, { status: "finished" }) }], paging: { next: "x" } } });
  const home = plugin.page({ id: "home" });
  expect(home.sections[0]!.component).toMatchObject({ library: "history" });
  const shown = async (id: string) => (((await plugin.section({ id: "home" }, id, {}, null, s.ctx)).component as Extract<Component, { type: "series" }>).items ?? []).map((i) => i.id);
  expect([await shown("ongoing"), await shown("popular")]).toEqual([["1"], ["1", "2"]]);
  expect((await plugin.section({ id: "list", params: { list: "rated" } }, "list", {}, "50", s.ctx)).cursor).toBe("100");
});
