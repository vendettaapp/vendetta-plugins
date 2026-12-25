import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { language } from "../../shared/links";
import { optional } from "../../shared/missing";
import { compact } from "../../shared/numbers";
import { HOUR, isoTime } from "../../shared/time";
import { ORIGINS, allowed, comicPage } from "./api";
import { chapter, item, kind } from "./mapping";

// Everything a group released. Not in Comick's documentation, but open to everyone like the rest, and only this page depends on it.

/** One after the other from the same series count as one release: groups often bring many at once. */
export interface Release { slug: string; lang: string; at?: string; volume?: string; numbers: string[] }
interface Group { title: string; chapters: number; followers: number; series: { slug: string; country: string; followers: number }[]; releases: Release[]; hasMore: boolean }

const AT_ONCE = 18;

export const groupPage = (title: string, slug: string): V.PageRef => ({ id: "group", title, params: { slug } });

export function releases(chapters: any[]): Release[] {
  const all: Release[] = [];
  for (const c of chapters) {
    const last = all.at(-1);
    if (!c.md_comics) continue;
    if (last && c.chap && last.numbers.length && last.slug === c.md_comics.slug && last.lang === c.lang) last.numbers.push(c.chap);
    else all.push({ slug: c.md_comics.slug, lang: c.lang, at: isoTime(c.created_at), volume: c.vol ?? undefined, numbers: c.chap ? [c.chap] : [] });
  }
  return all;
}
/** "Ch. 79", "Ch. 78, 79" or "Ch. 1–79". Some are ranges already, such as "9 - 11". */
export function called({ numbers, volume }: Release): string | undefined {
  const sorted = [...new Set(numbers)].sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b)).map((n) => n.split(/\s*-\s*/));
  if (!sorted.length) return volume ? `Vol. ${volume}` : undefined;
  return chapter(sorted.length < 3 ? sorted.map((n) => n.join("–")).join(", ") : `${sorted[0]![0]}–${sorted.at(-1)!.at(-1)}`);
}

/** Every answer has all series of the group and is a megabyte large, so only what is shown stays. */
const group = (slug: string, page: number, ctx: V.Context): Promise<Group> =>
  ctx.memo(`group:${slug}:${page}`, HOUR / 4, async () => {
    const g = await ctx.http.json(`${API}/group/${encodeURIComponent(slug)}`, { query: { page } });
    return {
      title: g.group.title, chapters: g.group.chapter_count ?? g.total, followers: g.group.follow_count ?? 0,
      series: g.comics.map((c: any) => ({ slug: c.slug, country: c.country, followers: c.user_follow_count ?? 0 })).sort((a: any, b: any) => b.followers - a.followers),
      releases: releases(g.chapters), hasMore: g.chapters.length > 0 && page * g.limit < g.total,
    };
  });

export const groupSections: V.Section[] = [
  { id: "groupNumbers", placeholder: { type: "numbers", layout: "strip" } },
  {
    id: "groupReleases",
    selectors: [
      { id: "show", options: [{ id: "latest", title: "Latest Chapters" }, { id: "series", title: "All Series" }] },
      { id: "origin", style: "menu", options: [{ id: "all", title: "All types" }, { id: "Manga", title: "Manga" }, { id: "Manhwa", title: "Manhwa" }, { id: "Manhua", title: "Manhua" }, { id: "Others", title: "Others" }] },
    ],
    placeholder: "updates",
    endless: true,
  },
];

export async function groupNumbers(slug: string, ctx: V.Context): Promise<V.SectionContent> {
  const [g, rated] = await Promise.all([
    group(slug, 1, ctx),
    optional(ctx.http.json(`${API}/group/${encodeURIComponent(slug)}/rating`, { cacheSeconds: HOUR }), null),
  ]);
  const items: V.Stat[] = [{ icon: "book", value: compact(g.series.length), label: "Series" }, { icon: "list", value: compact(g.chapters), label: "Chapters" }];
  if (g.followers) items.push({ icon: "bookmark", value: compact(g.followers), label: "Followers" });
  if (rated?.rating_count) items.push({ icon: "star", value: Number(rated.rating).toFixed(1), label: `${compact(rated.rating_count)} votes` });
  return { component: { type: "numbers", layout: "strip", items } };
}

/** `cursor` is the page on Comick and the place in it. */
export async function groupReleases(slug: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const showsSeries = selected.show === "series";
  const origin = selected.origin && selected.origin !== "all" ? selected.origin : undefined;
  let [page, place] = (cursor ?? "1:0").split(":").map(Number) as [number, number];
  let items: V.SeriesItem[] = [];
  let next: string | null = null;
  // Not everything may be shown, so look a little further until there is something.
  for (let tries = 0; tries < 4 && items.length < 6; tries++) {
    const g = await group(slug, page, ctx);
    const origins = new Map(g.series.map((s) => [s.slug, ORIGINS[s.country] ?? "Others"]));
    const fits = (s: { slug: string }) => !origin || (origins.get(s.slug) ?? "Others") === origin;
    const all: (Release | { slug: string })[] = (showsSeries ? g.series : g.releases).filter(fits);
    const some = all.slice(place, place + AT_ONCE);
    // The answer doesn't say who a series is for, nor by which id lists know it.
    const slugs = [...new Set(some.map((s) => s.slug))];
    const known = new Map(await Promise.all(slugs.map(async (s) => [s, await comicPage(s, ctx)] as const)));
    items.push(...some.flatMap((one) => {
      const comic = known.get(one.slug);
      if (!comic || !allowed(ctx)(comic)) return [];
      if (!("numbers" in one)) return [item(comic)];
      const lang = one.lang === "en" ? undefined : (language(one.lang) ?? one.lang);
      return [item(comic, { chapter: called(one), updatedAt: one.at, subtitle: [kind(comic), lang].filter(Boolean).join(" · ") || undefined })];
    }));
    place += AT_ONCE;
    if (place < all.length) next = `${page}:${place}`;
    else if (!showsSeries && g.hasMore) [next, page, place] = [`${page + 1}:0`, page + 1, 0];
    else { next = null; break; }
  }
  if (!items.length && !next && !cursor) return { component: { type: "text", layout: "page", title: "Nothing to Show", text: "This group has nothing here that your settings show.", icon: "book" } };
  return { component: { type: "series", layout: showsSeries ? "grid" : "updates", items }, cursor: next };
}
