import type * as V from "../../sdk/vendetta";
import { openSearch } from "../../shared/filters";
import { formatNumber } from "../../shared/library";
import { type Link, linkRows } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { scoreCounts, sum } from "../../shared/numbers";
import { toRelationKind } from "../../shared/relations";
import { unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { isEnglish } from "../../shared/translations";
import { ITEM_FIELDS, PUBLICATION, isAllowed, runCachedQuery, isComic, fetchRest } from "./api";
import { bbcodeToMarkdown, coverUrl, toSeriesItem, typeName, localName, allTitles, originalTitle, titleFields, displayTitle } from "./mapping";
import { type TextKey, translator } from "./texts";

const SERIES_FIELDS = `${ITEM_FIELDS} malId url description licenseNameRu franchise volumes licensors releasedOn{year}
  scoresStats{score count} statusesStats{status count} publishers{id name} genres{id}
  externalLinks{kind url} personRoles{rolesEn person{id name russian poster{mainUrl}}} characterRoles{rolesEn character{id name russian poster{mainUrl}}}
  related{relationKind manga{${ITEM_FIELDS}}}`;

export const openGenreSearch = (g: any): V.Action =>
  openSearch(g.kind === "demographic" ? { demographic: { type: "select", value: g.id } } : { genres: { type: "multiSelect", include: [g.id] } });

/** Groups for the site's kinds of links. Other kinds are about anime or novels, or lead to unofficial reading sites. */
const LINK_SITES: Record<string, [Link["group"], name: string, language?: string]> = {
  wikipedia: ["Resources", "Wikipedia"], twitter: ["Resources", "X"], youtube: ["Resources", "YouTube"], world_art: ["Resources", "World Art"],
  anime_news_network: ["Trackers", "Anime News Network"], myanimelist: ["Trackers", "MyAnimeList"], mangaupdates: ["Trackers", "MangaUpdates"],
  amazon: ["Shops", "Amazon"],
};
function toLinkRows(m: any, ctx: V.Context): V.MetadataRow[] {
  const links: Link[] = [];
  for (const { kind, url } of m.externalLinks ?? []) {
    const secureUrl = url.replace(/^http:/, "https:");
    if (kind === "official_site") links.push({
      group: "Raws", name: /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(url)?.[1] ?? translator(ctx)("officialSite"), url: secureUrl,
    });
    const site = LINK_SITES[kind];
    if (site) links.push({ group: site[0], name: site[1], url: secureUrl, language: site[2] ?? /^https?:\/\/(\w+)\.wikipedia/.exec(url)?.[1] });
  }
  return linkRows(links).map((r) => ({ ...r, label: translator(ctx)(`link_${r.label}` as TextKey) }));
}

export const fetchSeries = async (id: number, ctx: V.Context): Promise<any> => {
  const manga = (await runCachedQuery(`{mangas(ids:"${id}",censored:false){${SERIES_FIELDS}}}`, HOUR, ctx)).mangas[0];
  if (!isComic(manga)) throw new Error(`Shikimori has no manga ${id}`);
  return manga;
};

/** Relations in the order in which they are shown, closest first. */
export const RELATION_ORDER = [
  "parent_story", "prequel", "sequel", "side_story", "spin_off", "full_story", "summary", "alternative_version", "alternative_setting", "adaptation",
  "character", "other",
];
export const shownRelations = (m: any, ctx: V.Context): any[] => (m.related ?? []).filter((r: any) => isAllowed(ctx)(r.manga));
export const toRelatedItem = (r: any, ctx: V.Context): V.SeriesItem =>
  toSeriesItem(
    r.manga, ctx,
    {
      relationKind: toRelationKind(r.relationKind),
      relation: translator(ctx)(RELATION_ORDER.includes(r.relationKind) ? (`rel_${r.relationKind}` as TextKey) : "rel_other"),
      subtitle: [typeName(r.manga, ctx), r.manga.airedOn?.year].filter(Boolean).join(" · "),
    },
  );
const LIST_STATUSES: Record<string, V.TrackingStatus> = {
  planned: "planned", watching: "reading", rewatching: "rereading", completed: "completed", on_hold: "onHold", dropped: "dropped",
};

export async function series(idOrSlug: string, ctx: V.Context): Promise<V.SeriesForm> {
  // Addresses on the site look like "z44347-one-punch-man".
  const id = Number(/^[a-z]*(\d+)/.exec(idOrSlug)?.[1]);
  const translate = translator(ctx);
  const [manga, similarSeries] = await Promise.all([
    fetchSeries(id, ctx),
    withFallback(fetchRest(`mangas/${id}/similar`, {}, DAY, ctx), []),
  ]);
  const title = displayTitle(manga, ctx);
  const altTitles = allTitles(manga).filter((n) => n !== title);

  const sortedScores: any[] = [...(manga.scoresStats ?? [])].sort((a, b) => b.score - a.score);
  const votes = sum(sortedScores.map((c) => c.count));
  const lists: any[] = (manga.statusesStats ?? []).filter((s: any) => s.count && s.status in LIST_STATUSES);
  const average = votes ? (sum(sortedScores.map((c) => c.score * c.count)) / votes).toFixed(2) : undefined;
  // New series have neither a score nor votes.
  const score: string | undefined = manga.score ? String(manga.score) : average;

  const staff: any[] = (manga.personRoles ?? []).filter((r: any) => r.person);
  const authors = staff.filter((r) => r.rolesEn.some((role: string) => /story|creator|writ|script/i.test(role)));
  const artists = staff.filter((r) => r.rolesEn.some((role: string) => /\bart\b|illustrat/i.test(role)));
  const genreChips = (kind: string): V.Chip[] =>
    (manga.genres ?? []).filter((g: any) => g.kind === kind).map((g: any) => ({ text: localName(g, ctx), action: openGenreSearch(g) }));
  const imageUrl = (o: any): string | undefined => o.poster?.mainUrl ?? undefined;
  const roleLabel = (r: any) => unique([authors.includes(r) && translate("author"), artists.includes(r) && translate("artist")]).join(", ");
  const toPeople = (roles: any[]) => roles.map((r): V.Person => ({
    name: localName(r.person, ctx), image: imageUrl(r.person), detail: roleLabel(r), action: {
      type: "openPage", page: { id: "person", title: localName(r.person, ctx), params: { id: r.person.id } },
    },
  }));
  const links = toLinkRows(manga, ctx);
  const relations = shownRelations(manga, ctx);
  const similarIds = similarSeries.filter(isComic).slice(0, 30).map((s: any) => String(s.id));

  const titleGroups: [TextKey, (string | null | undefined)[]][] = [
    ["names_russian", [manga.russian, manga.licenseNameRu]], ["names_romaji", [manga.name]], ["names_english", [manga.english]], ["names_original", [manga.japanese]], ["names_other", manga.synonyms ?? []],
  ];
  return {
    language: isEnglish(ctx) ? "en" : "ru",
    id: String(manga.id), title, altTitles, authors: unique<string>([...authors, ...artists].map((r) => localName(r.person, ctx))), cover: coverUrl(manga), url: manga.url,
    otherTitle: originalTitle(manga, ctx), flag: titleFields(manga).country,
    names: titleGroups.map(([word, list]) => ({
      title: translate(word), chips: unique<string>(list.map((n) => n?.trim())).map((text) => ({ text })),
    })).filter((g) => g.chips.length),
    reading: manga.kind === "manhwa" || manga.kind === "manhua" ? "vertical" : "rightToLeft",
    ...titleFields(manga), mature: manga.isCensored ?? false, warning: manga.isCensored ? translate("adult") : undefined,

    kind: typeName(manga, ctx) ? { text: typeName(manga, ctx)! } : undefined, highlights: genreChips("demographic"),
    status: PUBLICATION[manga.status], started: manga.airedOn?.year ? String(manga.airedOn.year) : undefined, ended: manga.releasedOn?.year ? String(manga.releasedOn.year) : undefined,
    // Shikimori only has the number of chapters once a series has ended.
    latestChapter: formatNumber(manga.chapters) ?? undefined, chapterCount: manga.chapters || undefined, volumeCount: manga.volumes || undefined,
    writers: toPeople(authors), artists: toPeople(artists),

    score: score ? {
      value: score, votes, average, note: votes ? translate("scoreNote") : undefined,
      counts: votes ? scoreCounts((score) => sortedScores.find((c) => c.score === score)?.count) : [],
    } : undefined,
    readers: sum(lists.map((s) => s.count)) || undefined,
    lists: lists.map((s) => ({ status: LIST_STATUSES[s.status], title: translate(`list_${s.status}` as TextKey), count: s.count })),

    description: bbcodeToMarkdown(manga.description ?? "") || undefined,
    genres: (manga.genres ?? []).map((g: any) => localName(g, ctx)), tags: [...genreChips("genre"), ...genreChips("theme")],
    details: [
      {
        label: translate("publisher"),
        chips: (manga.publishers ?? []).map((p: any): V.Chip => ({
          text: p.name, action: openSearch({ publisher: { type: "multiSelect", include: [p.id] } }),
        })),
      },
      { label: translate("licensor"), value: manga.licensors?.join(", ") },
    ],
    characters: (manga.characterRoles ?? []).filter((r: any) => r.rolesEn.includes("Main") && r.character).slice(0, 12)
      .map(({ character: c }: any) => ({
        name: localName(c, ctx), image: imageUrl(c),
        action: { type: "openPage", page: { id: "character", title: localName(c, ctx), params: { id: c.id } } },
      })),
    links,

    tabs: [
      { id: "about", parts: ["description", "tags", "scores", "lists", "characters", "authors", "alike", "details", "links"] },
      { id: "related", parts: ["related"] },
    ],
    parts: {
      tags: { title: translate("genres") },
      ...(score ? { scores: {
        count: String(votes), subtitle: `${score} · ${translate(`score_${Math.min(10, Math.max(1, Math.floor(Number(score))))}` as TextKey)}`,
      } } : {}),
      ...(similarIds.length ? { alike: { load: `similar:${similarIds.join(",")}` } } : {}),
      ...(relations.length ? { related: {
        load: `related:${manga.id}`, count: String(relations.length), shows: "list" as const,
        selectors: relations.length > 3
          ? [{ id: "sort", style: "menu", options: [{ id: "relation", title: translate("byRelation") }, { id: "year", title: translate("byYear") }] }]
          : undefined,
        seeAll: manga.franchise ? { type: "openPage", page: { id: "franchise", title: translate("franchise"), params: { name: manga.franchise } } } : undefined,
      } } : {}),
    },
  };
}

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const poster = (await runCachedQuery(`{mangas(ids:"${Number(id)}",censored:false){poster{originalUrl main2xUrl}}}`, DAY, ctx)).mangas[0]?.poster;
  return poster ? [{ image: poster.originalUrl, thumbnail: poster.main2xUrl }] : [];
}
