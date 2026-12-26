import type * as V from "../../sdk/vendetta";
import { include, search } from "../../shared/filters";
import { label } from "../../shared/library";
import { type Link, TRACKERS, favicon, flag, language, linkGroups, namesByLanguage } from "../../shared/links";
import { optional } from "../../shared/missing";
import { compact } from "../../shared/numbers";
import { relationKind } from "../../shared/relations";
import { unhtml, unique } from "../../shared/text";
import { DAY, HOUR, date } from "../../shared/time";
import { COUNTRIES, MATURE_TAGS, STATUSES, TYPES, allowed, get, isMature, mature, ratings } from "./api";
import { categoryOf, genres, image, isDemographic, isGenre, item, named, stackItem, title, typePage, year } from "./mapping";

interface Edition { id: string; title: string; publisher?: string; volumes: number }

/** One entry for each language and kind of edition, whether it is on paper or not. */
function editions(collections: any[]): Edition[] {
  const best = new Map<string, any>();
  for (const c of collections) {
    if (c.type !== "volume" || !c.count_main) continue;
    const special = c.edition && c.edition.name !== "Standard Edition" ? c.edition.name.replace(/ Edition$/, "") : undefined;
    const title = [language(c.language?.iso) ?? c.language?.iso, special].filter(Boolean).join(" · ") || "Volumes";
    const before = best.get(title);
    if (!before || c.count_main > before.count_main || (c.count_main === before.count_main && c.medium === "paperback")) best.set(title, c);
  }
  return [...best].map(([title, c]) => ({ id: c.id, title, publisher: c.publisher?.name, volumes: c.count_main }))
    .sort((a, b) => a.title.length - b.title.length || b.volumes - a.volumes);
}

/** An edition's volumes, newest first. */
export async function volumes(edition: string, ctx: V.Context): Promise<V.MetadataRow[]> {
  const works: any[] = [];
  for (let page = 1; page <= 6; page++) {
    const data = await get(`/v1/collections/${encodeURIComponent(edition)}/works`, { limit: 50, page }, DAY, ctx);
    works.push(...data.data);
    if (!data.pagination?.next) break;
  }
  return works.sort((a, b) => b.sequence_numeric - a.sequence_numeric).map((w) => ({
    label: [`Volume ${w.sequence_string}`, w.sub_title].filter(Boolean).join(" · "),
    value: [w.release_date ? date(w.release_date) : "No date yet", w.pages && `${w.pages} pages`].filter(Boolean).join(" · "),
  }));
}

const RELATIONS: Record<string, string> = {
  adaptation: "Adaptation", alternative: "Alternative", cameo: "Cameo", character_focus: "Same characters", compilation: "Compilation", contains: "Contains",
  crossover: "Crossover", expansion: "Expansion", main: "Main story", parent: "Parent story", prequel: "Prequel", reboot: "Reboot", remake: "Remake", sequel: "Sequel",
  series: "Series", side_story: "Side story", source: "Source", spin_off: "Spin-off", summary: "Summary", uncollected: "Uncollected",
};
const WEIGHTS = ["core", "defining", "recurrent", "unweighted", "incidental"];

/** Whether a tag may be shown. Tags about anime say nothing about the series itself. */
export const isFine = (ctx: V.Context) => (t: any) =>
  !/anime/i.test(t.name) && (mature(ctx) || (!["erotica", "pornographic"].includes(t.content_rating) && !MATURE_TAGS.includes(t.name) && !t.name_path?.startsWith("Sexual Content")));

function links(s: any): V.ChipGroup[] {
  const list: Link[] = [];
  for (const [key, [name, address]] of Object.entries(TRACKERS)) {
    const id = s.source?.[key]?.id;
    if (id) list.push({ group: "Trackers", name, url: address(String(id)) });
  }
  for (const l of s.links ?? []) {
    if (l.type === "piracy" || l.type === "news" || /\/anime\b/i.test(l.url)) continue;
    const isReading = l.type === "webplatform" || l.type === "publisher";
    const group = l.type === "retailer" ? "Shops" : !isReading ? "Resources" : l.language === s.original_language ? "Raws" : l.language === "en" ? "English" : "Other Languages";
    list.push({ group, name: l.name_display, url: l.url, language: l.language });
  }
  return linkGroups(list);
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  let s = (await get(`/v2/series/${encodeURIComponent(id)}`, { schema: "full" }, HOUR, ctx)).data;
  // Two entries for the same series become one.
  for (let hops = 0; s.state === "merged" && s.merged_with && hops < 5; hops++) s = (await get(`/v2/series/${s.merged_with}`, { schema: "full" }, HOUR, ctx)).data;
  const more = (path: string, query: V.RequestOptions["query"]) => optional<any[]>(get(path, query, DAY, ctx).then((r) => r.data), []);
  const listed = { content_rating: ratings(ctx), schema: "full", limit: 16 };
  const [relations, readers, similar, collections, stacks] = await Promise.all([
    more(`/v1/series/${s.id}/relationships`, { not_type: "parody", content_rating: ratings(ctx), limit: 50 }),
    more(`/v2/series/${s.id}/readers-also-like`, listed),
    more(`/v2/series/${s.id}/similar`, listed),
    more(`/v1/series/${s.id}/collections`, { limit: 50 }),
    more("/v2/stacks/search", { series_id: s.id, sort_by: "vote_count_desc", content_rating: ratings(ctx), limit: 12 }),
  ]);

  const ok = allowed(ctx);
  const name = title(s, ctx);
  const url: string = s.canonical_url;
  const those = (test: (t: any) => boolean): string[] => (s.titles ?? []).filter(test).map((t: any) => t.title);
  // The original names first, then English ones, then the rest.
  const seen = new Set([name.toLowerCase()]);
  const isFrom = (t: any, ending = "") => t.language === `${s.original_language}${ending}`;
  const alternatives = [
    ...those((t) => isFrom(t) && t.is_primary), ...those((t) => isFrom(t)), ...those((t) => isFrom(t, "-Latn")),
    ...those((t) => t.language === "en"), ...those((t) => t.is_primary), ...those(() => true),
  ].filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));

  const buttons: V.ActionButton[] = [];
  const official = (s.links ?? []).find((l: any) => l.language === "en" && l.type === "webplatform") ?? (s.links ?? []).find((l: any) => l.language === "en" && l.type === "publisher");
  if (official) buttons.push({ title: "Official", icon: "book", action: { type: "openUrl", url: official.url } });

  const people = (list: string[] = []): V.Person[] =>
    unique(list).map((n) => ({ name: n, action: { type: "openPage", page: { id: "person", title: n, params: { name: n } } } }));
  const fine: any[] = (s.tags ?? []).filter(isFine(ctx));
  const publishers = [...(s.publishers ?? [])].sort((a: any, b: any) => rank(b) - rank(a));
  function rank(p: any) {
    return p.language === s.original_language ? 2 : p.language === "en" ? 1 : 0;
  }
  const own: V.Stat[] = s.rating ? [{ label: "MangaBaka", icon: "scale", value: String(Math.round(s.rating)) }] : [];
  const scores = Object.entries(TRACKERS)
    .filter(([key]) => s.source?.[key]?.rating_normalized)
    .map(([key, [site, address]]): V.Stat => {
      const url = address(String(s.source[key].id));
      return { label: site, image: favicon(url), value: String(s.source[key].rating_normalized), action: { type: "openUrl", url } };
    });
  const others = fine.filter((t) => !isGenre(t) && !t.is_spoiler);
  const isWeighted = others.some((t) => t.weight !== "unweighted");
  const categories = new Map<string, any[]>();
  for (const t of others.filter((t) => !isWeighted || t.weight !== "unweighted").sort((a, b) => WEIGHTS.indexOf(a.weight) - WEIGHTS.indexOf(b.weight))) {
    const category = categoryOf(t);
    categories.set(category, [...(categories.get(category) ?? []), t]);
  }
  const tags: V.ChipGroup[] = [
    { title: "Genres", chips: fine.filter((t) => t.is_genre).map((t) => ({ text: t.name, action: include("genres", t.name) })) },
    { title: "Made For", chips: fine.filter(isDemographic).map((t) => ({ text: t.name, action: search({ demographic: { type: "select", value: t.name } }) })) },
    ...[...categories].sort((a, b) => b[1].length - a[1].length).map(([title, list]) => ({
      title,
      chips: list.map((t): V.Chip => ({ text: t.name, weight: 3 - WEIGHTS.indexOf(t.weight) > 0 ? 3 - WEIGHTS.indexOf(t.weight) : undefined, action: include("tags", t.name) })),
    })),
  ].filter((g) => g.chips.length);
  const sites = links(s);
  const available = editions(collections);
  const related = relations.filter((r) => ok(r.series));

  const highlights: V.Chip[] = [];
  const { global, type: within } = s.popularity ?? {};
  if (global?.current) highlights.push({ text: `#${global.current}`, icon: "crown" });
  if (within?.current && s.type in COUNTRIES) highlights.push({ text: `#${within.current}`, detail: TYPES[s.type], icon: "trophy" });

  const liked = readers.filter((r) => ok(r.series)).slice(0, 16);
  const known = new Set([...liked, ...related].map((r) => r.series.id));
  const extras: V.Section[] = [];
  if (publishers.length)
    extras.push({
      id: "publishers", title: "Publishers",
      component: {
        type: "chips", layout: "columns", limit: 6,
        groups: [{ chips: publishers.map((p: any): V.Chip => ({ text: p.name, flag: flag(p.language), action: search({ publisher: { type: "text", value: p.name } }) })) }],
      },
    });
  if (stacks.length) extras.push({ id: "in-stacks", title: "In These Stacks", component: { type: "collections", items: stacks.map(stackItem) } });
  const volumes = `volumes:${available[0]?.id}`;
  if (available.length)
    extras.push({
      id: volumes,
      title: available.length > 1 ? "Volumes" : `${available[0]!.title} Volumes`,
      subtitle: available.length > 1 ? undefined : available[0]!.publisher,
      selectors: available.length > 1 ? [{ id: "edition", style: "menu", options: available.map((e) => ({ id: e.id, title: e.title })) }] : undefined,
      placeholder: { type: "facts" },
    });

  return {
    id: String(s.id), title: name, altTitles: alternatives, authors: unique<string>([...(s.authors ?? []), ...(s.artists ?? [])]), cover: image(s.cover, 480), url,
    otherTitle: alternatives[0], flag: flag(s.original_language), names: namesByLanguage((s.titles ?? []).map((t: any) => [t.language, t.title]), s.original_language),
    reading: s.type === "manga" ? "rightToLeft" : ["manhwa", "manhua"].includes(s.type) ? "vertical" : undefined,
    ...named(s), mature: isMature(s), warning: s.content_rating && s.content_rating !== "safe" ? s.content_rating[0].toUpperCase() + s.content_rating.slice(1) : undefined,

    kind: TYPES[s.type] ? { text: TYPES[s.type]!, action: s.type in COUNTRIES ? typePage(s.type) : undefined } : undefined,
    // The tags have the ones to open.
    audience: fine.filter(isDemographic).map((t) => ({ text: t.name })),
    status: s.status in STATUSES ? s.status : undefined, licensed: s.is_licensed ?? false, started: year(s.published?.start_date), ended: year(s.published?.end_date),
    latestChapter: label(s.total_chapters) ?? undefined, finalChapter: label(s.total_chapters) ?? undefined, finalVolume: label(s.final_volume) ?? undefined,
    highlights, writers: people(s.authors), artists: people(s.artists), buttons,

    ratings: [...own, ...scores],
    description: s.description ? unhtml(s.description) : undefined,
    genres: genres(s), tagGroups: tags, linkGroups: sites,
    related: related.map((r) => item(r.series, ctx, { note: RELATIONS[r.relation_type] ?? "Related", relationKind: relationKind(r.relation_type) })),
    recommended: liked.map((r) => item(r.series, ctx, { note: `${compact(r.shared_users)} readers`, votes: r.shared_users })),
    alike: similar.filter((r) => ok(r.series) && !known.has(r.series.id)).slice(0, 16).map((r) => item(r.series, ctx, r.shared_tags_total ? { note: `${r.shared_tags_total} shared tags` } : {})),

    extras,
    tabs: [
      { id: "about", parts: ["description", "details", "publishers", "tags", "links"] },
      { id: "covers", parts: ["covers"] },
      { id: "similar", parts: ["related", "recommended", "alike", "in-stacks"] },
      { id: "volumes", title: "Volumes", parts: [volumes] },
    ],
    parts: { covers: { load: `covers:${s.id}` }, recommended: { title: "Readers Also Like", shows: "rail" } },
  };
}

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const s = (await get(`/v2/series/${encodeURIComponent(id)}`, { schema: "full" }, HOUR, ctx)).data;
  // Long series have a thousand of them, so take the languages that matter to the reader.
  const own = unique<string>([s.original_language, "en", ctx.locale.slice(0, 2).toLowerCase()]);
  const all = async (language?: string[]) => {
    const found: any[] = [];
    for (let page = 1; page <= 8; page++) {
      const data = await get(`/v1/series/${s.id}/images`, { type: ["volume", "chapter", "season", "other"], language, limit: 50, page }, DAY, ctx);
      found.push(...data.data);
      if (!data.pagination?.next) break;
    }
    return found;
  };
  let found = await all(own);
  if (!found.length) found = await all();
  const kinds: Record<string, string> = { volume: "Volume", chapter: "Chapter", season: "Season" };
  const list = found
    .filter((i) => i.image?.url_template && (mature(ctx) || !["erotica", "pornographic"].includes(i.content_rating)))
    .map((i): V.Cover => ({
      image: image(i.image, 960)!,
      thumbnail: image(i.image, 480),
      label: unique<string>([kinds[i.type] && i.index && `${kinds[i.type]} ${i.index}`, language(i.language)]).join(" · ") || undefined,
    }));
  return list.length || !s.cover?.url_template ? list : [{ image: image(s.cover, 960)!, thumbnail: image(s.cover, 480) }];
}
