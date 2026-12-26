import type * as V from "../../sdk/vendetta";
import { include, search } from "../../shared/filters";
import { label } from "../../shared/library";
import { type Link, TRACKERS, linkRows, namesByLanguage } from "../../shared/links";
import { optional } from "../../shared/missing";
import { sum } from "../../shared/numbers";
import { relationKind } from "../../shared/relations";
import { unhtml, unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { type Answer, DEMOGRAPHICS, GENRES, type Item, MATURE_CATEGORIES, PUBLICATION, type Query, TYPES, allowed, batch, find, get, mature } from "./api";
import { LANGUAGES, cast, castOf, genres, image, item, languageOf, named, originalTitle, reactionsTo, score, title, voted, year } from "./mapping";

const RELATIONS: Record<string, string> = {
  sequel: "Sequel", prequel: "Prequel", alternative_setting: "Alternative setting", alternative_version: "Alternative version", side_story: "Side story",
  parent_story: "Parent story", summary: "Summary", full_story: "Full story", spinoff: "Spin-off", adaptation: "Adaptation", character: "Same characters", other: "Related",
};
const SITES: Record<string, keyof typeof TRACKERS> = { "myanimelist/manga": "my_anime_list", "anilist/manga": "anilist", mangaupdates: "manga_updates" };

export const isFine = (ctx: V.Context) => (c: Item) => mature(ctx) || (!c.nsfw && !MATURE_CATEGORIES.includes(c.title));

export const record = async (id: string, ctx: V.Context): Promise<Item> => {
  const query: Query = {
    include: "categories,mappings,staff.person,mediaRelationships.destination", "fields[categories]": "title,slug,nsfw", "fields[mappings]": "externalSite,externalId",
    "fields[mediaStaff]": "role,person", "fields[people]": "name", "fields[mediaRelationships]": "role,destination", "fields[anime]": "slug",
  };
  // Addresses on the site have a name instead of the number.
  const found = /^\d+$/.test(id) ? await get(`/manga/${id}`, query, HOUR, ctx) : await get("/manga", { ...query, "filter[slug]": id }, HOUR, ctx);
  if (!found.data[0]) throw new Error("Kitsu doesn't have this series");
  return found.data[0];
};

/** The same series on other sites. */
export const trackers = (m: Item): Link[] => (m.mappings ?? []).flatMap((x: Item): Link[] => {
  const site = SITES[x.externalSite] && TRACKERS[SITES[x.externalSite]!];
  return site ? [{ group: "Trackers", name: site[0], url: site[1](String(x.externalId)) }] : [];
});

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const m = await record(id, ctx);
  const ok = allowed(ctx);
  if (!ok(m)) throw new Error("Novels and hidden series can't be shown");
  const fine: Item[] = (m.categories ?? []).filter(isFine(ctx));
  // Kitsu has no recommendations. What shares its first few genres and is read a lot comes closest.
  const main = fine.filter((c) => GENRES.includes(c.title)).slice(0, 3);
  const relations: Item[] = (m.mediaRelationships ?? []).filter((r: Item) => ok(r.destination));
  const none: Answer = { data: [], count: 0, more: false };
  const [characters, reactions, alike, relatives] = await Promise.all([
    optional(castOf(m.id, 0, ctx), none),
    optional(reactionsTo(m.id, "-upVotesCount", 0, ctx), none),
    main.length > 1 ? optional(find({ "filter[categories]": main.map((c) => c.slug).join(), "filter[subtype]": m.subtype, sort: "popularityRank" }, ctx, DAY), none) : none,
    // They come without categories.
    optional(batch(relations.map((r) => r.destination.id), ctx), []),
  ]);

  const name = title(m);
  const url = `https://kitsu.app/manga/${m.slug}`;
  const own = LANGUAGES[m.subtype];
  const names: [string | null, string][] = [
    ...Object.entries<string>(m.titles ?? {}).filter(([, t]) => t).map(([code, t]): [string, string] => [languageOf(code), t]),
    ...(m.abbreviatedTitles ?? []).filter(Boolean).map((t: string): [null, string] => [null, t]),
  ];
  const seen = new Set([name.toLowerCase()]);
  const first = [...names].sort((a, b) => Number(b[0]?.split("-")[0] === own) - Number(a[0]?.split("-")[0] === own));
  const alternatives = [...first.map(([, t]) => t), m.canonicalTitle].map((t) => t?.trim()).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));

  // Kept as 2 to 20, shown as 1 to 10.
  const counts = Object.entries<string>(m.ratingFrequencies ?? {}).map(([rating, n]) => ({ rating: Number(rating), count: Number(n) })).sort((a, b) => b.rating - a.rating);
  const stats: V.Stat[] = [];
  if (m.popularityRank) stats.push({ icon: "trophy", value: `#${m.popularityRank}`, label: "Most popular" });
  if (m.ratingRank) stats.push({ icon: "crown", value: `#${m.ratingRank}`, label: "Highest rated" });

  const staff: Item[] = (m.staff ?? []).filter((s: Item) => s.person && !/translat|letter|edit|assist|touch|design/i.test(s.role ?? ""));
  const authors = staff.filter((s) => /story|writ|creator|script|author/i.test(s.role ?? ""));
  const artists = staff.filter((s) => /\bart\b|artist|illustrat|draw/i.test(s.role ?? ""));
  const people = (list: Item[]): V.Person[] =>
    [...new Map(list.map((s) => [s.person.id, s.person])).values()].map((p) => ({ name: p.name, action: { type: "openPage", page: { id: "person", title: p.name, params: { id: p.id } } } }));

  // One list, with the genres first.
  const shown = [...new Map(fine.filter((c) => !DEMOGRAPHICS.includes(c.title)).map((c) => [c.slug, c])).values()]
    .sort((a, b) => Number(GENRES.includes(b.title)) - Number(GENRES.includes(a.title)) || (a.title < b.title ? -1 : 1));
  const tags = shown.map((c): V.Chip => ({ text: c.title, action: include(GENRES.includes(c.title) ? "genres" : "tags", c.slug) }));
  const links = linkRows(trackers(m));
  const known = new Set([m.id, ...relatives.map((r) => r.id)]);
  const role = new Map(relations.map((r) => [r.destination.id, r.role]));
  const similar = alike.data.filter((a) => ok(a) && !known.has(a.id)).slice(0, 12);
  // Without pictures, they say little.
  const faces = cast(characters.data).filter((c) => c.image);
  const said = reactions.data.filter((r) => r.reaction?.trim()).map(voted);

  // What the first tab has the start of.
  const extras: V.Section[] = [];
  if (said.length) extras.push({ id: "said", title: "Reactions", component: { type: "comments", layout: "votes", items: said.slice(0, 3) } });
  if (faces.length && characters.count > 10) extras.push({ id: `characters:${m.id}`, placeholder: { type: "people", layout: "grid" } });

  return {
    id: m.id, title: name, altTitles: alternatives, authors: unique<string>([...authors, ...artists].map((s) => s.person.name)), cover: image(m.posterImage, "large"), art: image(m.coverImage, "large"), url,
    otherTitle: originalTitle(m) ?? alternatives.find((t) => t === m.canonicalTitle), names: namesByLanguage(names, own),
    reading: own === "ja" ? "rightToLeft" : own === "ko" || own === "zh" ? "vertical" : undefined,
    ...named(m), mature: m.ageRating === "R18", warning: m.ageRating === "R18" ? "adult" : undefined,

    kind: TYPES[m.subtype] ? { text: TYPES[m.subtype]! } : undefined,
    audience: fine.filter((c) => DEMOGRAPHICS.includes(c.title)).map((c) => ({ text: c.title, action: search({ demographic: { type: "select", value: c.slug } }) })),
    status: PUBLICATION[m.status], started: year(m.startDate), ended: year(m.endDate),
    // Only known once a series has ended.
    latestChapter: label(m.chapterCount) ?? undefined, chapterCount: m.chapterCount || undefined, volumeCount: m.volumeCount || undefined,
    writers: people(authors), artists: people(artists),

    score: score(m) ? { value: score(m)!, exact: `${m.averageRating}%`, votes: sum(counts.map((c) => c.count)), counts: counts.map((c) => ({ label: String(c.rating / 2), count: c.count })) } : undefined,
    readers: m.userCount || undefined, numbers: stats,

    description: unhtml(m.description ?? "").replace(/\n*\((Source|From):[^)]*\)\s*$/i, "") || undefined,
    genres: genres(m), tags,
    details: [{ label: "Magazine", value: m.serialization || undefined }, { label: "Age rating", value: [m.ageRating, m.ageRatingGuide].filter(Boolean).join(" · ") || undefined }],
    characters: faces.slice(0, 10), links,
    related: relatives.map((r) => item(r, { relation: RELATIONS[role.get(r.id)] ?? "Related", relationKind: relationKind(role.get(r.id)) })),
    alike: similar.map((a) => item(a)),

    extras, above: [],
    tabs: [
      { id: "about", parts: ["description", "numbers", "tags", "characters", "said", "details", "links"] },
      { id: "characters", parts: [`characters:${m.id}`] },
      { id: "similar", title: relatives.length ? "Franchise" : undefined, parts: ["related", "alike"] },
    ],
    parts: {
      tags: { title: "Categories" },
      related: { title: "Same Franchise", count: relatives.length > 1 ? String(relatives.length) : undefined },
      alike: { title: "Popular with the Same Genres", shows: "grid" },
    },
  };
}

/** Kitsu keeps one poster for each series. */
export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const { posterImage } = await record(id, ctx);
  return posterImage ? [{ image: image(posterImage, "original")!, thumbnail: image(posterImage, "large") }] : [];
}
