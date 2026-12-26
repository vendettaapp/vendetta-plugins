import type * as V from "../../sdk/vendetta";
import { include, search } from "../../shared/filters";
import { label } from "../../shared/library";
import { type Link, TRACKERS, languageCode, linkRows, namesByLanguage } from "../../shared/links";
import { compact, sum } from "../../shared/numbers";
import { relationKind } from "../../shared/relations";
import { unhtml, unique } from "../../shared/text";
import { HOUR } from "../../shared/time";
import { COUNTRIES, ITEM, LANGUAGES, PUBLICATION, SOURCES, allowed, mature, remembered } from "./api";
import { REVIEW, ROLES, cover, demographics, genres, item, nameOf, named, review, spoilers, title, type } from "./mapping";

const SERIES = `query($id:Int){Media(id:$id,type:MANGA){
  ${ITEM} bannerImage idMal siteUrl synonyms description chapters volumes status source averageScore meanScore popularity favourites
  startDate{year} endDate{year}
  tags{name category rank isGeneralSpoiler isMediaSpoiler isAdult}
  externalLinks{url site type language isDisabled}
  rankings{rank type allTime format}
  stats{scoreDistribution{score amount} statusDistribution{status amount}}
  staff(sort:RELEVANCE,perPage:25){edges{role node{id name{full}}}}
  characters(sort:[ROLE,RELEVANCE,ID],perPage:20){edges{role node{id name{full} image{large}}}}
  relations{edges{relationType(version:2) node{${ITEM}}}}
  recommendations(sort:RATING_DESC,perPage:25){nodes{rating mediaRecommendation{${ITEM}}}}
  reviews(sort:RATING_DESC,perPage:10){nodes{${REVIEW}}}
}}`;

const LISTS: [string, V.TrackingStatus][] = [["CURRENT", "reading"], ["PLANNING", "planned"], ["COMPLETED", "completed"], ["PAUSED", "onHold"], ["DROPPED", "dropped"]];

const RELATIONS: Record<string, string> = {
  ADAPTATION: "Adaptation", PREQUEL: "Prequel", SEQUEL: "Sequel", PARENT: "Parent story", SIDE_STORY: "Side story", CHARACTER: "Same characters", SUMMARY: "Summary",
  ALTERNATIVE: "Alternative", SPIN_OFF: "Spin-off", OTHER: "Related", SOURCE: "Source", COMPILATION: "Compilation", CONTAINS: "Contains", SAME_UNIVERSE: "Same universe",
};

export const isFine = (ctx: V.Context) => (t: any) => mature(ctx) || (!t.isAdult && t.category !== "Sexual Content");
export const isFineGenre = (ctx: V.Context) => (g: string) => mature(ctx) || g !== "Hentai";

function links(m: any): V.MetadataRow[] {
  const all: Link[] = [];
  for (const l of m.externalLinks ?? []) {
    if (l.isDisabled || !l.url) continue;
    const code = languageCode(l.language) ?? l.language;
    const group = l.type !== "STREAMING" ? "Resources" : code === LANGUAGES[m.countryOfOrigin] || (m.countryOfOrigin === "TW" && code === "zh") ? "Raws" : code === "en" ? "English" : "Other Languages";
    // Without a name of its own, a publisher's page is better known by its address.
    const name = l.site === "Official Site" ? /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(l.url)?.[1] ?? l.site : l.site;
    all.push({ group, name, url: l.url, language: code });
  }
  if (m.idMal) all.push({ group: "Trackers", name: TRACKERS.my_anime_list[0], url: TRACKERS.my_anime_list[1](String(m.idMal)) });
  return linkRows(all);
}

/** Readers vote on how well a tag fits, and which ones give something away. */
const tags = (ctx: V.Context, m: any, areSpoilers: boolean): V.Chip[] => (m.tags ?? [])
  .filter((t: any) => t.category !== "Demographic" && (t.isGeneralSpoiler || t.isMediaSpoiler) === areSpoilers && isFine(ctx)(t))
  .sort((a: any, b: any) => b.rank - a.rank)
  .map((t: any): V.Chip => ({ text: t.name, count: t.rank ? `${t.rank}%` : undefined, action: include("tags", t.name) }));

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const m = (await remembered(SERIES, { id: Number(id) }, HOUR, ctx)).Media;
  const ok = allowed(ctx);
  const name = title(m);
  const seen = new Set([name.toLowerCase()]);
  const alternatives: string[] = [m.title.native, m.title.romaji, m.title.english, ...(m.synonyms ?? [])]
    .map((t) => t?.trim())
    .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  const own = LANGUAGES[m.countryOfOrigin];

  const counts: { score: number; amount: number }[] = [...(m.stats?.scoreDistribution ?? [])].sort((a, b) => b.score - a.score);
  const official = (m.externalLinks ?? []).find((l: any) => l.type === "STREAMING" && l.language === "English" && !l.isDisabled && l.url);

  // Roles are text, such as "Story & Art" or "Translator (English)".
  const staff: any[] = (m.staff?.edges ?? []).filter((e: any) => !/translat|letter|edit|assist|touch|design|supervis|cooperat/i.test(e.role));
  const people = (role: RegExp): V.Person[] =>
    [...new Map(staff.filter((e) => role.test(e.role)).map((e) => [e.node.id, e.node])).values()].map((p) => ({
      name: nameOf(p), action: { type: "openPage", page: { id: "person", title: nameOf(p), params: { id: String(p.id) } } },
    }));
  const writers = people(/story|writ|creator|script|composition/i);
  const artists = people(/\bart\b|illustrat|draw/i);

  return {
    id: String(m.id), title: name, altTitles: alternatives, authors: unique([...writers, ...artists].map((p) => p.name)), cover: cover(m), art: m.bannerImage ?? undefined, url: m.siteUrl,
    // The other names come in any language.
    otherTitle: [m.title.native, m.title.romaji].find((t) => alternatives.includes(t?.trim())),
    names: namesByLanguage([[own, m.title.native], [own && `${own}-Latn`, m.title.romaji], ["en", m.title.english], ...(m.synonyms ?? []).map((t: string): [null, string] => [null, t])], own),
    reading: m.countryOfOrigin === "JP" ? "rightToLeft" : COUNTRIES[m.countryOfOrigin] ? "vertical" : undefined,
    ...named(m), mature: m.isAdult ?? false, warning: m.isAdult ? "adult" : undefined,

    kind: type(m) ? { text: type(m)! } : undefined,
    audience: demographics(m).map((d) => ({ text: d, action: search({ demographic: { type: "select", value: d } }) })),
    status: PUBLICATION[m.status], started: m.startDate?.year ? String(m.startDate.year) : undefined, ended: m.endDate?.year ? String(m.endDate.year) : undefined,
    // Only known once a series has ended.
    latestChapter: label(m.chapters) ?? undefined, chapterCount: m.chapters || undefined, volumeCount: m.volumes || undefined,
    writers, artists,
    buttons: official ? [{ title: "Official", icon: "book", action: { type: "openUrl", url: official.url } }] : [],

    score: m.averageScore ? {
      value: `${m.averageScore}%`, votes: sum(counts.map((c) => c.amount)), average: m.meanScore ? `${m.meanScore}%` : undefined,
      counts: counts.map((c) => ({ label: `${c.score}%`, count: c.amount })),
    } : undefined,
    rank: m.rankings?.find((r: any) => r.allTime && r.type === "POPULAR")?.rank,
    readers: m.popularity || undefined,
    lists: LISTS.flatMap(([id, status]) => {
      const count = m.stats?.statusDistribution?.find((s: any) => s.status === id)?.amount;
      return count ? [{ status, count }] : [];
    }),

    description: m.description ? unhtml(spoilers(m.description)) : undefined,
    genres: genres(m),
    genreLinks: (m.genres ?? []).filter(isFineGenre(ctx)).map((g: string) => ({ text: g, action: include("genres", g) })),
    details: [{ label: "Source", value: m.source === "OTHER" ? undefined : SOURCES[m.source] }],
    tags: tags(ctx, m, false),
    spoilerTags: tags(ctx, m, true),
    characters: (m.characters?.edges ?? []).map((e: any): V.Person => ({
      name: nameOf(e.node), image: /\/default\.\w+$/.test(e.node.image?.large ?? "") ? undefined : e.node.image?.large ?? undefined,
      detail: ROLES[e.role], action: { type: "openPage", page: { id: "character", title: nameOf(e.node), params: { id: String(e.node.id) } } },
    })),
    links: links(m),
    related: (m.relations?.edges ?? []).filter((e: any) => ok(e.node)).map((e: any) => item(e.node, { subtitle: RELATIONS[e.relationType] ?? "Related", relationKind: relationKind(e.relationType) })),
    recommended: (m.recommendations?.nodes ?? []).filter((r: any) => r.rating > 0 && ok(r.mediaRecommendation)).slice(0, 12)
      .map((r: any) => item(r.mediaRecommendation, { subtitle: `${compact(r.rating)} votes`, votes: r.rating })),
    reviews: (m.reviews?.nodes ?? []).map((r: any) => review(r)),
  };
}
