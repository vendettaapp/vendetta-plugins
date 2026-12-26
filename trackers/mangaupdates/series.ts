import type * as V from "../../sdk/vendetta";
import { openSearchIncluding, openSearch } from "../../shared/filters";
import { formatNumber } from "../../shared/library";
import { linkRows, namesByLanguage } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { sum } from "../../shared/numbers";
import { convertSpoilerQuotes, toPlainText, htmlToMarkdown, unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { OTHER_TYPES, PERIODS, fetchJson, isCategoryAllowed, isMature, isNovel, fetchSeries } from "./api";
import { TYPE_LANGUAGES, withoutLanguage, detectLanguage, readDescription } from "./description";
import { demographicNames, sortedGenreNames, coverUrl, fetchReviews, titleFields, findRank, parsePublication, formatScore, thumbnailUrl, displayTitle } from "./mapping";

export const relatedSeries = (s: any): any[] => (s.related_series ?? []).filter((r: any) => r.related_series_id && !isNovel(r.related_series_name));
export function toSuggestions(s: any): { recommended: any[]; alike: any[] } {
  const shownIds = new Set([s.series_id, ...relatedSeries(s).map((r) => r.related_series_id)]);
  const takeNew = (list?: any[]) =>
    [...(list ?? [])].sort((a, b) => b.weight - a.weight).filter((r) => !isNovel(r.series_name) && !shownIds.has(r.series_id) && shownIds.add(r.series_id));
  return { recommended: takeNew(s.recommendations), alike: takeNew(s.category_recommendations) };
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const manga = await fetchSeries(id, ctx);
  // Mature series aren't rejected, because they can be in the user's library.
  if (OTHER_TYPES.includes(manga.type)) throw new Error("Novels can't be shown");
  const seriesId = String(manga.series_id);
  const originalLanguage = TYPE_LANGUAGES[manga.type];
  const authors: any[] = manga.authors ?? [];
  const [ratings, reviews, authorImages] = await Promise.all([
    withFallback<any>(fetchJson(`/series/${seriesId}/ratingrainbow`, HOUR, ctx), undefined),
    withFallback(fetchReviews(seriesId, ctx), []),
    // Few authors have a picture.
    Promise.all(unique<number>(authors.map((a) => a.author_id)).slice(0, 4).map(async (a) => [
      a, (await withFallback<any>(fetchJson(`/authors/${a}`, 7 * DAY, ctx), undefined))?.image?.url?.original,
    ] as const)).then((all) => new Map(all)),
  ]);

  const title = displayTitle(manga);
  const names: [string | null, string][] = (manga.associated ?? []).map((a: any) => htmlToMarkdown(a.title)).map((n: string): [string | null, string] => [detectLanguage(n, originalLanguage), withoutLanguage(n)]);
  const altTitles = unique(names.map(([, n]) => n)).filter((n) => n.toLowerCase() !== title.toLowerCase());
  const { text, links } = readDescription(manga.description ?? "", originalLanguage);
  const toPeople = (type: string) => authors.filter((a) => a.type === type).map((a): V.Person => ({
    name: htmlToMarkdown(a.name), image: authorImages.get(a.author_id), detail: authors.filter((b) => b.author_id === a.author_id && b.name === a.name).map((b) => b.type).join(" & "),
    action: a.author_id ? { type: "openPage", page: { id: "person", title: htmlToMarkdown(a.name), params: { id: String(a.author_id) } } } : undefined,
  }));
  const publisherChips = (type: string): V.Chip[] =>
    (manga.publishers ?? []).filter((p: any) => p.type === type).map((p: any) => ({
      text: htmlToMarkdown(p.publisher_name), action: p.publisher_id
        ? { type: "openPage", page: { id: "publisher", title: htmlToMarkdown(p.publisher_name), params: { id: String(p.publisher_id) } } }
        : undefined,
    }));
  const scoreCounts: any[] = [...(ratings?.rainbow ?? [])].sort((a, b) => a.rating - b.rating);
  const activityStats = Object.keys(PERIODS).map((p) => [PERIODS[p]![0], findRank(manga, p)] as const).filter(([, at]) => at).map(([label, at]): V.Stat => ({ label, value: `#${at!.rank}`, change: at!.change }));
  const listCounts = manga.rank?.lists ?? {};
  const maxVotes = Math.max(1, ...(manga.categories ?? []).map((c: any) => c.votes));
  const { recommended, alike } = toSuggestions(manga);

  return {
    id: seriesId, title, altTitles, authors: unique<string>(authors.map((a) => htmlToMarkdown(a.name))), cover: coverUrl(manga),
    url: manga.url ?? `https://www.mangaupdates.com/series/${manga.series_id.toString(36).padStart(7, "0")}`,
    otherTitle: names.find(([l]) => l && l === originalLanguage)?.[1] ?? altTitles[0], names: namesByLanguage(names, originalLanguage),
    reading: originalLanguage === "ja" ? "rightToLeft" : originalLanguage === "ko" || originalLanguage === "zh" ? "vertical" : undefined,
    ...titleFields(manga), mature: isMature(manga),

    kind: manga.type ? { text: manga.type, icon: "book" } : undefined, audience: demographicNames(manga).map((d) => ({ text: d })),
    status: parsePublication(manga.status), started: manga.year ? String(manga.year) : undefined, latestChapter: formatNumber(manga.latest_chapter) ?? undefined, licensed: manga.licensed ?? false,
    writers: toPeople("Author"), artists: toPeople("Artist"),

    score: formatScore(manga)
      ? {
        value: formatScore(manga)!, exact: manga.bayesian_rating.toFixed(2), votes: sum(scoreCounts.map((r) => r.count)),
        counts: scoreCounts.map((r) => ({ label: String(r.rating), count: r.count })),
      }
      : undefined,
    lists: ([
      ["reading", "reading"], ["completed", "complete"], ["planned", "wish", "Wish list"], ["dropped", "unfinished"],
      [undefined, "custom", "Custom lists"],
    ] as const)
      .filter(([, key]) => listCounts[key]).map(([status, key, title]) => ({ status, title, count: listCounts[key] })),

    description: text ? convertSpoilerQuotes(text) : undefined,
    genres: sortedGenreNames(manga), genreLinks: sortedGenreNames(manga).map((g) => ({ text: g, action: openSearchIncluding("genres", g) })),
    // Users vote for and against categories.
    tags: (manga.categories ?? []).filter((c: any) => c.votes > 0 && isCategoryAllowed(ctx)(c.category)).sort((a: any, b: any) => b.votes - a.votes)
      .map((c: any): V.Chip => ({
        text: c.category, weight: c.votes > maxVotes * 0.85 ? 3 : c.votes > maxVotes * 0.6 ? 2 : 1, action: openSearchIncluding("tags", c.category),
      })),
    details: [
      { label: "Status", value: (manga.status ?? "").split("\n").map((l: string) => toPlainText(l)).find(Boolean) },
      { label: "Translation", value: manga.completed ? "Complete" : undefined },
      {
        label: "Magazine",
        chips: (manga.publications ?? []).map((p: any) => ({
          text: htmlToMarkdown(p.publication_name), action: openSearch({ magazine: { type: "text", value: p.publication_name } }),
        })),
      },
      { label: "Publishers", chips: publisherChips("Original") },
      { label: "In English by", chips: publisherChips("English") },
    ],
    links: linkRows(links), reviews,

    above: [],
    tabs: [
      { id: "about", parts: ["description", "tags", "scores", "activity", "lists", "authors", "details", "links"] },
      { id: "releases", parts: ["releases"] },
      { id: "similar", parts: ["alike", "recommended", "related"] },
      { id: "reviews", parts: ["reviews"] },
    ],
    parts: {
      tags: { title: "Categories" },
      releases: { load: `releases:${seriesId}` },
      ...(alike.length ? { alike: { title: "Same Categories", load: `alike:${seriesId}` } } : {}),
      ...(recommended.length ? { recommended: { load: `recommended:${seriesId}`, shows: "rail" } } : {}),
      ...(relatedSeries(manga).length ? { related: { load: `related:${seriesId}` } } : {}),
    },
    extras: activityStats.length ? [{ id: "activity", title: "Activity", component: { type: "numbers", items: activityStats } }] : [],
  };
}

/** The cover of the series. MangaUpdates only stores one. */
export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const manga = await fetchSeries(id, ctx);
  return coverUrl(manga) ? [{ image: coverUrl(manga)!, thumbnail: thumbnailUrl(manga) }] : [];
}
