import type * as V from "../../sdk/vendetta";
import { openSearchIncluding, openSearch } from "../../shared/filters";
import { formatNumber } from "../../shared/library";
import { type Link, TRACKER_SITES, languageCode, linkRows, namesByLanguage } from "../../shared/links";
import { formatCompact, sum } from "../../shared/numbers";
import { toRelationKind } from "../../shared/relations";
import { htmlToMarkdown, unique } from "../../shared/text";
import { HOUR } from "../../shared/time";
import { TYPE_NAMES, ITEM_FIELDS, LANGUAGES, PUBLICATION, SOURCES, isAllowed, allowsMature, runCachedQuery } from "./api";
import { REVIEW_FIELDS, ROLES, coverUrl, demographicNames, genreNames, toSeriesItem, personName, titleFields, toReview, convertSpoilers, displayTitle, typeName } from "./mapping";

const SERIES_QUERY = `query($id:Int){Media(id:$id,type:MANGA){
  ${ITEM_FIELDS} bannerImage idMal siteUrl synonyms description chapters volumes status source averageScore meanScore popularity favourites
  startDate{year} endDate{year}
  tags{name category rank isGeneralSpoiler isMediaSpoiler isAdult}
  externalLinks{url site type language isDisabled}
  rankings{rank type allTime format}
  stats{scoreDistribution{score amount} statusDistribution{status amount}}
  staff(sort:RELEVANCE,perPage:25){edges{role node{id name{full}}}}
  characters(sort:[ROLE,RELEVANCE,ID],perPage:20){edges{role node{id name{full} image{large}}}}
  relations{edges{relationType(version:2) node{${ITEM_FIELDS}}}}
  recommendations(sort:RATING_DESC,perPage:25){nodes{rating mediaRecommendation{${ITEM_FIELDS}}}}
  reviews(sort:RATING_DESC,perPage:10){nodes{${REVIEW_FIELDS}}}
}}`;

const LIST_STATUSES: [string, V.TrackingStatus][] = [
  ["CURRENT", "reading"], ["PLANNING", "planned"], ["COMPLETED", "completed"], ["PAUSED", "onHold"], ["DROPPED", "dropped"],
];

const RELATION_NAMES: Record<string, string> = {
  ADAPTATION: "Adaptation", PREQUEL: "Prequel", SEQUEL: "Sequel", PARENT: "Parent story", SIDE_STORY: "Side story", CHARACTER: "Same characters", SUMMARY: "Summary",
  ALTERNATIVE: "Alternative", SPIN_OFF: "Spin-off", OTHER: "Related", SOURCE: "Source", COMPILATION: "Compilation", CONTAINS: "Contains", SAME_UNIVERSE: "Same universe",
};

export const isTagAllowed = (ctx: V.Context) => (t: any) => allowsMature(ctx) || (!t.isAdult && t.category !== "Sexual Content");
export const isGenreAllowed = (ctx: V.Context) => (g: string) => allowsMature(ctx) || g !== "Hentai";

function toLinkRows(m: any): V.MetadataRow[] {
  const links: Link[] = [];
  for (const l of m.externalLinks ?? []) {
    if (l.isDisabled || !l.url) continue;
    const language = languageCode(l.language) ?? l.language;
    const group = l.type !== "STREAMING" ? "Resources"
      : language === LANGUAGES[m.countryOfOrigin] || (m.countryOfOrigin === "TW" && language === "zh") ? "Raws"
      : language === "en" ? "English"
      : "Other Languages";
    // "Official Site" doesn't say which site, so the domain is shown instead.
    const name = l.site === "Official Site" ? /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(l.url)?.[1] ?? l.site : l.site;
    links.push({ group, name, url: l.url, language });
  }
  if (m.idMal) links.push({ group: "Trackers", name: TRACKER_SITES.my_anime_list[0], url: TRACKER_SITES.my_anime_list[1](String(m.idMal)) });
  return linkRows(links);
}

/** Tags with the percentage that users voted for, either the spoilers or the others. */
const toTagChips = (ctx: V.Context, m: any, areSpoilers: boolean): V.Chip[] => (m.tags ?? [])
  .filter((t: any) => t.category !== "Demographic" && (t.isGeneralSpoiler || t.isMediaSpoiler) === areSpoilers && isTagAllowed(ctx)(t))
  .sort((a: any, b: any) => b.rank - a.rank)
  .map((t: any): V.Chip => ({ text: t.name, count: t.rank ? `${t.rank}%` : undefined, action: openSearchIncluding("tags", t.name) }));

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const manga = (await runCachedQuery(SERIES_QUERY, { id: Number(id) }, HOUR, ctx)).Media;
  const canShow = isAllowed(ctx);
  const title = displayTitle(manga);
  const seen = new Set([title.toLowerCase()]);
  const altTitles: string[] = [manga.title.native, manga.title.romaji, manga.title.english, ...(manga.synonyms ?? [])]
    .map((t) => t?.trim())
    .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  const originalLanguage = LANGUAGES[manga.countryOfOrigin];

  const scoreCounts: { score: number; amount: number }[] = [...(manga.stats?.scoreDistribution ?? [])].sort((a, b) => b.score - a.score);
  const officialLink = (manga.externalLinks ?? []).find((l: any) => l.type === "STREAMING" && l.language === "English" && !l.isDisabled && l.url);

  // Roles are free text, such as "Story & Art" or "Translator (English)".
  const staff: any[] = (manga.staff?.edges ?? []).filter((e: any) => !/translat|letter|edit|assist|touch|design|supervis|cooperat/i.test(e.role));
  const people = (role: RegExp): V.Person[] =>
    [...new Map(staff.filter((e) => role.test(e.role)).map((e) => [e.node.id, e.node])).values()].map((p) => ({
      name: personName(p), action: { type: "openPage", page: { id: "person", title: personName(p), params: { id: String(p.id) } } },
    }));
  const writers = people(/story|writ|creator|script|composition/i);
  const artists = people(/\bart\b|illustrat|draw/i);

  return {
    id: String(manga.id), title, altTitles, authors: unique([...writers, ...artists].map((p) => p.name)), cover: coverUrl(manga), art: manga.bannerImage ?? undefined, url: manga.siteUrl,
    // The native and romanized titles are also in `altTitles`.
    otherTitle: [manga.title.native, manga.title.romaji].find((t) => altTitles.includes(t?.trim())),
    names: namesByLanguage(
      [
        [originalLanguage, manga.title.native], [originalLanguage && `${originalLanguage}-Latn`, manga.title.romaji], ["en", manga.title.english],
        ...(manga.synonyms ?? []).map((t: string): [null, string] => [null, t]),
      ],
      originalLanguage,
    ),
    reading: manga.countryOfOrigin === "JP" ? "rightToLeft" : TYPE_NAMES[manga.countryOfOrigin] ? "vertical" : undefined,
    ...titleFields(manga), mature: manga.isAdult ?? false, warning: manga.isAdult ? "adult" : undefined,

    kind: typeName(manga) ? { text: typeName(manga)! } : undefined,
    audience: demographicNames(manga).map((d) => ({ text: d, action: openSearch({ demographic: { type: "select", value: d } }) })),
    status: PUBLICATION[manga.status], started: manga.startDate?.year ? String(manga.startDate.year) : undefined, ended: manga.endDate?.year ? String(manga.endDate.year) : undefined,
    // AniList only has the number of chapters once a series has ended.
    latestChapter: formatNumber(manga.chapters) ?? undefined, chapterCount: manga.chapters || undefined, volumeCount: manga.volumes || undefined,
    writers, artists,
    buttons: officialLink ? [{ title: "Official", icon: "book", action: { type: "openUrl", url: officialLink.url } }] : [],

    score: manga.averageScore ? {
      value: `${manga.averageScore}%`, votes: sum(scoreCounts.map((c) => c.amount)), average: manga.meanScore ? `${manga.meanScore}%` : undefined,
      counts: scoreCounts.map((c) => ({ label: `${c.score}%`, count: c.amount })),
    } : undefined,
    rank: manga.rankings?.find((r: any) => r.allTime && r.type === "POPULAR")?.rank,
    readers: manga.popularity || undefined,
    lists: LIST_STATUSES.flatMap(([id, status]) => {
      const count = manga.stats?.statusDistribution?.find((s: any) => s.status === id)?.amount;
      return count ? [{ status, count }] : [];
    }),

    description: manga.description ? htmlToMarkdown(convertSpoilers(manga.description)) : undefined,
    genres: genreNames(manga),
    genreLinks: (manga.genres ?? []).filter(isGenreAllowed(ctx)).map((g: string) => ({ text: g, action: openSearchIncluding("genres", g) })),
    details: [{ label: "Source", value: manga.source === "OTHER" ? undefined : SOURCES[manga.source] }],
    tags: toTagChips(ctx, manga, false),
    spoilerTags: toTagChips(ctx, manga, true),
    characters: (manga.characters?.edges ?? []).map((e: any): V.Person => ({
      name: personName(e.node), image: /\/default\.\w+$/.test(e.node.image?.large ?? "") ? undefined : e.node.image?.large ?? undefined,
      detail: ROLES[e.role], action: { type: "openPage", page: { id: "character", title: personName(e.node), params: { id: String(e.node.id) } } },
    })),
    links: toLinkRows(manga),
    related: (manga.relations?.edges ?? []).filter((e: any) => canShow(e.node)).map((e: any) => toSeriesItem(
      e.node, { subtitle: RELATION_NAMES[e.relationType] ?? "Related", relationKind: toRelationKind(e.relationType) },
    )),
    recommended: (manga.recommendations?.nodes ?? []).filter((r: any) => r.rating > 0 && canShow(r.mediaRecommendation)).slice(0, 12)
      .map((r: any) => toSeriesItem(r.mediaRecommendation, { subtitle: `${formatCompact(r.rating)} votes`, votes: r.rating })),
    reviews: (manga.reviews?.nodes ?? []).map((r: any) => toReview(r)),
  };
}
