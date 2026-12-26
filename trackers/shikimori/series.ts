import type * as V from "../../sdk/vendetta";
import { search } from "../../shared/filters";
import { label } from "../../shared/library";
import { type Link, linkRows } from "../../shared/links";
import { optional } from "../../shared/missing";
import { scoreCounts, sum } from "../../shared/numbers";
import { relationKind } from "../../shared/relations";
import { unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { isEnglish } from "../../shared/words";
import { ITEM, PUBLICATION, allowed, ask, isComic, rest } from "./api";
import { bbcode, cover, item, kind, named, names, original, spelled, title } from "./mapping";
import { type Word, say } from "./texts";

const SERIES = `${ITEM} malId url description licenseNameRu franchise volumes licensors releasedOn{year}
  scoresStats{score count} statusesStats{status count} publishers{id name} genres{id}
  externalLinks{kind url} personRoles{rolesEn person{id name russian poster{mainUrl}}} characterRoles{rolesEn character{id name russian poster{mainUrl}}}
  related{relationKind manga{${ITEM}}}`;

export const genreSearch = (g: any): V.Action =>
  search(g.kind === "demographic" ? { demographic: { type: "select", value: g.id } } : { genres: { type: "multiSelect", include: [g.id] } });

/** What the site's kinds of links are. The rest is about anime or novels, or sites to read on that aren't official. */
const SITES: Record<string, [Link["group"], name: string, language?: string]> = {
  wikipedia: ["Resources", "Wikipedia"], twitter: ["Resources", "X"], youtube: ["Resources", "YouTube"], world_art: ["Resources", "World Art"],
  anime_news_network: ["Trackers", "Anime News Network"], myanimelist: ["Trackers", "MyAnimeList"], mangaupdates: ["Trackers", "MangaUpdates"],
  amazon: ["Shops", "Amazon"],
};
function links(m: any, ctx: V.Context): V.MetadataRow[] {
  const all: Link[] = [];
  for (const { kind, url } of m.externalLinks ?? []) {
    const secure = url.replace(/^http:/, "https:");
    if (kind === "official_site") all.push({ group: "Raws", name: /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(url)?.[1] ?? say(ctx)("officialSite"), url: secure });
    const known = SITES[kind];
    if (known) all.push({ group: known[0], name: known[1], url: secure, language: known[2] ?? /^https?:\/\/(\w+)\.wikipedia/.exec(url)?.[1] });
  }
  return linkRows(all).map((r) => ({ ...r, label: say(ctx)(`link_${r.label}` as Word) }));
}

export const record = async (id: number, ctx: V.Context): Promise<any> => {
  const m = (await ask(`{mangas(ids:"${id}",censored:false){${SERIES}}}`, HOUR, ctx)).mangas[0];
  if (!isComic(m)) throw new Error(`Shikimori has no manga ${id}`);
  return m;
};

/** What belongs together most comes first. */
export const RELATIONS = ["parent_story", "prequel", "sequel", "side_story", "spin_off", "full_story", "summary", "alternative_version", "alternative_setting", "adaptation", "character", "other"];
export const related = (m: any, ctx: V.Context): any[] => (m.related ?? []).filter((r: any) => allowed(ctx)(r.manga));
export const relatedItem = (r: any, ctx: V.Context): V.SeriesItem =>
  item(r.manga, ctx, { relationKind: relationKind(r.relationKind), relation: say(ctx)(RELATIONS.includes(r.relationKind) ? (`rel_${r.relationKind}` as Word) : "rel_other"), subtitle: [kind(r.manga, ctx), r.manga.airedOn?.year].filter(Boolean).join(" · ") });
const LISTED: Record<string, V.TrackingStatus> = { planned: "planned", watching: "reading", rewatching: "rereading", completed: "completed", on_hold: "onHold", dropped: "dropped" };

export async function series(address: string, ctx: V.Context): Promise<V.SeriesForm> {
  // Addresses on the site look like "z44347-one-punch-man".
  const id = Number(/^[a-z]*(\d+)/.exec(address)?.[1]);
  const t = say(ctx);
  const [m, near] = await Promise.all([
    record(id, ctx),
    optional(rest(`mangas/${id}/similar`, {}, DAY, ctx), []),
  ]);
  const name = title(m, ctx);
  const alternatives = names(m).filter((n) => n !== name);

  const counts: any[] = [...(m.scoresStats ?? [])].sort((a, b) => b.score - a.score);
  const votes = sum(counts.map((c) => c.count));
  const lists: any[] = (m.statusesStats ?? []).filter((s: any) => s.count && s.status in LISTED);
  const average = votes ? (sum(counts.map((c) => c.score * c.count)) / votes).toFixed(2) : undefined;
  // New series have neither.
  const main: string | undefined = m.score ? String(m.score) : average;

  const staff: any[] = (m.personRoles ?? []).filter((r: any) => r.person);
  const authors = staff.filter((r) => r.rolesEn.some((role: string) => /story|creator|writ|script/i.test(role)));
  const artists = staff.filter((r) => r.rolesEn.some((role: string) => /\bart\b|illustrat/i.test(role)));
  const ofKind = (kind: string): V.Chip[] => (m.genres ?? []).filter((g: any) => g.kind === kind).map((g: any) => ({ text: named(g, ctx), action: genreSearch(g) }));
  const picture = (o: any): string | undefined => o.poster?.mainUrl ?? undefined;
  const jobs = (r: any) => unique([authors.includes(r) && t("author"), artists.includes(r) && t("artist")]).join(", ");
  const people = (roles: any[]) => roles.map((r): V.Person => ({
    name: named(r.person, ctx), image: picture(r.person), detail: jobs(r), action: { type: "openPage", page: { id: "person", title: named(r.person, ctx), params: { id: r.person.id } } },
  }));
  const sites = links(m, ctx);
  const connected = related(m, ctx);
  const similar = near.filter(isComic).slice(0, 30).map((s: any) => String(s.id));

  const groups: [Word, (string | null | undefined)[]][] = [
    ["names_russian", [m.russian, m.licenseNameRu]], ["names_romaji", [m.name]], ["names_english", [m.english]], ["names_original", [m.japanese]], ["names_other", m.synonyms ?? []],
  ];
  return {
    language: isEnglish(ctx) ? "en" : "ru",
    id: String(m.id), title: name, altTitles: alternatives, authors: unique<string>([...authors, ...artists].map((r) => named(r.person, ctx))), cover: cover(m), url: m.url,
    otherTitle: original(m, ctx), flag: spelled(m).country,
    names: groups.map(([word, list]) => ({ title: t(word), chips: unique<string>(list.map((n) => n?.trim())).map((text) => ({ text })) })).filter((g) => g.chips.length),
    reading: m.kind === "manhwa" || m.kind === "manhua" ? "vertical" : "rightToLeft",
    ...spelled(m), mature: m.isCensored ?? false, warning: m.isCensored ? t("adult") : undefined,

    kind: kind(m, ctx) ? { text: kind(m, ctx)! } : undefined, highlights: ofKind("demographic"),
    status: PUBLICATION[m.status], started: m.airedOn?.year ? String(m.airedOn.year) : undefined, ended: m.releasedOn?.year ? String(m.releasedOn.year) : undefined,
    // Only known once a series has ended.
    latestChapter: label(m.chapters) ?? undefined, chapterCount: m.chapters || undefined, volumeCount: m.volumes || undefined,
    writers: people(authors), artists: people(artists),

    score: main ? {
      value: main, votes, average, note: votes ? t("scoreNote") : undefined,
      counts: votes ? scoreCounts((score) => counts.find((c) => c.score === score)?.count) : [],
    } : undefined,
    readers: sum(lists.map((s) => s.count)) || undefined,
    lists: lists.map((s) => ({ status: LISTED[s.status], title: t(`list_${s.status}` as Word), count: s.count })),

    description: bbcode(m.description ?? "") || undefined,
    genres: (m.genres ?? []).map((g: any) => named(g, ctx)), tags: [...ofKind("genre"), ...ofKind("theme")],
    details: [
      { label: t("publisher"), chips: (m.publishers ?? []).map((p: any): V.Chip => ({ text: p.name, action: search({ publisher: { type: "multiSelect", include: [p.id] } }) })) },
      { label: t("licensor"), value: m.licensors?.join(", ") },
    ],
    characters: (m.characterRoles ?? []).filter((r: any) => r.rolesEn.includes("Main") && r.character).slice(0, 12)
      .map(({ character: c }: any) => ({ name: named(c, ctx), image: picture(c), action: { type: "openPage", page: { id: "character", title: named(c, ctx), params: { id: c.id } } } })),
    links: sites,

    tabs: [
      { id: "about", parts: ["description", "tags", "scores", "lists", "characters", "authors", "alike", "details", "links"] },
      { id: "related", parts: ["related"] },
    ],
    parts: {
      tags: { title: t("genres") },
      ...(main ? { scores: { count: String(votes), subtitle: `${main} · ${t(`score_${Math.min(10, Math.max(1, Math.floor(Number(main))))}` as Word)}` } } : {}),
      ...(similar.length ? { alike: { load: `similar:${similar.join(",")}` } } : {}),
      ...(connected.length ? { related: {
        load: `related:${m.id}`, count: String(connected.length), shows: "list" as const,
        selectors: connected.length > 3 ? [{ id: "sort", style: "menu", options: [{ id: "relation", title: t("byRelation") }, { id: "year", title: t("byYear") }] }] : undefined,
        seeAll: m.franchise ? { type: "openPage", page: { id: "franchise", title: t("franchise"), params: { name: m.franchise } } } : undefined,
      } } : {}),
    },
  };
}

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const poster = (await ask(`{mangas(ids:"${Number(id)}",censored:false){poster{originalUrl main2xUrl}}}`, DAY, ctx)).mangas[0]?.poster;
  return poster ? [{ image: poster.originalUrl, thumbnail: poster.main2xUrl }] : [];
}
