import type * as V from "../../sdk/vendetta";
import { label } from "../../shared/library";
import { type Link, TRACKERS, linkRows, namesByLanguage } from "../../shared/links";
import { optional } from "../../shared/missing";
import { compact, sum } from "../../shared/numbers";
import { unique } from "../../shared/text";
import { DAY, HOUR, isoTime } from "../../shared/time";
import { isEnglish } from "../../shared/words";
import { MATURE, PUBLICATION, SITE, allowed, get, info, isMature, mature, remembered } from "./api";
import { byReaders, collection, demographic, genreChip, genres, inLists, item, nameOf, open, otherTitle, review, scores, synopsis, title, titles, typeOf, when } from "./mapping";
import { type Text, counted, t, translated } from "./texts";

/** How it is called from either side. */
const RELATIONS: Record<string, [to: Text, from: Text]> = {
  sequel: ["sequel", "prequel"], side_story: ["side_story", "parent"], spin_off: ["spin_off", "origin"], summary: ["summary", "full"], adaptation: ["adaptation", "source"],
  alternative_version: ["alternative_version", "alternative_version"], alternative_setting: ["alternative_setting", "alternative_setting"],
};
export function relation(list: any[], slug: string, other: string): Text {
  for (const r of list) {
    if (r.content_type !== "manga" || r.related_content_type !== "manga") continue;
    if (r.slug === slug && r.related_slug === other) return RELATIONS[r.relation_type]?.[0] ?? "related";
    if (r.slug === other && r.related_slug === slug) return RELATIONS[r.relation_type]?.[1] ?? "related";
  }
  return "universe";
}

/** One-shots and doujinshi can come from anywhere, which only the letters of their name tell. */
const own = (m: any): string => (m.media_type === "manhwa" || /[가-힣]/.test(m.title_native ?? "") ? "ko" : m.media_type === "manhua" ? "zh" : "ja");

function links(m: any, ctx: V.Context): V.MetadataRow[] {
  const all: Link[] = (m.external ?? []).map(({ url, text, type }: any): Link => {
    const host = /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(url)?.[1] ?? text;
    if (type === "read") return { group: "Other Languages", name: text, url, language: "uk" };
    return { group: "Resources", name: text === "Official Site" ? host : text, url, language: /^(\w\w)\.wikipedia\.org$/.exec(host)?.[1] };
  });
  if (m.mal_id) all.push({ group: "Trackers", name: TRACKERS.my_anime_list[0], url: TRACKERS.my_anime_list[1](String(m.mal_id)) });
  return linkRows(all).map((row) => ({ ...row, label: translated(row.label, ctx) }));
}

/** The most characters that a page shows. */
const CAST = 30;

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const m = await info(id, ctx);
  const path = encodeURIComponent(m.slug);
  const nothing = { list: [], pagination: { page: 1, pages: 1 } };
  const authors: any[] = m.authors ?? [];
  const withRole = (role: RegExp) => authors.filter((a) => a.roles.some((r: any) => role.test(r.name_en ?? r.slug)));
  const writers = withRole(/story|writ|creator|script/i);
  const artists = withRole(/\bart\b|illustrat|draw/i);
  const main = (writers[0] ?? authors[0])?.person;
  const opinionCount = sum(Object.values<number>(m.review_stats ?? {}));
  const [characters, franchise, said, works, gathered] = await Promise.all([
    optional(get(`/manga/${path}/characters?size=${CAST}`, DAY, ctx), nothing),
    m.has_franchise ? optional(get(`/related/manga/${path}/franchise`, DAY, ctx), null) : null,
    opinionCount
      ? optional(remembered(`/comments/manga/${path}/list?size=15`, { comment_type: "review", sort: ["vote_score:desc", "created:desc"] }, HOUR, ctx), nothing)
      : nothing,
    main ? optional(get(`/people/${encodeURIComponent(main.slug)}/manga?page=1&size=50`, DAY, ctx), nothing) : nothing,
    optional(remembered("/collections?page=1&size=3", { content_type: "manga", content: [m.slug], only_public: true, sort: ["system_ranking:desc", "created:desc"] }, HOUR, ctx), nothing),
  ]);

  const ok = allowed(ctx);
  const name = title(m, ctx);
  const url = `${SITE}/manga/${path}`;
  const alternatives = titles(m).filter((other) => other.toLowerCase() !== name.toLowerCase());
  const language = own(m);

  const counts = scores(m);
  const isScored = counts.some((c) => c.count);
  const lists = inLists(m, ctx);
  const numbers: V.Stat[] = [];
  if (m.native_score) numbers.push({ icon: "star", value: m.native_score.toFixed(2), label: `${compact(m.native_scored_by)} ${t("onHikka", ctx)}` });
  if (m.favourites_count) numbers.push({ icon: "heart", value: compact(m.favourites_count), label: counted(m.favourites_count, "favourites", ctx) });
  const people = (list: any[]) => list.map((a): V.Person => ({
    name: nameOf(a.person, ctx), image: a.person.image ?? undefined, detail: [writers.includes(a) && t("author", ctx), artists.includes(a) && t("artist", ctx)].filter(Boolean).join(", "),
    action: open("person", nameOf(a.person, ctx), { id: a.person.slug }),
  }));
  const ofType = (...types: string[]) => (m.genres ?? []).filter((g: any) => types.includes(g.type) && (mature(ctx) || !MATURE.includes(g.slug)));

  const cast = characters.list.map(({ main, character: c }: any): V.Person => ({
    name: nameOf(c, ctx), image: c.image ?? undefined, detail: main ? t("mainRole", ctx) : undefined, action: { type: "openUrl", url: `${SITE}/characters/${c.slug}` },
  }));
  const tags = ofType("genre", "explicit", "demographic", "theme").map((g: any) => genreChip(g, ctx));
  const sites = links(m, ctx);
  const related = (franchise?.manga ?? []).filter((r: any) => r.slug !== m.slug && ok(r));
  const shown = new Set([m.slug, ...related.map((r: any) => r.slug)]);
  const more = byReaders(works, ctx).filter((w) => !shown.has(w.slug)).slice(0, 20);
  const opinions = said.list.filter((r: any) => r.review && r.text && !r.hidden).map((r: any) => review(r, ctx));

  const collected = gathered.list.filter((c: any) => mature(ctx) || !c.nsfw);
  const isInBoth = m.synopsis_ua && m.synopsis_en;
  const languages = [{ id: "uk", title: "UA" }, { id: "en", title: "EN" }];

  const extras: V.Section[] = [];
  if (lists.length && isScored)
    extras.push({ id: `numbers:${m.slug}`, placeholder: { type: "numbers", layout: "stack" }, selectors: [{ id: "about", style: "heading", options: [{ id: "lists", title: t("lists", ctx) }, { id: "scores", title: t("scores", ctx) }] }] });
  if (collected.length) extras.push({ id: "collections", title: t("collections", ctx), count: collected.length === gathered.list.length ? String(gathered.pagination.total ?? collected.length) : undefined, component: { type: "collections", layout: "list", items: collected.map((c: any) => collection(c, ctx)) } });
  if (more.length) extras.push({ id: "works", title: `${t("moreBy", ctx)}${isEnglish(ctx) ? "" : ":"} ${nameOf(main, ctx)}`, component: { type: "series", items: more.map((w) => item(w, ctx)) } });

  return {
    language: isEnglish(ctx) ? "en" : "uk",
    id: m.slug, title: name, altTitles: alternatives, authors: unique<string>([...writers, ...artists].map((a) => nameOf(a.person, ctx))), cover: m.image ?? undefined, url,
    otherTitle: otherTitle(m, ctx),
    names: namesByLanguage(
      [
        [language, m.title_native],
        // Only another name when it isn't the English one again.
        [`${language}-Latn`, m.title_original === m.title_en ? null : m.title_original],
        ["en", m.title_en],
        ["uk", m.title_ua],
        ...(m.synonyms ?? []).map((other: string): [string | null, string] => [/[а-яіїєґ]/i.test(other) ? "uk" : null, other]),
      ],
      language,
    ).map((group) => ({ ...group, title: translated(group.title!, ctx) })),
    reading: language === "ja" ? "rightToLeft" : "vertical",
    mature: isMature(m), warning: isMature(m) ? t("adult", ctx) : undefined,

    kind: typeOf(m, ctx) ? { text: typeOf(m, ctx) } : undefined, audience: demographic(m, ctx) ? [{ text: demographic(m, ctx)! }] : [],
    status: PUBLICATION[m.status], started: isoTime(m.start_date)?.slice(0, 4) ?? (m.year ? String(m.year) : undefined), ended: isoTime(m.end_date)?.slice(0, 4),
    // Only known once a series has ended.
    latestChapter: label(m.chapters) ?? undefined, chapterCount: m.chapters || undefined, volumeCount: m.volumes || undefined,
    writers: people(writers), artists: people(artists),

    score: m.score ? { value: m.score.toFixed(2), votes: m.scored_by, counts: isScored ? counts : [], note: t("fromMal", ctx) } : undefined,
    readers: sum(lists.map((l) => l.count)) || undefined, numbers, lists,

    // With a choice, it comes from `section`.
    description: isInBoth ? undefined : synopsis(m, ctx),
    genres: genres(m, ctx), tags,
    details: [
      { label: t("magazine", ctx), chips: (m.magazines ?? []).map((g: any): V.Chip => ({ text: g.name_en, action: open("magazine", g.name_en, { id: g.slug }) })) },
      { label: t("translation", ctx), value: m.translated_ua ? t("translated", ctx) : undefined },
    ],
    characters: cast, links: sites,
    related: related.map((r: any) => item(r, ctx, { subtitle: when(r, ctx), relation: t(relation(franchise.relations, m.slug, r.slug), ctx) })),
    reviews: opinions,

    extras,
    tabs: [
      { id: "about", parts: ["description", "tags", "details", ...(lists.length && isScored ? [`numbers:${m.slug}`] : ["scores", "lists"]), "collections", "links"] },
      { id: "characters", parts: ["characters", "authors"] },
      { id: "similar", title: t(related.length ? "franchise" : "related", ctx), parts: ["related", "works"] },
      { id: "reviews", parts: ["reviews"] },
    ],
    parts: {
      ...(isInBoth ? { description: { load: `description:${m.slug}`, selectors: [{ id: "language", options: isEnglish(ctx) ? languages.reverse() : languages }] } } : {}),
      tags: { title: t("genres", ctx) },
      characters: { shows: "grid" },
      related: { title: t("franchise", ctx), count: String(related.length), shows: "list" },
      reviews: { count: String(opinionCount) },
    },
  };
}

export const covers = async (id: string, ctx: V.Context): Promise<V.Cover[]> => {
  const { image } = await info(id, ctx);
  return image ? [{ image }] : [];
};
