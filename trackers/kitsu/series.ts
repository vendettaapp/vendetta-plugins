import type * as V from "../../sdk/vendetta";
import { openSearchIncluding, openSearch } from "../../shared/filters";
import { formatNumber } from "../../shared/library";
import { type Link, TRACKER_SITES, linkRows, namesByLanguage } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { sum } from "../../shared/numbers";
import { toRelationKind } from "../../shared/relations";
import { htmlToMarkdown, unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { type ResourcePage, DEMOGRAPHICS, GENRES, type Resource, MATURE_CATEGORIES, PUBLICATION, type Query, TYPES, isAllowed, fetchSeriesByIds, searchSeries, fetchResources, allowsMature } from "./api";
import { LANGUAGES, toPeople, fetchCharacters, genreNames, imageUrl, toSeriesItem, parseTitleLanguage, titleFields, originalTitle, fetchReactions, formatScore, displayTitle, toComment, yearOf } from "./mapping";

const RELATION_NAMES: Record<string, string> = {
  sequel: "Sequel", prequel: "Prequel", alternative_setting: "Alternative setting", alternative_version: "Alternative version", side_story: "Side story",
  parent_story: "Parent story", summary: "Summary", full_story: "Full story", spinoff: "Spin-off", adaptation: "Adaptation", character: "Same characters", other: "Related",
};
const TRACKER_KEYS: Record<string, keyof typeof TRACKER_SITES> = {
  "myanimelist/manga": "my_anime_list", "anilist/manga": "anilist", mangaupdates: "manga_updates",
};

export const isCategoryAllowed = (ctx: V.Context) => (c: Resource) => allowsMature(ctx) || (!c.nsfw && !MATURE_CATEGORIES.includes(c.title));

export const fetchSeries = async (id: string, ctx: V.Context): Promise<Resource> => {
  const query: Query = {
    include: "categories,mappings,staff.person,mediaRelationships.destination", "fields[categories]": "title,slug,nsfw", "fields[mappings]": "externalSite,externalId",
    "fields[mediaStaff]": "role,person", "fields[people]": "name", "fields[mediaRelationships]": "role,destination", "fields[anime]": "slug",
  };
  // Addresses on the site contain the slug instead of the id.
  const response = /^\d+$/.test(id)
    ? await fetchResources(`/manga/${id}`, query, HOUR, ctx)
    : await fetchResources("/manga", { ...query, "filter[slug]": id }, HOUR, ctx);
  if (!response.data[0]) throw new Error("Kitsu doesn't have this series");
  return response.data[0];
};

/** The links to the same series on other trackers. */
export const trackerLinks = (m: Resource): Link[] => (m.mappings ?? []).flatMap((mapping: Resource): Link[] => {
  const site = TRACKER_KEYS[mapping.externalSite] && TRACKER_SITES[TRACKER_KEYS[mapping.externalSite]!];
  return site ? [{ group: "Trackers", name: site[0], url: site[1](String(mapping.externalId)) }] : [];
});

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const manga = await fetchSeries(id, ctx);
  const canShow = isAllowed(ctx);
  if (!canShow(manga)) throw new Error("Novels and hidden series can't be shown");
  const categories: Resource[] = (manga.categories ?? []).filter(isCategoryAllowed(ctx));
  // Kitsu has no recommendations, so popular series with the same main genres are shown instead.
  const mainGenres = categories.filter((c) => GENRES.includes(c.title)).slice(0, 3);
  const relations: Resource[] = (manga.mediaRelationships ?? []).filter((r: Resource) => canShow(r.destination));
  const emptyPage: ResourcePage = { data: [], count: 0, hasMore: false };
  const [characterPage, reactionPage, withSameGenres, relatedSeries] = await Promise.all([
    withFallback(fetchCharacters(manga.id, 0, ctx), emptyPage),
    withFallback(fetchReactions(manga.id, "-upVotesCount", 0, ctx), emptyPage),
    mainGenres.length > 1
      ? withFallback(
        searchSeries({ "filter[categories]": mainGenres.map((c) => c.slug).join(), "filter[subtype]": manga.subtype, sort: "popularityRank" }, ctx, DAY),
        emptyPage,
      )
      : emptyPage,
    // Relations contain no categories, so the series are fetched separately.
    withFallback(fetchSeriesByIds(relations.map((r) => r.destination.id), ctx), []),
  ]);

  const title = displayTitle(manga);
  const url = `https://kitsu.app/manga/${manga.slug}`;
  const originalLanguage = LANGUAGES[manga.subtype];
  const names: [string | null, string][] = [
    ...Object.entries<string>(manga.titles ?? {}).filter(([, t]) => t).map(([code, t]): [string, string] => [parseTitleLanguage(code), t]),
    ...(manga.abbreviatedTitles ?? []).filter(Boolean).map((t: string): [null, string] => [null, t]),
  ];
  const seen = new Set([title.toLowerCase()]);
  const sortedNames = [...names].sort((a, b) => Number(b[0]?.split("-")[0] === originalLanguage) - Number(a[0]?.split("-")[0] === originalLanguage));
  const altTitles = [...sortedNames.map(([, t]) => t), manga.canonicalTitle].map((t) => t?.trim()).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));

  // Kitsu stores ratings from 2 to 20, which are shown as 1 to 10.
  const scoreCounts = Object.entries<string>(manga.ratingFrequencies ?? {}).map(([rating, n]) => ({ rating: Number(rating), count: Number(n) })).sort((a, b) => b.rating - a.rating);
  const stats: V.Stat[] = [];
  if (manga.popularityRank) stats.push({ icon: "trophy", value: `#${manga.popularityRank}`, label: "Most popular" });
  if (manga.ratingRank) stats.push({ icon: "crown", value: `#${manga.ratingRank}`, label: "Highest rated" });

  const staff: Resource[] = (manga.staff ?? []).filter((s: Resource) => s.person && !/translat|letter|edit|assist|touch|design/i.test(s.role ?? ""));
  const authors = staff.filter((s) => /story|writ|creator|script|author/i.test(s.role ?? ""));
  const artists = staff.filter((s) => /\bart\b|artist|illustrat|draw/i.test(s.role ?? ""));
  const toPersonLinks = (list: Resource[]): V.Person[] =>
    [...new Map(list.map((s) => [s.person.id, s.person])).values()].map((p) => ({
      name: p.name, action: { type: "openPage", page: { id: "person", title: p.name, params: { id: p.id } } },
    }));

  // Genres come first.
  const shownCategories = [...new Map(categories.filter((c) => !DEMOGRAPHICS.includes(c.title)).map((c) => [c.slug, c])).values()]
    .sort((a, b) => Number(GENRES.includes(b.title)) - Number(GENRES.includes(a.title)) || (a.title < b.title ? -1 : 1));
  const tags = shownCategories.map((c): V.Chip => ({ text: c.title, action: openSearchIncluding(GENRES.includes(c.title) ? "genres" : "tags", c.slug) }));
  const links = linkRows(trackerLinks(manga));
  const shownIds = new Set([manga.id, ...relatedSeries.map((r) => r.id)]);
  const roleById = new Map(relations.map((r) => [r.destination.id, r.role]));
  const similarSeries = withSameGenres.data.filter((a) => canShow(a) && !shownIds.has(a.id)).slice(0, 12);
  // Characters without a picture are left out.
  const characters = toPeople(characterPage.data).filter((c) => c.image);
  const reactions = reactionPage.data.filter((r) => r.reaction?.trim()).map(toComment);

  // Sections in addition to the standard ones
  const extras: V.Section[] = [];
  if (reactions.length) extras.push({ id: "said", title: "Reactions", component: { type: "comments", layout: "votes", items: reactions.slice(0, 3) } });
  if (characters.length && characterPage.count > 10) extras.push({ id: `characters:${manga.id}`, placeholder: { type: "people", layout: "grid" } });

  return {
    id: manga.id, title, altTitles, authors: unique<string>([...authors, ...artists].map((s) => s.person.name)), cover: imageUrl(manga.posterImage, "large"), art: imageUrl(manga.coverImage, "large"), url,
    otherTitle: originalTitle(manga) ?? altTitles.find((t) => t === manga.canonicalTitle), names: namesByLanguage(names, originalLanguage),
    reading: originalLanguage === "ja" ? "rightToLeft" : originalLanguage === "ko" || originalLanguage === "zh" ? "vertical" : undefined,
    ...titleFields(manga), mature: manga.ageRating === "R18", warning: manga.ageRating === "R18" ? "adult" : undefined,

    kind: TYPES[manga.subtype] ? { text: TYPES[manga.subtype]! } : undefined,
    audience: categories.filter((c) => DEMOGRAPHICS.includes(c.title)).map((c) => ({
      text: c.title, action: openSearch({ demographic: { type: "select", value: c.slug } }),
    })),
    status: PUBLICATION[manga.status], started: yearOf(manga.startDate), ended: yearOf(manga.endDate),
    // Kitsu only has the number of chapters once a series has ended.
    latestChapter: formatNumber(manga.chapterCount) ?? undefined, chapterCount: manga.chapterCount || undefined, volumeCount: manga.volumeCount || undefined,
    writers: toPersonLinks(authors), artists: toPersonLinks(artists),

    score: formatScore(manga)
      ? {
        value: formatScore(manga)!, exact: `${manga.averageRating}%`, votes: sum(scoreCounts.map((c) => c.count)),
        counts: scoreCounts.map((c) => ({ label: String(c.rating / 2), count: c.count })),
      }
      : undefined,
    readers: manga.userCount || undefined, numbers: stats,

    description: htmlToMarkdown(manga.description ?? "").replace(/\n*\((Source|From):[^)]*\)\s*$/i, "") || undefined,
    genres: genreNames(manga), tags,
    details: [
      { label: "Magazine", value: manga.serialization || undefined },
      { label: "Age rating", value: [manga.ageRating, manga.ageRatingGuide].filter(Boolean).join(" · ") || undefined },
    ],
    characters: characters.slice(0, 10), links,
    related: relatedSeries.map((r) => toSeriesItem(
      r, { relation: RELATION_NAMES[roleById.get(r.id)] ?? "Related", relationKind: toRelationKind(roleById.get(r.id)) },
    )),
    alike: similarSeries.map((a) => toSeriesItem(a)),

    extras, above: [],
    tabs: [
      { id: "about", parts: ["description", "numbers", "tags", "characters", "said", "details", "links"] },
      { id: "characters", parts: [`characters:${manga.id}`] },
      { id: "similar", title: relatedSeries.length ? "Franchise" : undefined, parts: ["related", "alike"] },
    ],
    parts: {
      tags: { title: "Categories" },
      related: { title: "Same Franchise", count: relatedSeries.length > 1 ? String(relatedSeries.length) : undefined },
      alike: { title: "Popular in the Same Genres", shows: "grid" },
    },
  };
}

/** The cover of the series. Kitsu only stores one. */
export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const { posterImage } = await fetchSeries(id, ctx);
  return posterImage ? [{ image: imageUrl(posterImage, "original")!, thumbnail: imageUrl(posterImage, "large") }] : [];
}
