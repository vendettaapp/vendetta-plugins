import type * as V from "../../sdk/vendetta";
import { label } from "../../shared/library";
import { relationKind } from "../../shared/relations";
import { unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { DEMOGRAPHICS, DETAILS, ITEM, PUBLICATION, SITE, TYPES, allowed, get, isComic, isMature } from "./api";
import { LANGUAGES, cover, demographics, genres, item, named, names, originalTitle, score, title, year } from "./mapping";

const SERIES = `${DETAILS},end_date,rank,popularity,num_scoring_users,num_volumes,authors{first_name,last_name},background,serialization{name},related_manga{${ITEM}},recommendations{${ITEM}}`;

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const m = await get(`/manga/${encodeURIComponent(id)}`, { fields: SERIES }, HOUR, ctx);
  if (!isComic(m)) throw new Error("Novels can't be shown");
  const ok = allowed(ctx);
  const name = title(m), other = originalTitle(m), own = LANGUAGES[m.media_type]!;
  const stats: V.Stat[] = [];
  if (m.rank) stats.push({ icon: "crown", value: `#${m.rank}`, label: "Highest rated" });
  if (m.popularity) stats.push({ icon: "trophy", value: `#${m.popularity}`, label: "Most popular" });

  const staff: { name: string; id: number; role: string }[] = (m.authors ?? []).filter((a: any) => a.node)
    .map((a: any) => ({ id: a.node.id, name: [a.node.first_name, a.node.last_name].filter(Boolean).join(" "), role: a.role ?? "" }));
  const people = (work: RegExp): V.Person[] => staff.filter((s) => work.test(s.role)).map((s) => ({ name: s.name, action: { type: "openUrl", url: `${SITE}/people/${s.id}` } }));
  const chips = (list: (string | undefined)[]) => unique(list).map((text) => ({ text }));
  const titles = m.alternative_titles ?? {};
  // The site picks these, but its answers can still have anime or novels in them.
  const relations: any[] = (m.related_manga ?? []).filter((r: any) => ok(r.node));
  const recommended: any[] = (m.recommendations ?? []).filter((r: any) => ok(r.node));

  return {
    id: String(m.id), title: name, altTitles: names(m).filter((n) => n !== name), authors: unique(staff.map((s) => s.name)), cover: cover(m), url: `${SITE}/manga/${m.id}`,
    otherTitle: other, flag: other && other === titles.ja?.trim() ? named(m).country : undefined,
    names: [
      { title: "English", chips: chips([titles.en?.trim()]) }, { title: "Romanized", chips: chips([m.title]) }, { title: "Original", chips: chips([titles.ja?.trim()]) },
      { title: "Other Names", chips: chips((titles.synonyms ?? []).map((t: string) => t.trim())) },
    ].filter((g) => g.chips.length),
    reading: own === "ja" ? "rightToLeft" : own === "en" ? "leftToRight" : "vertical",
    ...named(m), mature: isMature(m), warning: isMature(m) ? "adult" : undefined,

    kind: { text: TYPES[m.media_type]! }, audience: demographics(m).map((text) => ({ text })),
    status: PUBLICATION[m.status], started: year(m.start_date), ended: year(m.end_date),
    // Only known once a series has ended.
    latestChapter: label(m.num_chapters) ?? undefined, chapterCount: m.num_chapters || undefined, volumeCount: m.num_volumes || undefined,
    writers: people(/story/i), artists: people(/art/i),

    score: score(m) ? { value: score(m)!, votes: m.num_scoring_users || undefined } : undefined,
    readers: m.num_list_users || undefined, numbers: stats,

    description: (m.synopsis ?? "").replace(/\s*[[(](?:Written by MAL Rewrite|Source:[^\])]*)[\])]\s*$/i, "").trim() || undefined,
    genres: genres(m), tags: genres(m).filter((g) => !DEMOGRAPHICS.includes(g)).map((text) => ({ text })),
    details: [
      { label: "Magazine", value: (m.serialization ?? []).map((s: any) => s.node.name).join(", ") || undefined },
      { label: "Background", value: m.background?.trim() || undefined },
    ],
    related: relations.map((r) => item(r.node, { relation: r.relation_type_formatted, relationKind: relationKind(r.relation_type) })),
    recommended: recommended.map((r) => item(r.node, { note: r.num_recommendations > 1 ? `${r.num_recommendations} readers` : undefined, votes: r.num_recommendations })),
    parts: { tags: { title: "Genres" } },
  };
}

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const m = await get(`/manga/${encodeURIComponent(id)}`, { fields: "pictures" }, DAY, ctx);
  const all = [m.main_picture, ...(m.pictures ?? [])].filter(Boolean).map((p: any): V.Cover => ({ image: p.large ?? p.medium, thumbnail: p.medium }));
  return [...new Map(all.map((c) => [c.image, c])).values()];
}
