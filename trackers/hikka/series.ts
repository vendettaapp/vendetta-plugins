import type * as V from "../../sdk/vendetta";
import { formatNumber } from "../../shared/library";
import { type Link, TRACKER_SITES, linkRows, namesByLanguage } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { formatCompact, sum } from "../../shared/numbers";
import { toRelationKind } from "../../shared/relations";
import { unique } from "../../shared/text";
import { DAY, HOUR, toIsoTime } from "../../shared/time";
import { isEnglish } from "../../shared/translations";
import { MATURE_GENRES, PUBLICATION, SITE, isAllowed, fetchJson, fetchSeries, isMature, allowsMature, postCached } from "./api";
import { sortByReaders, toCollection, demographicName, toGenreChip, genreNames, toListCounts, toSeriesItem, originalLanguage, displayName, titleFields, openPage, otherTitle, toReview, toScoreCounts, synopsis, displayTitle, allTitles, typeName, yearAndType } from "./mapping";
import { type TextKey, nounForNumber, translate, translateIfKnown } from "./texts";

/** The names of a relation in both directions. */
const RELATION_NAMES: Record<string, [to: TextKey, from: TextKey]> = {
  sequel: ["sequel", "prequel"], side_story: ["side_story", "parent"], spin_off: ["spin_off", "origin"], summary: ["summary", "full"], adaptation: ["adaptation", "source"],
  alternative_version: ["alternative_version", "alternative_version"], alternative_setting: ["alternative_setting", "alternative_setting"],
};
export function relationBetween(relations: any[], slug: string, other: string): TextKey {
  for (const r of relations) {
    if (r.content_type !== "manga" || r.related_content_type !== "manga") continue;
    if (r.slug === slug && r.related_slug === other) return RELATION_NAMES[r.relation_type]?.[0] ?? "related";
    if (r.slug === other && r.related_slug === slug) return RELATION_NAMES[r.relation_type]?.[1] ?? "related";
  }
  return "universe";
}

function toLinkRows(m: any, ctx: V.Context): V.MetadataRow[] {
  const links: Link[] = (m.external ?? []).map(({ url, text, type }: any): Link => {
    const host = /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(url)?.[1] ?? text;
    if (type === "read") return { group: "Other Languages", name: text, url, language: "uk" };
    return { group: "Resources", name: text === "Official Site" ? host : text, url, language: /^(\w\w)\.wikipedia\.org$/.exec(host)?.[1] };
  });
  if (m.mal_id) links.push({ group: "Trackers", name: TRACKER_SITES.my_anime_list[0], url: TRACKER_SITES.my_anime_list[1](String(m.mal_id)) });
  return linkRows(links).map((row) => ({ ...row, label: translateIfKnown(row.label, ctx) }));
}

const MAX_CHARACTERS = 30;

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const manga = await fetchSeries(id, ctx);
  const path = encodeURIComponent(manga.slug);
  const emptyPage = { list: [], pagination: { page: 1, pages: 1 } };
  const authors: any[] = manga.authors ?? [];
  const authorsWithRole = (role: RegExp) => authors.filter((a) => a.roles.some((r: any) => role.test(r.name_en ?? r.slug)));
  const writers = authorsWithRole(/story|writ|creator|script/i);
  const artists = authorsWithRole(/\bart\b|illustrat|draw/i);
  const mainAuthor = (writers[0] ?? authors[0])?.person;
  const opinionCount = sum(Object.values<number>(manga.review_stats ?? {}));
  const [characterPage, franchise, reviewPage, workPage, collectionPage] = await Promise.all([
    withFallback(fetchJson(`/manga/${path}/characters?size=${MAX_CHARACTERS}`, DAY, ctx), emptyPage),
    manga.has_franchise ? withFallback(fetchJson(`/related/manga/${path}/franchise`, DAY, ctx), null) : null,
    opinionCount
      ? withFallback(
        postCached(`/comments/manga/${path}/list?size=15`, { comment_type: "review", sort: ["vote_score:desc", "created:desc"] }, HOUR, ctx),
        emptyPage,
      )
      : emptyPage,
    mainAuthor ? withFallback(fetchJson(`/people/${encodeURIComponent(mainAuthor.slug)}/manga?page=1&size=50`, DAY, ctx), emptyPage) : emptyPage,
    withFallback(
      postCached(
        "/collections?page=1&size=3",
        { content_type: "manga", content: [manga.slug], only_public: true, sort: ["system_ranking:desc", "created:desc"] }, HOUR, ctx,
      ),
      emptyPage,
    ),
  ]);

  const canShow = isAllowed(ctx);
  const title = displayTitle(manga, ctx);
  const url = `${SITE}/manga/${path}`;
  const altTitles = allTitles(manga).filter((other) => other.toLowerCase() !== title.toLowerCase());
  const seriesLanguage = originalLanguage(manga);

  const scoreCounts = toScoreCounts(manga);
  const isScored = scoreCounts.some((c) => c.count);
  const lists = toListCounts(manga, ctx);
  const stats: V.Stat[] = [];
  if (manga.native_score) stats.push({
    icon: "star", value: manga.native_score.toFixed(2), label: `${formatCompact(manga.native_scored_by)} ${translate("onHikka", ctx)}`,
  });
  if (manga.favourites_count) stats.push({
    icon: "heart", value: formatCompact(manga.favourites_count), label: nounForNumber(manga.favourites_count, "favourites", ctx),
  });
  const toPeople = (list: any[]) => list.map((a): V.Person => ({
    name: displayName(a.person, ctx), image: a.person.image ?? undefined, detail: [
      writers.includes(a) && translate("author", ctx), artists.includes(a) && translate("artist", ctx),
    ].filter(Boolean).join(", "),
    action: openPage("person", displayName(a.person, ctx), { id: a.person.slug }),
  }));
  const genresOfType = (...types: string[]) =>
    (manga.genres ?? []).filter((g: any) => types.includes(g.type) && (allowsMature(ctx) || !MATURE_GENRES.includes(g.slug)));

  const characters = characterPage.list.map(({ main, character: c }: any): V.Person => ({
    name: displayName(c, ctx), image: c.image ?? undefined, detail: main ? translate("mainRole", ctx) : undefined, action: { type: "openUrl", url: `${SITE}/characters/${c.slug}` },
  }));
  const tags = genresOfType("genre", "explicit", "demographic", "theme").map((g: any) => toGenreChip(g, ctx));
  const links = toLinkRows(manga, ctx);
  const related = (franchise?.manga ?? []).filter((r: any) => r.slug !== manga.slug && canShow(r));
  const shownSlugs = new Set([manga.slug, ...related.map((r: any) => r.slug)]);
  const otherWorks = sortByReaders(workPage, ctx).filter((w) => !shownSlugs.has(w.slug)).slice(0, 20);
  const reviews = reviewPage.list.filter((r: any) => r.review && r.text && !r.hidden).map((r: any) => toReview(r, ctx));

  const collections = collectionPage.list.filter((c: any) => allowsMature(ctx) || !c.nsfw);
  const hasBothSynopses = manga.synopsis_ua && manga.synopsis_en;
  const languages = [{ id: "uk", title: "UA" }, { id: "en", title: "EN" }];

  const extras: V.Section[] = [];
  if (lists.length && isScored)
    extras.push({
      id: `numbers:${manga.slug}`, placeholder: { type: "numbers", layout: "stack" },
      selectors: [{
        id: "about", style: "heading", options: [{ id: "lists", title: translate("lists", ctx) }, { id: "scores", title: translate("scores", ctx) }],
      }],
    });
  if (collections.length) extras.push({
    id: "collections", title: translate("collections", ctx),
    count: collections.length === collectionPage.list.length ? String(collectionPage.pagination.total ?? collections.length) : undefined,
    component: { type: "collections", layout: "list", items: collections.map((c: any) => toCollection(c, ctx)) },
  });
  if (otherWorks.length) extras.push({
    id: "works", title: `${translate("moreBy", ctx)}${isEnglish(ctx) ? "" : ":"} ${displayName(mainAuthor, ctx)}`,
    component: { type: "series", items: otherWorks.map((w) => toSeriesItem(w, ctx)) },
  });

  return {
    language: isEnglish(ctx) ? "en" : "uk",
    id: manga.slug, title, altTitles, authors: unique<string>([...writers, ...artists].map((a) => displayName(a.person, ctx))), cover: manga.image ?? undefined, url,
    otherTitle: otherTitle(manga, ctx),
    names: namesByLanguage(
      [
        [seriesLanguage, manga.title_native],
        // `title_original` can be a copy of the English title.
        [`${seriesLanguage}-Latn`, manga.title_original === manga.title_en ? null : manga.title_original],
        ["en", manga.title_en],
        ["uk", manga.title_ua],
        ...(manga.synonyms ?? []).map((other: string): [string | null, string] => [/[а-яіїєґ]/i.test(other) ? "uk" : null, other]),
      ],
      seriesLanguage,
    ).map((group) => ({ ...group, title: translateIfKnown(group.title!, ctx) })),
    reading: seriesLanguage === "ja" ? "rightToLeft" : "vertical",
    ...titleFields(manga), mature: isMature(manga), warning: isMature(manga) ? translate("adult", ctx) : undefined,

    kind: typeName(manga, ctx) ? { text: typeName(manga, ctx) } : undefined, audience: demographicName(manga, ctx) ? [{ text: demographicName(manga, ctx)! }] : [],
    status: PUBLICATION[manga.status], started: toIsoTime(manga.start_date)?.slice(0, 4) ?? (manga.year ? String(manga.year) : undefined), ended: toIsoTime(manga.end_date)?.slice(0, 4),
    // Hikka only has the number of chapters once a series has ended.
    latestChapter: formatNumber(manga.chapters) ?? undefined, chapterCount: manga.chapters || undefined, volumeCount: manga.volumes || undefined,
    writers: toPeople(writers), artists: toPeople(artists),

    score: manga.score ? {
      value: manga.score.toFixed(2), votes: manga.scored_by, counts: isScored ? scoreCounts : [], note: translate("fromMal", ctx),
    } : undefined,
    readers: sum(lists.map((l) => l.count)) || undefined, numbers: stats, lists,

    // If there are synopses in both languages, `section` loads the selected one.
    description: hasBothSynopses ? undefined : synopsis(manga, ctx),
    genres: genreNames(manga, ctx), tags,
    details: [
      {
        label: translate("magazine", ctx),
        chips: (manga.magazines ?? []).map((g: any): V.Chip => ({ text: g.name_en, action: openPage("magazine", g.name_en, { id: g.slug }) })),
      },
      { label: translate("translation", ctx), value: manga.translated_ua ? translate("translated", ctx) : undefined },
    ],
    characters, links,
    related: related.map((r: any) => {
      const relation = relationBetween(franchise.relations, manga.slug, r.slug);
      return toSeriesItem(r, ctx, { subtitle: yearAndType(r, ctx), relation: translate(relation, ctx), relationKind: toRelationKind(relation) });
    }),
    reviews,

    extras,
    tabs: [
      {
        id: "about",
        parts: ["description", "tags", "details", ...(lists.length && isScored ? [`numbers:${manga.slug}`] : ["scores", "lists"]), "collections", "links"],
      },
      { id: "characters", parts: ["characters", "authors"] },
      { id: "similar", title: translate(related.length ? "franchise" : "related", ctx), parts: ["related", "works"] },
      { id: "reviews", parts: ["reviews"] },
    ],
    parts: {
      ...(hasBothSynopses
        ? { description: { load: `description:${manga.slug}`, selectors: [{ id: "language", options: isEnglish(ctx) ? languages.reverse() : languages }] } }
        : {}),
      tags: { title: translate("genres", ctx) },
      characters: { shows: "grid" },
      related: { title: translate("franchise", ctx), count: String(related.length), shows: "list" },
      reviews: { count: String(opinionCount) },
    },
  };
}

export const covers = async (id: string, ctx: V.Context): Promise<V.Cover[]> => {
  const { image } = await fetchSeries(id, ctx);
  return image ? [{ image }] : [];
};
