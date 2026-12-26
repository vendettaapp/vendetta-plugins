// The shapes come from AniList's GraphQL schema of December 2026.
import { expect, test } from "bun:test";
import type { Context, Tracking } from "../../sdk/vendetta";
import { brief } from "../../shared/text";
import { reviewText } from "./mapping";
import comments, { about } from "../../comments/anilist/plugin";
import plugin from "./plugin";

const entry = { id: 7, status: "PAUSED", score: 7.5, progress: 12, progressVolumes: 2, updatedAt: 1_769_904_000, createdAt: 0 };
const media = {
  id: 118586, type: "MANGA", format: "MANGA", title: { english: "Frieren", romaji: "Sousou no Frieren", native: "葬送のフリーレン" }, synonyms: ["Frieren at the Funeral"],
  coverImage: { extraLarge: "https://x/y.jpg" }, countryOfOrigin: "JP", genres: ["Adventure"], isAdult: false, tags: [], status: "RELEASING", chapters: null,
};
const nothing = { startedAt: null, finishedAt: null, rereads: null, note: null, private: false, lists: [] };
const saved: Tracking = { status: "onHold", chapter: "12", volume: "2", score: 7.5, ...nothing };

function site(...answers: unknown[]) {
  const calls: any[] = [];
  const json = async (url: string, options: any) => {
    calls.push({ url, ...JSON.parse(options.body) });
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return { data: answer };
  };
  return { calls, ctx: { locale: "en", memo: (_: string, __: number, f: () => unknown) => f(), settings: { matureContent: false }, http: { json } } as unknown as Context };
}

test("lists entries once, without novels, and only as the reader", async () => {
  const lists = [{ entries: [{ ...entry, media }, { ...entry, id: 8, media: { ...media, id: 1, format: "NOVEL" } }] }, { entries: [{ ...entry, media }] }];
  const { ctx, calls } = site({ Viewer: { id: 5, name: "reader", avatar: null } }, { MediaListCollection: { hasNextChunk: true, lists } });
  const page = await plugin.library.list(null, ctx);
  expect(page.cursor).toBe("5 2");
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({
    item: { id: "118586", title: "Frieren", country: "JP", titles: { english: "Frieren", romanized: "Sousou no Frieren", original: "葬送のフリーレン" }, facets: { Type: "Manga", Publication: "Ongoing" } },
    tracking: saved, updatedAt: "2026-02-01T00:00:00.000Z", addedAt: undefined,
  });
  expect(page.entries[0]!.item.otherTitles).toContain("Frieren at the Funeral");
  expect(calls.every((c) => c.url === "https://graphql.anilist.co/?viewer")).toBe(true);

  const next = site({ MediaListCollection: { hasNextChunk: false, lists: [] } });
  expect(await plugin.library.list("5 2", next.ctx)).toEqual({ entries: [], cursor: null });
  expect(next.calls.map((c) => c.variables)).toEqual([{ user: 5, chunk: 2 }]);
});

test("a missing entry is null, other failures are not", async () => {
  const fail = (status: number) => site(Object.assign(new Error(), { status })).ctx;
  expect(await plugin.library.get("1", fail(404))).toBeNull();
  expect(await plugin.library.get("1", site({ Media: { mediaListEntry: null } }).ctx)).toBeNull();
  expect(plugin.library.get("1", fail(500))).rejects.toThrow();
  expect(await plugin.library.get("1", site({ Media: { mediaListEntry: entry } }).ctx)).toEqual(saved);
});

test("sends only what changed", async () => {
  const { ctx, calls } = site({ SaveMediaListEntry: { id: 7 } });
  const save = (wanted: Tracking, current: Tracking | null) => plugin.library.save("118586", wanted, current, ctx);
  // The next chapter doesn't say its volume. The one on AniList stays.
  await save({ ...saved, chapter: "13.5", volume: null }, saved);
  await save({ status: "planned", chapter: null, volume: null, score: null }, null);
  await save({ ...saved, volume: null, score: 8.5 }, saved);
  await save({ ...saved, chapter: "Extra", score: null }, saved);
  await save({ ...saved, chapter: null, status: "completed" }, saved);
  expect(calls.map((c) => c.variables)).toEqual([
    { id: 118586, progress: 13 },
    { id: 118586, status: "PLANNING" },
    { id: 118586, volumes: 0, score: 85 },
    { id: 118586, score: 0 },
    { id: 118586, status: "COMPLETED", progress: 0 },
  ]);
});

test("clearing the progress clears the volume too, and a volume without a number changes nothing", async () => {
  const { ctx, calls } = site({ SaveMediaListEntry: { id: 7 } });
  await plugin.library.save("118586", { ...saved, chapter: null, volume: null }, saved, ctx);
  await plugin.library.save("118586", { ...saved, volume: "Extra" }, saved, ctx);
  expect(calls.map((c) => c.variables)).toEqual([{ id: 118586, progress: 0, volumes: 0 }, { id: 118586 }]);
});

test("dates, notes and the reader's lists come and go", async () => {
  const lists = [{ name: "Best", enabled: true }, { name: "Later", enabled: false }];
  const full = { ...entry, startedAt: { year: 2026, month: 3, day: 8 }, completedAt: { year: 2026, month: 4, day: null }, repeat: 2, notes: "mine", private: true, customLists: lists };
  const known = (await plugin.library.get("1", site({ Media: { mediaListEntry: full } }).ctx))!;
  expect(known).toEqual({ ...saved, startedAt: "2026-03-08", finishedAt: "2026-04", rereads: 2, note: "mine", private: true, lists: ["Best"] });

  const { ctx, calls } = site({ SaveMediaListEntry: { id: 7, repeat: 2 } });
  await plugin.library.save("118586", { ...saved, startedAt: "2026-03-09", note: null }, known, ctx);
  // From an app that doesn't know about them
  await plugin.library.save("118586", { status: "onHold", chapter: "13", volume: "2", score: 7.5 }, known, ctx);
  expect(calls.map((c) => c.variables)).toEqual([
    { id: 118586, started: { year: 2026, month: 3, day: 9 }, finished: { year: null, month: null, day: null }, repeat: 0, notes: "", private: false, lists: [] },
    { id: 118586, repeat: 0 },
    { id: 118586, progress: 13 },
  ]);
});

test("a list with a new name is made first", async () => {
  const options = { Viewer: { mediaListOptions: { mangaList: { customLists: ["Best"] } } } };
  const { ctx, calls } = site(options, { UpdateUser: { id: 5 } }, { SaveMediaListEntry: { id: 7 } });
  await plugin.library.save("118586", { ...saved, lists: ["Best", "New"] }, saved, ctx);
  expect(calls.slice(1).map((c) => c.variables)).toEqual([{ lists: ["Best", "New"] }, { id: 118586, lists: ["Best", "New"] }]);
  expect(await plugin.library.lists(site(options).ctx)).toEqual(["Best"]);
});

test("filters can't become a query of their own", async () => {
  const { ctx, calls } = site({ Page: { media: [], pageInfo: { hasNextPage: false } } });
  const pick = (value: string) => ({ type: "select" as const, value });
  const some = (...include: string[]) => ({ type: "multiSelect" as const, include });
  const { query } = plugin.search;
  await query('a"', { sort: pick("ID_DESC"), format: pick("MANGA"), status: some("RELEASING"), site: some("12"), genres: some("Slice of Life"), score: { type: "range", min: 50 } }, null, ctx);
  await query("", { sort: pick("ID){id} Viewer"), format: pick("MANGA){id}"), status: some("RELEASING]){id}"), source: some("A,B"), site: some("1]){id}") }, null, ctx);
  expect(calls.map((c) => /media\((.*?)\)\{id/.exec(c.query)![1])).toEqual([
    'type:MANGA,format_not:NOVEL,isAdult:false,search:"a\\"",sort:ID_DESC,genre_in:["Slice of Life"],format:MANGA,status_in:[RELEASING],averageScore_greater:49,licensedById_in:[12]', "type:MANGA,format_not:NOVEL,isAdult:false",
  ]);
});

test("removes by the entry's own id", async () => {
  const { ctx, calls } = site({ Media: { mediaListEntry: entry } }, { DeleteMediaListEntry: { deleted: true } });
  await plugin.library.remove("118586", ctx);
  expect(calls[1].variables).toEqual({ id: 7 });
  const none = site({ Media: { mediaListEntry: null } });
  await plugin.library.remove("118586", none.ctx);
  expect(none.calls).toHaveLength(1);
});

test("reviews lose AniList's own formatting and keep spoilers hidden", () => {
  expect(reviewText("___\n#~~~__Time__~~~\n\nimg520(https://x/y.png)\nHe ~!dies!~.<br>&amp; more")).toBe("__Time__\n\nHe ||dies||.\n& more");
  expect(reviewText("~!\n# End\nHe dies.\n!~\nGood")).toBe("||End\nHe dies.||\nGood");
  // Cutting in the middle of one would show it.
  expect(brief("He ||dies at the end|| there", 8)).toBe("He … the");
  expect(reviewText("~!img(https://x/y.png)!~Good")).toBe("Good");
});

test("a character has a page here, and an author's works say what they did", async () => {
  const character = { name: { full: "Frieren", native: "フリーレン", alternative: ["Frieren", " "] }, image: { large: "https://x/f.png" }, description: "Mage. ~!She wins.!~", siteUrl: "https://anilist.co/character/1" };
  const about = await plugin.section({ id: "character", params: { id: "1" } }, "character", {}, null, site({ Character: character }).ctx);
  expect(about.component).toMatchObject({ type: "text", layout: "intro", title: "Frieren", text: "Mage. ||She wins.||", note: "フリーレン" });
  const appearances = { Character: { media: { pageInfo: { hasNextPage: false }, edges: [{ characterRole: "MAIN", node: media }, { characterRole: "MAIN", node: { ...media, id: 2, format: "NOVEL" } }] } } };
  const list = await plugin.section({ id: "character", params: { id: "1" } }, "appearances", {}, null, site(appearances).ctx);
  expect((list.component as any).items.map((i: any) => [i.id, i.subtitle])).toEqual([["118586", "Main"]]);

  const staffMedia = { pageInfo: { hasNextPage: true }, edges: [{ staffRole: "Story", node: media }, { staffRole: "Art", node: media }] };
  const { ctx, calls } = site({ Staff: { staffMedia } });
  const works = await plugin.section({ id: "person", params: { id: "3" } }, "person", { sort: "START_DATE_DESC" }, null, ctx);
  expect((works.component as any).items.map((i: any) => i.subtitle)).toEqual(["Story, Art"]);
  expect(works.cursor).toBe("2");
  await plugin.section({ id: "person", params: { id: "3" } }, "person", { sort: "ID){id}" }, null, ctx);
  expect(calls.map((c) => /sort:(.*?),/.exec(c.query)![1])).toEqual(["START_DATE_DESC", "POPULARITY_DESC"]);
});

test("tags say how well they fit, and those that give something away are apart", async () => {
  const tag = (name: string, rank: number, more = {}) => ({ name, category: "Theme", rank, isGeneralSpoiler: false, isMediaSpoiler: false, isAdult: false, ...more });
  const tags = [tag("Travel", 60), tag("Elf", 93), tag("Time Skip", 80, { isMediaSpoiler: true }), tag("Shounen", 90, { category: "Demographic" }), tag("Nudity", 20, { isAdult: true })];
  const form = await plugin.series("1", site({ Media: { ...media, tags } }).ctx);
  const names = (chips?: { text: string; count?: string }[]) => chips?.map((c) => [c.text, c.count]);
  expect(names(form.tags)).toEqual([["Elf", "93%"], ["Travel", "60%"]]);
  expect(names(form.spoilerTags)).toEqual([["Time Skip", "80%"]]);
});

// Their shapes come from the API's own answers of December 2026.
test("the thread about a chapter is found by its title", async () => {
  expect(["[Spoilers] Some Series - Chapter 45 Discussion\n", "Some Series CHAPTER 45.5", "Ch. 045 is out", "Chapter 1041", "Which chapter is best?", "[Spoilers] Episode 45 Discussion"].map(about)).toEqual([45, 45.5, 45, 1041, undefined, undefined]);
  const thread = (id: number, title: string, replyCount: number) => ({ id, title, replyCount, siteUrl: `https://anilist.co/forum/thread/${id}` });
  const { ctx, calls } = site({ Page: { threads: [thread(1, "Chapter 45", 0), thread(2, "[Spoilers] X - Chapter 45 Discussion", 7), thread(3, "Chapter 450", 90)] } });
  const chapter = { number: "45", volume: null, title: null, language: "en" };
  expect(await comments.thread("118586", chapter, ctx)).toEqual({ id: "2", newest: "newest/2", url: "https://anilist.co/forum/thread/2", count: 7 });
  expect(calls[0].variables).toEqual({ id: 118586, search: "chapter 45" });
  expect(await comments.thread("118586", { ...chapter, number: "46" }, ctx)).toBeNull();
  expect(await comments.thread("118586", null, ctx)).toBeNull();
});

test("comments come with their answers and pictures, the best first", async () => {
  const said = (name: string, comment: string, likeCount: number, childComments: unknown = null) => ({ comment, likeCount, createdAt: 1_774_364_808, user: { name, avatar: { medium: "https://x/a.png" } }, childComments });
  const answer = () => ({ Page: { pageInfo: { hasNextPage: true }, threadComments: [said("A", "First", 1), said("B", "~!He dies!~ img400(https://x/p.png)", 9, [said("C", "No", 0, [said("D", "Yes", 2)])]), said("E", "webm(https://x/v.webm)", 0)] } });
  const { ctx } = site(answer());
  const page = await comments.comments("2", null, ctx);
  expect(page.comments.map((c) => [c.author, c.depth, c.text])).toEqual([["B", 0, "||He dies||"], ["C", 1, "No"], ["D", 2, "Yes"], ["A", 0, "First"]]);
  expect(page.comments[0]).toMatchObject({ images: [{ url: "https://x/p.png" }], likes: 9, createdAt: "2026-03-24T15:06:48.000Z" });
  expect(page.cursor).toBe("2");
  const newest = site(answer());
  expect((await comments.comments("newest/2", "2", newest.ctx)).comments[0]!.author).toBe("A");
  expect([newest.calls[0].variables, /sort:(\w+)/.exec(newest.calls[0].query)![1]]).toEqual([{ id: 2, page: 2 }, "ID_DESC"]);
});
