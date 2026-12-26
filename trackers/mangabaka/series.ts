import type * as V from "../../sdk/vendetta";
import { openSearchIncluding, openSearch } from "../../shared/filters";
import { formatNumber } from "../../shared/library";
import { type Link, TRACKER_SITES, faviconUrl, countryOfLanguage, languageName, linkGroups, namesByLanguage } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { formatCompact } from "../../shared/numbers";
import { toRelationKind } from "../../shared/relations";
import { htmlToMarkdown, unique } from "../../shared/text";
import { DAY, HOUR, formatDate } from "../../shared/time";
import { TYPE_COUNTRIES, MATURE_TAGS, STATUS_NAMES, TYPE_NAMES, isAllowed, fetchJson, isMature, allowsMature, contentRatings } from "./api";
import { categoryOf, genreNames, imageUrl, isDemographic, isGenre, toSeriesItem, titleFields, toStackCard, displayTitle, openType, yearOf } from "./mapping";

interface Edition { id: string; title: string; publisher?: string; volumes: number }

/** Groups volumes into one edition per language, publisher and format. */
function toEditions(collections: any[]): Edition[] {
  const bestByTitle = new Map<string, any>();
  for (const c of collections) {
    if (c.type !== "volume" || !c.count_main) continue;
    const editionName = c.edition && c.edition.name !== "Standard Edition" ? c.edition.name.replace(/ Edition$/, "") : undefined;
    const title = [languageName(c.language?.iso) ?? c.language?.iso, editionName].filter(Boolean).join(" · ") || "Volumes";
    const previous = bestByTitle.get(title);
    if (!previous || c.count_main > previous.count_main || (c.count_main === previous.count_main && c.medium === "paperback")) bestByTitle.set(title, c);
  }
  return [...bestByTitle].map(([title, c]) => ({ id: c.id, title, publisher: c.publisher?.name, volumes: c.count_main }))
    .sort((a, b) => a.title.length - b.title.length || b.volumes - a.volumes);
}

/** Fetches the volumes of an edition, newest first. */
export async function fetchVolumeRows(edition: string, ctx: V.Context): Promise<V.MetadataRow[]> {
  const works: any[] = [];
  for (let page = 1; page <= 6; page++) {
    const data = await fetchJson(`/v1/collections/${encodeURIComponent(edition)}/works`, { limit: 50, page }, DAY, ctx);
    works.push(...data.data);
    if (!data.pagination?.next) break;
  }
  return works.sort((a, b) => b.sequence_numeric - a.sequence_numeric).map((w) => ({
    label: [`Volume ${w.sequence_string}`, w.sub_title].filter(Boolean).join(" · "),
    value: [w.release_date ? formatDate(w.release_date) : "No date yet", w.pages && `${w.pages} pages`].filter(Boolean).join(" · "),
  }));
}

const RELATION_NAMES: Record<string, string> = {
  adaptation: "Adaptation", alternative: "Alternative", cameo: "Cameo", character_focus: "Same characters", compilation: "Compilation", contains: "Contains",
  crossover: "Crossover", expansion: "Expansion", main: "Main story", parent: "Parent story", prequel: "Prequel", reboot: "Reboot", remake: "Remake", sequel: "Sequel",
  series: "Series", side_story: "Side story", source: "Source", spin_off: "Spin-off", summary: "Summary", uncollected: "Uncollected",
};
const TAG_WEIGHTS = ["core", "defining", "recurrent", "unweighted", "incidental"];

/** Whether a tag can be shown. Tags about anime adaptations are left out. */
export const isTagAllowed = (ctx: V.Context) => (t: any) =>
  !/anime/i.test(t.name) && (allowsMature(ctx) || (!["erotica", "pornographic"].includes(t.content_rating) && !MATURE_TAGS.includes(t.name) && !t.name_path?.startsWith("Sexual Content")));

function toLinkGroups(s: any): V.ChipGroup[] {
  const links: Link[] = [];
  for (const [key, [name, address]] of Object.entries(TRACKER_SITES)) {
    const id = s.source?.[key]?.id;
    if (id) links.push({ group: "Trackers", name, url: address(String(id)) });
  }
  for (const l of s.links ?? []) {
    if (l.type === "piracy" || l.type === "news" || /\/anime\b/i.test(l.url)) continue;
    const isOfficial = l.type === "webplatform" || l.type === "publisher";
    const group = l.type === "retailer" ? "Shops"
      : !isOfficial ? "Resources"
      : l.language === s.original_language ? "Raws"
      : l.language === "en" ? "English"
      : "Other Languages";
    links.push({ group, name: l.name_display, url: l.url, language: l.language });
  }
  return linkGroups(links);
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  let manga = (await fetchJson(`/v2/series/${encodeURIComponent(id)}`, { schema: "full" }, HOUR, ctx)).data;
  // A merged entry points to the entry that replaced it.
  for (let merges = 0; manga.state === "merged" && manga.merged_with && merges < 5; merges++) manga = (await fetchJson(`/v2/series/${manga.merged_with}`, { schema: "full" }, HOUR, ctx)).data;
  const fetchList = (path: string, query: V.RequestOptions["query"]) => withFallback<any[]>(fetchJson(path, query, DAY, ctx).then((r) => r.data), []);
  const listQuery = { content_rating: contentRatings(ctx), schema: "full", limit: 16 };
  const [relations, readersAlsoLike, similar, collections, stacks] = await Promise.all([
    fetchList(`/v1/series/${manga.id}/relationships`, { not_type: "parody", content_rating: contentRatings(ctx), limit: 50 }),
    fetchList(`/v2/series/${manga.id}/readers-also-like`, listQuery),
    fetchList(`/v2/series/${manga.id}/similar`, listQuery),
    fetchList(`/v1/series/${manga.id}/collections`, { limit: 50 }),
    fetchList("/v2/stacks/search", { series_id: manga.id, sort_by: "vote_count_desc", content_rating: contentRatings(ctx), limit: 12 }),
  ]);

  const canShow = isAllowed(ctx);
  const title = displayTitle(manga, ctx);
  const url: string = manga.canonical_url;
  const titlesWhere = (test: (t: any) => boolean): string[] => (manga.titles ?? []).filter(test).map((t: any) => t.title);
  // Original titles come first, then English ones, then the rest.
  const seen = new Set([title.toLowerCase()]);
  const isFrom = (t: any, ending = "") => t.language === `${manga.original_language}${ending}`;
  const altTitles = [
    ...titlesWhere((t) => isFrom(t) && t.is_primary), ...titlesWhere((t) => isFrom(t)), ...titlesWhere((t) => isFrom(t, "-Latn")),
    ...titlesWhere((t) => t.language === "en"), ...titlesWhere((t) => t.is_primary), ...titlesWhere(() => true),
  ].filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));

  const buttons: V.ActionButton[] = [];
  const official = (manga.links ?? []).find((l: any) => l.language === "en" && l.type === "webplatform") ?? (manga.links ?? []).find((l: any) => l.language === "en" && l.type === "publisher");
  if (official) buttons.push({ title: "Official", icon: "book", action: { type: "openUrl", url: official.url } });

  const toPeople = (list: string[] = []): V.Person[] =>
    unique(list).map((n) => ({ name: n, action: { type: "openPage", page: { id: "person", title: n, params: { name: n } } } }));
  const allowedTags: any[] = (manga.tags ?? []).filter(isTagAllowed(ctx));
  const publishers = [...(manga.publishers ?? [])].sort((a: any, b: any) => languagePriority(b) - languagePriority(a));
  function languagePriority(p: any) {
    return p.language === manga.original_language ? 2 : p.language === "en" ? 1 : 0;
  }
  const ownScore: V.Stat[] = manga.rating ? [{ label: "MangaBaka", icon: "scale", value: String(Math.round(manga.rating)) }] : [];
  const scores = Object.entries(TRACKER_SITES)
    .filter(([key]) => manga.source?.[key]?.rating_normalized)
    .map(([key, [site, address]]): V.Stat => {
      const url = address(String(manga.source[key].id));
      return { label: site, image: faviconUrl(url), value: String(manga.source[key].rating_normalized), action: { type: "openUrl", url } };
    });
  const otherTags = allowedTags.filter((t) => !isGenre(t) && !t.is_spoiler);
  const isWeighted = otherTags.some((t) => t.weight !== "unweighted");
  const categories = new Map<string, any[]>();
  for (const t of otherTags.filter((t) => !isWeighted || t.weight !== "unweighted").sort((a, b) => TAG_WEIGHTS.indexOf(a.weight) - TAG_WEIGHTS.indexOf(b.weight))) {
    const category = categoryOf(t);
    categories.set(category, [...(categories.get(category) ?? []), t]);
  }
  const tags: V.ChipGroup[] = [
    { title: "Genres", chips: allowedTags.filter((t) => t.is_genre).map((t) => ({ text: t.name, action: openSearchIncluding("genres", t.name) })) },
    {
      title: "Demographics",
      chips: allowedTags.filter(isDemographic).map((t) => ({ text: t.name, action: openSearch({ demographic: { type: "select", value: t.name } }) })),
    },
    ...[...categories].sort((a, b) => b[1].length - a[1].length).map(([title, list]) => ({
      title,
      chips: list.map((t): V.Chip => ({
        text: t.name, weight: 3 - TAG_WEIGHTS.indexOf(t.weight) > 0 ? 3 - TAG_WEIGHTS.indexOf(t.weight) : undefined,
        action: openSearchIncluding("tags", t.name),
      })),
    })),
  ].filter((g) => g.chips.length);
  const siteLinks = toLinkGroups(manga);
  const editions = toEditions(collections);
  const relatedSeries = relations.filter((r) => canShow(r.series));

  const highlights: V.Chip[] = [];
  const { global, type: typeRank } = manga.popularity ?? {};
  if (global?.current) highlights.push({ text: `#${global.current}`, icon: "crown" });
  if (typeRank?.current && manga.type in TYPE_COUNTRIES) highlights.push({ text: `#${typeRank.current}`, detail: TYPE_NAMES[manga.type], icon: "trophy" });

  const recommended = readersAlsoLike.filter((r) => canShow(r.series)).slice(0, 16);
  const shownIds = new Set([...recommended, ...relatedSeries].map((r) => r.series.id));
  const extras: V.Section[] = [];
  if (publishers.length)
    extras.push({
      id: "publishers", title: "Publishers",
      component: {
        type: "chips", layout: "columns", limit: 6,
        groups: [{ chips: publishers.map((p: any): V.Chip => ({
          text: p.name, flag: countryOfLanguage(p.language), action: openSearch({ publisher: { type: "text", value: p.name } }),
        })) }],
      },
    });
  if (stacks.length) extras.push({ id: "in-stacks", title: "In These Stacks", component: { type: "collections", items: stacks.map(toStackCard) } });
  const volumesId = `volumes:${editions[0]?.id}`;
  if (editions.length)
    extras.push({
      id: volumesId,
      title: editions.length > 1 ? "Volumes" : `${editions[0]!.title} Volumes`,
      subtitle: editions.length > 1 ? undefined : editions[0]!.publisher,
      selectors: editions.length > 1 ? [{ id: "edition", style: "menu", options: editions.map((e) => ({ id: e.id, title: e.title })) }] : undefined,
      placeholder: { type: "facts" },
    });

  return {
    id: String(manga.id), title, altTitles, authors: unique<string>([...(manga.authors ?? []), ...(manga.artists ?? [])]), cover: imageUrl(manga.cover, 480), url,
    otherTitle: altTitles[0], flag: countryOfLanguage(manga.original_language), names: namesByLanguage(
      (manga.titles ?? []).map((t: any) => [t.language, t.title]), manga.original_language,
    ),
    reading: manga.type === "manga" ? "rightToLeft" : ["manhwa", "manhua"].includes(manga.type) ? "vertical" : undefined,
    ...titleFields(manga), mature: isMature(manga), warning: manga.content_rating && manga.content_rating !== "safe"
      ? manga.content_rating[0].toUpperCase() + manga.content_rating.slice(1)
      : undefined,

    kind: TYPE_NAMES[manga.type] ? { text: TYPE_NAMES[manga.type]!, action: manga.type in TYPE_COUNTRIES ? openType(manga.type) : undefined } : undefined,
    // These have no action, because the tags below contain them with one.
    audience: allowedTags.filter(isDemographic).map((t) => ({ text: t.name })),
    status: manga.status in STATUS_NAMES ? manga.status : undefined, licensed: manga.is_licensed ?? false, started: yearOf(manga.published?.start_date), ended: yearOf(manga.published?.end_date),
    latestChapter: formatNumber(manga.total_chapters) ?? undefined, finalChapter: formatNumber(manga.total_chapters) ?? undefined, finalVolume: formatNumber(manga.final_volume) ?? undefined,
    highlights, writers: toPeople(manga.authors), artists: toPeople(manga.artists), buttons,

    ratings: [...ownScore, ...scores],
    description: manga.description ? htmlToMarkdown(manga.description) : undefined,
    genres: genreNames(manga), tagGroups: tags, linkGroups: siteLinks,
    related: relatedSeries.map((r) => toSeriesItem(
      r.series, ctx, { note: RELATION_NAMES[r.relation_type] ?? "Related", relationKind: toRelationKind(r.relation_type) },
    )),
    recommended: recommended.map((r) => toSeriesItem(r.series, ctx, { note: `${formatCompact(r.shared_users)} readers`, votes: r.shared_users })),
    alike: similar.filter((r) => canShow(r.series) && !shownIds.has(r.series.id)).slice(0, 16).map((r) => toSeriesItem(
      r.series, ctx, r.shared_tags_total ? { note: `${r.shared_tags_total} shared tags` } : {},
    )),

    extras,
    tabs: [
      { id: "about", parts: ["description", "details", "publishers", "tags", "links"] },
      { id: "covers", parts: ["covers"] },
      { id: "similar", parts: ["related", "recommended", "alike", "in-stacks"] },
      { id: "volumes", title: "Volumes", parts: [volumesId] },
    ],
    parts: { covers: { load: `covers:${manga.id}` }, recommended: { title: "Readers Also Like", shows: "rail" } },
  };
}

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const manga = (await fetchJson(`/v2/series/${encodeURIComponent(id)}`, { schema: "full" }, HOUR, ctx)).data;
  // Long series have about a thousand covers, so only the original language, English and the user's language are fetched.
  const languages = unique<string>([manga.original_language, "en", ctx.locale.slice(0, 2).toLowerCase()]);
  const fetchImages = async (language?: string[]) => {
    const images: any[] = [];
    for (let page = 1; page <= 8; page++) {
      const data = await fetchJson(`/v1/series/${manga.id}/images`, { type: ["volume", "chapter", "season", "other"], language, limit: 50, page }, DAY, ctx);
      images.push(...data.data);
      if (!data.pagination?.next) break;
    }
    return images;
  };
  let images = await fetchImages(languages);
  if (!images.length) images = await fetchImages();
  const COVER_TYPES: Record<string, string> = { volume: "Volume", chapter: "Chapter", season: "Season" };
  const shownCovers = images
    .filter((i) => i.image?.url_template && (allowsMature(ctx) || !["erotica", "pornographic"].includes(i.content_rating)))
    .map((i): V.Cover => ({
      image: imageUrl(i.image, 960)!,
      thumbnail: imageUrl(i.image, 480),
      label: unique<string>([COVER_TYPES[i.type] && i.index && `${COVER_TYPES[i.type]} ${i.index}`, languageName(i.language)]).join(" · ") || undefined,
    }));
  return shownCovers.length || !manga.cover?.url_template ? shownCovers : [{ image: imageUrl(manga.cover, 960)!, thumbnail: imageUrl(manga.cover, 480) }];
}
