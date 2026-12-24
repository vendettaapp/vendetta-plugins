// The shapes come from AniList's GraphQL schema of December 2026.
import { expect, test } from "bun:test";
import type { Context, Tracking } from "../../sdk/vendetta";
import { brief } from "../../shared/text";
import { reviewText } from "./mapping";
import plugin from "./plugin";

const entry = { id: 7, status: "PAUSED", score: 7.5, progress: 12, progressVolumes: 2, updatedAt: 1_769_904_000, createdAt: 0 };
const media = {
  id: 118586, type: "MANGA", format: "MANGA", title: { english: "Frieren", romaji: "Sousou no Frieren", native: "葬送のフリーレン" }, synonyms: ["Frieren at the Funeral"],
  coverImage: { extraLarge: "https://x/y.jpg" }, countryOfOrigin: "JP", genres: ["Adventure"], isAdult: false, tags: [], status: "RELEASING", chapters: null,
};
const saved: Tracking = { status: "onHold", chapter: "12", volume: "2", score: 7.5 };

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
    item: { id: "118586", title: "Frieren", facets: { Type: "Manga", Publication: "Ongoing" } },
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
