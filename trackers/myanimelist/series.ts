import type * as V from "../../sdk/vendetta";
import { formatNumber } from "../../shared/library";
import { toRelationKind } from "../../shared/relations";
import { unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { DEMOGRAPHICS, DETAIL_FIELDS, ITEM_FIELDS, PUBLICATION, SITE, TYPE_NAMES, isAllowed, fetchJson, isComic, isMature } from "./api";
import { LANGUAGES, coverUrl, demographicNames, genreNames, toSeriesItem, titleFields, allTitles, originalTitle, formatScore, displayTitle, yearOf } from "./mapping";

const SERIES_FIELDS = `${DETAIL_FIELDS},end_date,rank,popularity,num_scoring_users,num_volumes,authors{first_name,last_name},background,serialization{name},related_manga{${ITEM_FIELDS}},recommendations{${ITEM_FIELDS}}`;

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const manga = await fetchJson(`/manga/${encodeURIComponent(id)}`, { fields: SERIES_FIELDS }, HOUR, ctx);
  if (!isComic(manga)) throw new Error("Novels can't be shown");
  const canShow = isAllowed(ctx);
  const title = displayTitle(manga), otherTitle = originalTitle(manga), originalLanguage = LANGUAGES[manga.media_type]!;
  const stats: V.Stat[] = [];
  if (manga.rank) stats.push({ icon: "crown", value: `#${manga.rank}`, label: "Highest rated" });
  if (manga.popularity) stats.push({ icon: "trophy", value: `#${manga.popularity}`, label: "Most popular" });

  const staff: { name: string; id: number; role: string }[] = (manga.authors ?? []).filter((a: any) => a.node)
    .map((a: any) => ({ id: a.node.id, name: [a.node.first_name, a.node.last_name].filter(Boolean).join(" "), role: a.role ?? "" }));
  const toPeople = (role: RegExp): V.Person[] =>
    staff.filter((s) => role.test(s.role)).map((s) => ({ name: s.name, action: { type: "openUrl", url: `${SITE}/people/${s.id}` } }));
  const toChips = (list: (string | undefined)[]) => unique(list).map((text) => ({ text }));
  const altTitles = manga.alternative_titles ?? {};
  // Related manga can include novels.
  const relations: any[] = (manga.related_manga ?? []).filter((r: any) => canShow(r.node));
  const recommended: any[] = (manga.recommendations ?? []).filter((r: any) => canShow(r.node));

  return {
    id: String(manga.id), title, altTitles: allTitles(manga).filter((n) => n !== title), authors: unique(staff.map((s) => s.name)), cover: coverUrl(manga), url: `${SITE}/manga/${manga.id}`,
    otherTitle, flag: otherTitle && otherTitle === altTitles.ja?.trim() ? titleFields(manga).country : undefined,
    names: [
      { title: "English", chips: toChips([altTitles.en?.trim()]) }, { title: "Romanised", chips: toChips([manga.title]) }, { title: "Original", chips: toChips([altTitles.ja?.trim()]) },
      { title: "Other Names", chips: toChips((altTitles.synonyms ?? []).map((t: string) => t.trim())) },
    ].filter((g) => g.chips.length),
    reading: originalLanguage === "ja" ? "rightToLeft" : originalLanguage === "en" ? "leftToRight" : "vertical",
    ...titleFields(manga), mature: isMature(manga), warning: isMature(manga) ? "adult" : undefined,

    kind: { text: TYPE_NAMES[manga.media_type]! }, audience: demographicNames(manga).map((text) => ({ text })),
    status: PUBLICATION[manga.status], started: yearOf(manga.start_date), ended: yearOf(manga.end_date),
    // The site only has the number of chapters once a series has ended.
    latestChapter: formatNumber(manga.num_chapters) ?? undefined, chapterCount: manga.num_chapters || undefined, volumeCount: manga.num_volumes || undefined,
    writers: toPeople(/story/i), artists: toPeople(/art/i),

    score: formatScore(manga) ? { value: formatScore(manga)!, votes: manga.num_scoring_users || undefined } : undefined,
    readers: manga.num_list_users || undefined, numbers: stats,

    description: (manga.synopsis ?? "").replace(/\s*[[(](?:Written by MAL Rewrite|Source:[^\])]*)[\])]\s*$/i, "").trim() || undefined,
    genres: genreNames(manga), tags: genreNames(manga).filter((g) => !DEMOGRAPHICS.includes(g)).map((text) => ({ text })),
    details: [
      { label: "Magazine", value: (manga.serialization ?? []).map((s: any) => s.node.name).join(", ") || undefined },
      { label: "Background", value: manga.background?.trim() || undefined },
    ],
    related: relations.map((r) => toSeriesItem(r.node, { relation: r.relation_type_formatted, relationKind: toRelationKind(r.relation_type) })),
    recommended: recommended.map((r) => toSeriesItem(
      r.node, { note: r.num_recommendations > 1 ? `${r.num_recommendations} readers` : undefined, votes: r.num_recommendations },
    )),
    parts: { tags: { title: "Genres" } },
  };
}

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const manga = await fetchJson(`/manga/${encodeURIComponent(id)}`, { fields: "pictures" }, DAY, ctx);
  const pictures = [manga.main_picture, ...(manga.pictures ?? [])].filter(Boolean).map((p: any): V.Cover => ({ image: p.large ?? p.medium, thumbnail: p.medium }));
  return [...new Map(pictures.map((c) => [c.image, c])).values()];
}
