import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { languageName } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { formatCompact } from "../../shared/numbers";
import { HOUR, toIsoTime } from "../../shared/time";
import { TYPE_NAMES, isAllowed, fetchComicSummary } from "./api";
import { formatChapter, toSeriesItem, typeLabel } from "./mapping";

// The releases of a scanlation group. The endpoint is public but undocumented, and only this page uses it.

/** Consecutive chapters of the same series are one release, because groups often upload many at once. */
export interface Release { slug: string; language: string; releasedAt?: string; volume?: string; numbers: string[] }
interface Group { title: string; chapters: number; followers: number; series: { slug: string; country: string; followers: number }[]; releases: Release[]; hasMore: boolean }

const PAGE_SIZE = 18;

export const groupPage = (title: string, slug: string): V.PageRef => ({ id: "group", title, params: { slug } });

export function mergeChapters(chapters: any[]): Release[] {
  const releases: Release[] = [];
  for (const c of chapters) {
    const previous = releases.at(-1);
    if (!c.md_comics) continue;
    if (previous && c.chap && previous.numbers.length && previous.slug === c.md_comics.slug && previous.language === c.lang) previous.numbers.push(c.chap);
    else releases.push({
      slug: c.md_comics.slug, language: c.lang, releasedAt: toIsoTime(c.created_at), volume: c.vol ?? undefined, numbers: c.chap ? [c.chap] : [],
    });
  }
  return releases;
}
/** Formats chapter numbers as "Ch. 79", "Ch. 78, 79" or "Ch. 1–79". Some labels already are ranges, such as "9 - 11". */
export function formatReleaseChapters({ numbers: chapters, volume }: Release): string | undefined {
  const sorted = [...new Set(chapters)].sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b)).map((n) => n.split(/\s*-\s*/));
  if (!sorted.length) return volume ? `Vol. ${volume}` : undefined;
  return formatChapter(sorted.length < 3 ? sorted.map((n) => n.join("–")).join(", ") : `${sorted[0]![0]}–${sorted.at(-1)!.at(-1)}`);
}

/** Fetches and caches only the fields that are shown. Every response contains all series of the group and is about 1 MB. */
const fetchGroup = (slug: string, page: number, ctx: V.Context): Promise<Group> =>
  ctx.memo(`group:${slug}:${page}`, HOUR / 4, async () => {
    const g = await ctx.http.json(`${API}/group/${encodeURIComponent(slug)}`, { query: { page } });
    return {
      title: g.group.title, chapters: g.group.chapter_count ?? g.total, followers: g.group.follow_count ?? 0,
      series: g.comics.map((c: any) => ({
        slug: c.slug, country: c.country, followers: c.user_follow_count ?? 0,
      })).sort((a: any, b: any) => b.followers - a.followers),
      releases: mergeChapters(g.chapters), hasMore: g.chapters.length > 0 && page * g.limit < g.total,
    };
  });

export const groupSections: V.Section[] = [
  { id: "groupNumbers", placeholder: { type: "numbers", layout: "strip" } },
  {
    id: "groupReleases",
    selectors: [
      { id: "show", options: [{ id: "latest", title: "Latest Chapters" }, { id: "series", title: "All Series" }] },
      {
        id: "origin", style: "menu",
        options: [
          { id: "all", title: "All types" }, { id: "Manga", title: "Manga" }, { id: "Manhwa", title: "Manhwa" }, { id: "Manhua", title: "Manhua" },
          { id: "Others", title: "Others" },
        ],
      },
    ],
    placeholder: "updates",
    endless: true,
  },
];

export async function fetchGroupStats(slug: string, ctx: V.Context): Promise<V.SectionContent> {
  const [group, rating] = await Promise.all([
    fetchGroup(slug, 1, ctx),
    withFallback(ctx.http.json(`${API}/group/${encodeURIComponent(slug)}/rating`, { cacheSeconds: HOUR }), null),
  ]);
  const items: V.Stat[] = [
    { icon: "book", value: formatCompact(group.series.length), label: "Series" },
    { icon: "list", value: formatCompact(group.chapters), label: "Chapters" },
  ];
  if (group.followers) items.push({ icon: "bookmark", value: formatCompact(group.followers), label: "Followers" });
  if (rating?.rating_count) items.push({ icon: "star", value: Number(rating.rating).toFixed(1), label: `${formatCompact(rating.rating_count)} votes` });
  return { component: { type: "numbers", layout: "strip", items } };
}

/** The cursor contains the page on Comick and the offset in that page. */
export async function fetchGroupReleases(slug: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const showsSeries = selected.show === "series";
  const origin = selected.origin && selected.origin !== "all" ? selected.origin : undefined;
  let [page, offset] = (cursor ?? "1:0").split(":").map(Number) as [number, number];
  let items: V.SeriesItem[] = [];
  let next: string | null = null;
  // Filtered releases can leave a page almost empty, so up to four pages are fetched.
  for (let tries = 0; tries < 4 && items.length < 6; tries++) {
    const group = await fetchGroup(slug, page, ctx);
    const origins = new Map(group.series.map((s) => [s.slug, TYPE_NAMES[s.country] ?? "Others"]));
    const hasOrigin = (s: { slug: string }) => !origin || (origins.get(s.slug) ?? "Others") === origin;
    const entries: (Release | { slug: string })[] = (showsSeries ? group.series : group.releases).filter(hasOrigin);
    const shown = entries.slice(offset, offset + PAGE_SIZE);
    // The response has neither the demographic nor the id that other lists use.
    const slugs = [...new Set(shown.map((s) => s.slug))];
    const comicsBySlug = new Map(await Promise.all(slugs.map(async (s) => [s, await fetchComicSummary(s, ctx)] as const)));
    items.push(...shown.flatMap((entry) => {
      const comic = comicsBySlug.get(entry.slug);
      if (!comic || !isAllowed(ctx)(comic)) return [];
      if (!("numbers" in entry)) return [toSeriesItem(comic)];
      const languageLabel = entry.language === "en" ? undefined : (languageName(entry.language) ?? entry.language);
      return [toSeriesItem(
        comic,
        {
          chapter: formatReleaseChapters(entry), updatedAt: entry.releasedAt,
          subtitle: [typeLabel(comic), languageLabel].filter(Boolean).join(" · ") || undefined,
        },
      )];
    }));
    offset += PAGE_SIZE;
    if (offset < entries.length) next = `${page}:${offset}`;
    else if (!showsSeries && group.hasMore) [next, page, offset] = [`${page + 1}:0`, page + 1, 0];
    else { next = null; break; }
  }
  if (!items.length && !next && !cursor) return { component: {
    type: "text", layout: "page", title: "Nothing to Show", text: "Your settings hide everything from this group.", icon: "book",
  } };
  return { component: { type: "series", layout: showsSeries ? "grid" : "updates", items }, cursor: next };
}
