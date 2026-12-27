import type * as V from "../../sdk/vendetta";
import { openSearch, openSearchIncluding } from "../../shared/filters";
import { formatNumber } from "../../shared/library";
import { namesByLanguage } from "../../shared/links";
import { toRelationKind } from "../../shared/relations";
import { unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { DEMOGRAPHICS, DETAIL_FIELDS, ITEM_FIELDS, PUBLICATION, SITE, TYPE_NAMES, isAllowed, fetchJson, isComic, isMature } from "./api";
import { personName, LANGUAGES, coverUrl, demographicNames, descriptionOf, genreNames, toSeriesItem, titleFields, otherTitles, originalTitle, formatScore, displayTitle, yearOf } from "./mapping";

const SERIES_FIELDS = `${DETAIL_FIELDS},end_date,rank,popularity,num_scoring_users,num_volumes,background,serialization{name},related_manga{${ITEM_FIELDS}},recommendations{${ITEM_FIELDS}}`;

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const manga = await fetchJson(`/manga/${encodeURIComponent(id)}`, { fields: SERIES_FIELDS }, HOUR, ctx);
  if (!isComic(manga)) throw new Error("Novels can't be shown");
  const canShow = isAllowed(ctx);
  const title = displayTitle(manga), otherTitle = originalTitle(manga), originalLanguage = LANGUAGES[manga.media_type]!;
  const stats: V.Stat[] = [];
  if (manga.rank) stats.push({ icon: "crown", value: `#${manga.rank}`, label: "Highest rated" });
  if (manga.popularity) stats.push({ icon: "trophy", value: `#${manga.popularity}`, label: "Most popular" });

  const staff: { name: string; id: number; role: string }[] = (manga.authors ?? []).filter((a: any) => a.node)
    .map((a: any) => ({ id: a.node.id, name: personName(a.node), role: a.role ?? "" })).filter((a: any) => a.name);
  const toPeople = (role: RegExp): V.Person[] =>
    staff.filter((s) => role.test(s.role)).map((s) => ({ name: s.name, action: { type: "openUrl", url: `${SITE}/people/${s.id}` } }));
  const altTitles = manga.alternative_titles ?? {};
  // Related manga can include novels.
  const relations: any[] = (manga.related_manga ?? []).filter((r: any) => canShow(r.node));
  const recommended: any[] = (manga.recommendations ?? []).filter((r: any) => canShow(r.node));

  return {
    id: String(manga.id), title, altTitles: otherTitles(manga), authors: unique(staff.map((s) => s.name)), cover: coverUrl(manga), url: `${SITE}/manga/${manga.id}`,
    otherTitle, flag: otherTitle && otherTitle === altTitles.ja?.trim() ? titleFields(manga).country : undefined,
    names: namesByLanguage(
      [
        [originalLanguage, altTitles.ja], [originalLanguage === "en" ? "en" : `${originalLanguage}-Latn`, manga.title], ["en", altTitles.en],
        ...(altTitles.synonyms ?? []).map((t: string): [null, string] => [null, t]),
      ],
      originalLanguage,
    ),
    reading: originalLanguage === "ja" ? "rightToLeft" : originalLanguage === "en" ? "leftToRight" : "vertical",
    ...titleFields(manga), mature: isMature(manga), warning: isMature(manga) ? "adult" : undefined,

    kind: { text: TYPE_NAMES[manga.media_type]! }, audience: demographicNames(manga).map((text) => ({ text, action: openSearch({ demographic: { type: "select", value: text } }) })),
    status: PUBLICATION[manga.status], started: yearOf(manga.start_date), // A paused series has an end date as well.
    ended: manga.status === "on_hiatus" ? undefined : yearOf(manga.end_date),
    // The site only has the number of chapters of series that have ended or paused.
    latestChapter: formatNumber(manga.num_chapters) ?? undefined, chapterCount: manga.num_chapters || undefined, volumeCount: manga.num_volumes || undefined,
    writers: toPeople(/story/i), artists: toPeople(/art/i),

    score: formatScore(manga) ? { value: formatScore(manga)!, votes: manga.num_scoring_users || undefined } : undefined,
    readers: manga.num_list_users || undefined, numbers: stats,

    description: descriptionOf(manga),
    genres: genreNames(manga), tags: genreNames(manga).filter((g) => !DEMOGRAPHICS.includes(g)).map((text) => ({ text, action: openSearchIncluding("genres", text) })),
    details: [{ label: "Magazine", value: (manga.serialization ?? []).map((s: any) => s.node.name).join(", ") || undefined }],
    related: relations.map((r) => toSeriesItem(r.node, { relation: r.relation_type_formatted, relationKind: toRelationKind(r.relation_type) })),
    recommended: recommended.map((r) => toSeriesItem(
      r.node, { note: r.num_recommendations > 1 ? `${r.num_recommendations} readers` : undefined, votes: r.num_recommendations },
    )),
    parts: { tags: { title: "Genres" } },
    // It is often several paragraphs long.
    extras: manga.background?.trim() ? [{ id: "background", title: "Background", component: { type: "text", text: manga.background.trim() } }] : [],
  };
}

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const manga = await fetchJson(`/manga/${encodeURIComponent(id)}`, { fields: "pictures" }, DAY, ctx);
  const pictures = [manga.main_picture, ...(manga.pictures ?? [])].filter(Boolean).map((p: any): V.Cover => ({ image: p.large ?? p.medium, thumbnail: p.medium }));
  return [...new Map(pictures.map((c) => [c.image, c])).values()];
}
