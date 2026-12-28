// An import from another app finds a series by any of its titles, so search results have to contain all of them.
import { expect, test } from "bun:test";
import type { SeriesItem } from "../sdk/vendetta";
import { toDetailedItem as anilist } from "./anilist/mapping";
import { toDetailedItem as comick } from "./comick/mapping";
import { toDetailedItem as kitsu } from "./kitsu/mapping";
import { toDetailedItem as mangabaka } from "./mangabaka/mapping";
import { toDetailedItem as mangaupdates } from "./mangaupdates/mapping";

const ctx = { locale: "en", settings: { matureContent: false, own: {} } } as any;
const results: Record<string, SeriesItem> = {
  anilist: anilist({ id: 1, title: { romaji: "Sousou no Frieren", english: "Frieren", native: "葬送のフリーレン" }, synonyms: ["Frieren at the Funeral"], genres: [] }),
  comick: comick({ hid: "a", title: "Sousou no Frieren", md_titles: [{ title: "Frieren", lang: "en" }, { title: "葬送のフリーレン", lang: "ja" }, { title: "Frieren at the Funeral", lang: "en" }], genres: [] }, ctx),
  kitsu: kitsu({ id: "1", titles: { en: "Frieren", en_jp: "Sousou no Frieren", ja_jp: "葬送のフリーレン" }, canonicalTitle: "Frieren", abbreviatedTitles: ["Frieren at the Funeral"] } as any),
  mangabaka: mangabaka({ id: 1, titles: ["Frieren", "Sousou no Frieren", "葬送のフリーレン", "Frieren at the Funeral"].map((title) => ({ title, language: "en" })) }, ctx),
};
for (const [name, item] of Object.entries(results))
  test(`search results of ${name} have all titles`, () => {
    expect([item.title, ...(item.otherTitles ?? [])]).toEqual(expect.arrayContaining(["Frieren", "Sousou no Frieren", "葬送のフリーレン", "Frieren at the Funeral"]));
  });
test("search results of mangaupdates have the title that matched", () => {
  expect(mangaupdates({ series_id: 1, title: "Sousou no Frieren", hit_title: "Frieren at the Funeral" }).otherTitles).toEqual(["Frieren at the Funeral"]);
});
