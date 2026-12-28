import { expect, test } from "bun:test";
import type { Tracking } from "../sdk/vendetta";
import { formatArguments, enumValue, enumValues } from "./graphql";
import { diffProgress, diffDetails, invertStatuses, toWholeNumber, fullDateOnly } from "./library";
import { nullIfNotFound } from "./errors";
import { isMatureCategory } from "./mature";
import { scoreCounts, sum } from "./numbers";
import { toRelationKind } from "./relations";
import { decodeNumericEntities, htmlToMarkdown, toExcerpt } from "./text";
import { toIsoTime } from "./time";

const saved: Tracking = { status: "reading", chapter: "12.5", volume: "2", score: 8 };

test("diffProgress returns only changed fields", () => {
  const diff = (wanted: Partial<Tracking>, current: Tracking | null = saved) => JSON.parse(JSON.stringify(diffProgress({ ...saved, ...wanted }, current)));
  expect(diff({})).toEqual({});
  expect(diff({}, null)).toEqual({ status: "reading", chapter: 12.5, volume: 2, score: 8 });
  expect(diff({ status: "planned", chapter: null, volume: null, score: null }, null)).toEqual({ status: "planned" });
  // The app doesn't know the volume of the new chapter. This isn't the same as clearing the volume.
  expect(diff({ chapter: "13", volume: null })).toEqual({ chapter: 13 });
  expect(diff({ chapter: "13", volume: "3" })).toEqual({ chapter: 13, volume: 3 });
  expect(diff({ volume: null })).toEqual({ volume: null });
  expect(diff({ chapter: null, volume: null })).toEqual({ chapter: null, volume: null });
  // Labels without a number
  expect(diff({ chapter: "Extra", volume: "Extra" })).toEqual({});
  expect(diff({ score: null })).toEqual({ score: null });
  expect(diff({ chapter: undefined, volume: undefined, score: undefined }, { ...saved, chapter: null, volume: null, score: null })).toEqual({});
  expect([toWholeNumber(undefined), toWholeNumber(null), toWholeNumber(12.5)]).toEqual([undefined, 0, 12]);
});

test("diffDetails returns only changed fields and ignores fields that an old app doesn't send", () => {
  const withDetails: Tracking = { ...saved, startedAt: "2026-03", rereads: 2, note: "mine", private: true, lists: ["Best"], priority: "high" };
  expect(diffDetails(withDetails, withDetails)).toEqual({});
  expect(diffDetails(saved, withDetails)).toEqual({});
  const emptyDetails = { startedAt: null, finishedAt: null, rereads: null, note: null, private: false, lists: [], priority: null };
  expect(diffDetails({ ...saved, ...emptyDetails }, saved)).toEqual({});
  expect(diffDetails({ ...saved, ...emptyDetails }, withDetails)).toEqual({ startedAt: null, rereads: null, note: null, private: false, lists: [], priority: null });
  // The count is always sent when a reread ends, because some sites raise it themselves.
  const rereading: Tracking = { ...withDetails, status: "rereading" };
  expect(diffDetails({ ...withDetails, status: "completed" }, rereading)).toEqual({ rereads: 2 });
  expect(diffDetails({ ...saved, ...emptyDetails, status: "completed" }, { ...saved, status: "rereading" })).toEqual({ rereads: null });
  expect(diffDetails({ ...saved, status: "completed" }, { ...saved, status: "rereading" })).toEqual({});
  expect(diffDetails({ ...withDetails, lists: ["Best", "Later"] }, withDetails)).toEqual({ lists: ["Best", "Later"] });
  expect([undefined, null, "2026", "2026-03-18"].map(fullDateOnly)).toEqual([undefined, null, undefined, "2026-03-18"]);
});

test("numeric entities are decoded", () => {
  expect(htmlToMarkdown("&#39;&#x27;&#X1F600;&amp;&#8217;")).toBe("''😀&’");
  // Invalid code points and unknown entity names
  const invalidEntities = "&#0;&#x110000;&#99999999;&#xD800;&constructor;";
  expect(htmlToMarkdown(invalidEntities)).toBe(invalidEntities);
  expect(decodeNumericEntities("&lt;&#60;")).toBe("&lt;<");
});

test("excerpts end with a sentence or a word", () => {
  expect(toExcerpt("A short **text**")).toBe("A short text");
  expect(toExcerpt("The sea is wide. Nobody has crossed it yet.", 25)).toBe("The sea is wide.");
  expect(toExcerpt("The sea is wide and nobody has crossed it yet.", 25)).toBe("The sea is wide and…");
  expect(toExcerpt("The sea is wide, and nobody has crossed it yet.", 16)).toBe("The sea is wide…");
  // The first sentence is too short, and "Dr." isn't the end of one.
  expect(toExcerpt("Yes. An invention of Dr. Kim changes everything", 30)).toBe("Yes. An invention of Dr. Kim…");
  expect(toExcerpt("Everybody loves the invention of Dr. Kim", 38)).toBe("Everybody loves the invention of Dr…");
  expect(toExcerpt("海は広い。誰も渡ったことがない。", 8)).toBe("海は広い。");
  expect(toExcerpt("海".repeat(20), 8)).toBe(`${"海".repeat(7)}…`);
  expect(toExcerpt("😀".repeat(20), 8)).toBe(`${"😀".repeat(3)}…`);
});

test("enum values can't inject GraphQL", () => {
  expect(formatArguments({ a: enumValue("SCORE_DESC"), b: 'x"){y', c: [1, 2], d: enumValues(["A", "B){c"]), e: false, f: undefined })).toBe('a:SCORE_DESC,b:"x\\"){y",c:[1,2],d:[A],e:false');
  expect([enumValue(""), enumValue("a b"), enumValue("1a"), enumValues(["{"]), enumValues()]).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test("invertStatuses uses the first site status of duplicates", () => {
  const siteStatuses = invertStatuses({ reading: "reading", plan_to_read: "planned", considering: "planned" });
  expect(siteStatuses).toEqual({ reading: "reading", planned: "plan_to_read" });
});

test("nullIfNotFound only catches HTTP 404", async () => {
  const failWith = (status: number) => Promise.reject(Object.assign(new Error(`HTTP ${status}`), { status }));
  expect(await nullIfNotFound(Promise.resolve(1))).toBe(1);
  expect(await nullIfNotFound(failWith(404))).toBeNull();
  await expect(nullIfNotFound(failWith(500))).rejects.toThrow("HTTP 500");
});

test("times are converted to ISO and score counts cover 1 to 10", () => {
  expect([toIsoTime(1767225600), toIsoTime("2026-01-01T02:00:00+02:00"), toIsoTime(0), toIsoTime(null)]).toEqual(["2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z", undefined, undefined]);
  const counts = scoreCounts((score) => ({ 10: 3, 1: "2" } as Record<number, unknown>)[score]);
  expect([counts.length, counts[0], counts[1], counts[9]]).toEqual([10, { label: "10", count: 3 }, { label: "9", count: 0 }, { label: "1", count: 2 }]);
  expect(sum(counts.map((c) => c.count))).toBe(5);
});

test("relation names of all sites are recognized", () => {
  const kinds = ["SEQUEL", "side_story", "Spin-Off", "Main story", "alternative_version", "Adapted From", "crossover", undefined].map(toRelationKind);
  expect(kinds).toEqual(["sequel", "sideStory", "spinOff", "parent", "alternative", "adaptation", "other", "other"]);
});

test("categories about sex are recognized, and orientations aren't", () => {
  const names = ["Nudity", "Big Breasts", "Attempted Rape", "First-Time Intercourse", "Sexual Violence", "Loli", "Lolicon", "Magic", "Heterosexual", "Bisexual Character/s", "Opposites Attract", "Medical"];
  expect(names.filter(isMatureCategory)).toEqual(["Nudity", "Big Breasts", "Attempted Rape", "First-Time Intercourse", "Sexual Violence", "Loli", "Lolicon"]);
});
