import { expect, test } from "bun:test";
import type { Tracking } from "../sdk/vendetta";
import { args, name, names } from "./graphql";
import { changes, details, reversed, whole, wholeDate } from "./library";
import { unlessMissing } from "./missing";
import { scoreCounts, sum } from "./numbers";
import { relationKind } from "./relations";
import { numeric, unhtml } from "./text";
import { isoTime } from "./time";

const saved: Tracking = { status: "reading", chapter: "12.5", volume: "2", score: 8 };

test("only what changed is saved", () => {
  const some = (wanted: Partial<Tracking>, current: Tracking | null = saved) => JSON.parse(JSON.stringify(changes({ ...saved, ...wanted }, current)));
  expect(some({})).toEqual({});
  expect(some({}, null)).toEqual({ status: "reading", chapter: 12.5, volume: 2, score: 8 });
  expect(some({ status: "planned", chapter: null, volume: null, score: null }, null)).toEqual({ status: "planned" });
  // The next chapter doesn't say its volume, unlike someone who clears it.
  expect(some({ chapter: "13", volume: null })).toEqual({ chapter: 13 });
  expect(some({ chapter: "13", volume: "3" })).toEqual({ chapter: 13, volume: 3 });
  expect(some({ volume: null })).toEqual({ volume: null });
  expect(some({ chapter: null, volume: null })).toEqual({ chapter: null, volume: null });
  // Labels without a number
  expect(some({ chapter: "Extra", volume: "Extra" })).toEqual({});
  expect(some({ score: null })).toEqual({ score: null });
  expect(some({ chapter: undefined, volume: undefined, score: undefined }, { ...saved, chapter: null, volume: null, score: null })).toEqual({});
  expect([whole(undefined), whole(null), whole(12.5)]).toEqual([undefined, 0, 12]);
});

test("of the details too, only what changed is saved, and older apps change nothing", () => {
  const all: Tracking = { ...saved, startedAt: "2026-03", rereads: 2, note: "mine", private: true, lists: ["Best"], priority: "high" };
  expect(details(all, all)).toEqual({});
  expect(details(saved, all)).toEqual({});
  const emptied = { startedAt: null, finishedAt: null, rereads: null, note: null, private: false, lists: [], priority: null };
  expect(details({ ...saved, ...emptied }, saved)).toEqual({});
  expect(details({ ...saved, ...emptied }, all)).toEqual({ startedAt: null, rereads: null, note: null, private: false, lists: [], priority: null });
  // A site that counts by itself is told how often it was, also when the reader only stopped.
  const again: Tracking = { ...all, status: "rereading" };
  expect(details({ ...all, status: "completed" }, again)).toEqual({ rereads: 2 });
  expect(details({ ...saved, ...emptied, status: "completed" }, { ...saved, status: "rereading" })).toEqual({ rereads: null });
  expect(details({ ...saved, status: "completed" }, { ...saved, status: "rereading" })).toEqual({});
  expect(details({ ...all, lists: ["Best", "Later"] }, all)).toEqual({ lists: ["Best", "Later"] });
  expect([undefined, null, "2026", "2026-03-18"].map(wholeDate)).toEqual([undefined, null, undefined, "2026-03-18"]);
});

test("letters that are written as numbers", () => {
  expect(unhtml("&#39;&#x27;&#X1F600;&amp;&#8217;")).toBe("''😀&’");
  // None of these is a letter, nor a name of one.
  const wrong = "&#0;&#x110000;&#99999999;&#xD800;&constructor;";
  expect(unhtml(wrong)).toBe(wrong);
  expect(numeric("&lt;&#60;")).toBe("&lt;<");
});

test("names in GraphQL are only names", () => {
  expect(args({ a: name("SCORE_DESC"), b: 'x"){y', c: [1, 2], d: names(["A", "B){c"]), e: false, f: undefined })).toBe('a:SCORE_DESC,b:"x\\"){y",c:[1,2],d:[A],e:false');
  expect([name(""), name("a b"), name("1a"), names(["{"]), names()]).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test("a table of statuses is read both ways", () => {
  const theirs = reversed({ reading: "reading", plan_to_read: "planned", considering: "planned" });
  expect(theirs).toEqual({ reading: "reading", planned: "plan_to_read" });
});

test("only what is missing is nothing", async () => {
  const wrong = (status: number) => Promise.reject(Object.assign(new Error(`HTTP ${status}`), { status }));
  expect(await unlessMissing(Promise.resolve(1))).toBe(1);
  expect(await unlessMissing(wrong(404))).toBeNull();
  await expect(unlessMissing(wrong(500))).rejects.toThrow("HTTP 500");
});

test("times and scores", () => {
  expect([isoTime(1767225600), isoTime("2026-01-01T02:00:00+02:00"), isoTime(0), isoTime(null)]).toEqual(["2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z", undefined, undefined]);
  const counts = scoreCounts((score) => ({ 10: 3, 1: "2" } as Record<number, unknown>)[score]);
  expect([counts.length, counts[0], counts[1], counts[9]]).toEqual([10, { label: "10", count: 3 }, { label: "9", count: 0 }, { label: "1", count: 2 }]);
  expect(sum(counts.map((c) => c.count))).toBe(5);
});

test("every site's word for a relation", () => {
  const kinds = ["SEQUEL", "side_story", "Spin-Off", "Main story", "alternative_version", "Adapted From", "crossover", undefined].map(relationKind);
  expect(kinds).toEqual(["sequel", "sideStory", "spinOff", "parent", "alternative", "adaptation", "other", "other"]);
});
