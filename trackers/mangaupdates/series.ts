import type * as V from "../../sdk/vendetta";
import { include, search } from "../../shared/filters";
import { label } from "../../shared/library";
import { linkRows, namesByLanguage } from "../../shared/links";
import { optional } from "../../shared/missing";
import { sum } from "../../shared/numbers";
import { hideSpoilers, plain, unhtml, unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { MATURE_GENRES, OTHER_TYPES, PERIODS, genreNames, get, isFine, isNovel, record } from "./api";
import { SPOKEN, bareName, languageOf, readDescription } from "./description";
import { demographics, genres, image, longReviews, place, publication, score, thumbnail, title } from "./mapping";

export const related = (s: any): any[] => (s.related_series ?? []).filter((r: any) => r.related_series_id && !isNovel(r.related_series_name));
export function suggestions(s: any): { recommended: any[]; alike: any[] } {
  const known = new Set([s.series_id, ...related(s).map((r) => r.related_series_id)]);
  const fresh = (list?: any[]) => [...(list ?? [])].sort((a, b) => b.weight - a.weight).filter((r) => !isNovel(r.series_name) && !known.has(r.series_id) && known.add(r.series_id));
  return { recommended: fresh(s.recommendations), alike: fresh(s.category_recommendations) };
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const s = await record(id, ctx);
  // Mature ones can be in someone's library, whatever the lists leave out.
  if (OTHER_TYPES.includes(s.type)) throw new Error("Novels can't be shown");
  const key = String(s.series_id);
  const own = SPOKEN[s.type];
  const jobs: any[] = s.authors ?? [];
  const [rated, reviews, pictures] = await Promise.all([
    optional<any>(get(`/series/${key}/ratingrainbow`, HOUR, ctx), undefined),
    optional(longReviews(key, ctx), []),
    // Hardly any author has one.
    Promise.all(unique<number>(jobs.map((a) => a.author_id)).slice(0, 4).map(async (a) => [a, (await optional<any>(get(`/authors/${a}`, 7 * DAY, ctx), undefined))?.image?.url?.original] as const)).then((all) => new Map(all)),
  ]);

  const name = title(s);
  const names: [string | null, string][] = (s.associated ?? []).map((a: any) => unhtml(a.title)).map((n: string): [string | null, string] => [languageOf(n, own), bareName(n)]);
  const alternatives = unique(names.map(([, n]) => n)).filter((n) => n.toLowerCase() !== name.toLowerCase());
  const { text, links } = readDescription(s.description ?? "", own);
  const people = (type: string) => jobs.filter((a) => a.type === type).map((a): V.Person => ({
    name: unhtml(a.name), image: pictures.get(a.author_id), detail: jobs.filter((b) => b.author_id === a.author_id && b.name === a.name).map((b) => b.type).join(" & "),
    action: a.author_id ? { type: "openPage", page: { id: "person", title: unhtml(a.name), params: { id: String(a.author_id) } } } : undefined,
  }));
  const publishers = (type: string): V.Chip[] =>
    (s.publishers ?? []).filter((p: any) => p.type === type).map((p: any) => ({
      text: unhtml(p.publisher_name), action: p.publisher_id ? { type: "openPage", page: { id: "publisher", title: unhtml(p.publisher_name), params: { id: String(p.publisher_id) } } } : undefined,
    }));
  const rainbow: any[] = [...(rated?.rainbow ?? [])].sort((a, b) => a.rating - b.rating);
  const activity = Object.keys(PERIODS).map((p) => [PERIODS[p]![0], place(s, p)] as const).filter(([, at]) => at).map(([label, at]): V.Stat => ({ label, value: `#${at!.rank}`, change: at!.change }));
  const on = s.rank?.lists ?? {};
  const highest = Math.max(1, ...(s.categories ?? []).map((c: any) => c.votes));
  const { recommended, alike } = suggestions(s);

  return {
    id: key, title: name, altTitles: alternatives, authors: unique<string>(jobs.map((a) => unhtml(a.name))), cover: image(s),
    url: s.url ?? `https://www.mangaupdates.com/series/${s.series_id.toString(36).padStart(7, "0")}`,
    otherTitle: names.find(([l]) => l && l === own)?.[1] ?? alternatives[0], names: namesByLanguage(names, own),
    reading: own === "ja" ? "rightToLeft" : own === "ko" || own === "zh" ? "vertical" : undefined,
    mature: genreNames(s).some((g) => MATURE_GENRES.includes(g)),

    kind: s.type ? { text: s.type, icon: "book" } : undefined, audience: demographics(s).map((d) => ({ text: d })),
    status: publication(s.status), started: s.year ? String(s.year) : undefined, latestChapter: label(s.latest_chapter) ?? undefined, licensed: s.licensed ?? false,
    writers: people("Author"), artists: people("Artist"),

    score: score(s) ? { value: score(s)!, exact: s.bayesian_rating.toFixed(2), votes: sum(rainbow.map((r) => r.count)), counts: rainbow.map((r) => ({ label: String(r.rating), count: r.count })) } : undefined,
    lists: ([["reading", "reading"], ["completed", "complete"], ["planned", "wish", "Wish list"], ["dropped", "unfinished"], [undefined, "custom", "Lists of their own"]] as const)
      .filter(([, key]) => on[key]).map(([status, key, title]) => ({ status, title, count: on[key] })),

    description: text ? hideSpoilers(text) : undefined,
    genres: genres(s), genreLinks: genres(s).map((g) => ({ text: g, action: include("genres", g) })),
    // Readers vote for categories, and against those that don't fit.
    tags: (s.categories ?? []).filter((c: any) => c.votes > 0 && isFine(ctx)(c.category)).sort((a: any, b: any) => b.votes - a.votes)
      .map((c: any): V.Chip => ({ text: c.category, weight: c.votes > highest * 0.85 ? 3 : c.votes > highest * 0.6 ? 2 : 1, action: include("tags", c.category) })),
    details: [
      { label: "Status", value: (s.status ?? "").split("\n").map((l: string) => plain(l)).find(Boolean) },
      { label: "Translation", value: s.completed ? "Complete" : undefined },
      { label: "Magazine", chips: (s.publications ?? []).map((p: any) => ({ text: unhtml(p.publication_name), action: search({ magazine: { type: "text", value: p.publication_name } }) })) },
      { label: "Publishers", chips: publishers("Original") },
      { label: "In English by", chips: publishers("English") },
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
      releases: { load: `releases:${key}` },
      ...(alike.length ? { alike: { title: "Same Categories", load: `alike:${key}` } } : {}),
      ...(recommended.length ? { recommended: { load: `recommended:${key}`, shows: "rail" } } : {}),
      ...(related(s).length ? { related: { load: `related:${key}` } } : {}),
    },
    extras: activity.length ? [{ id: "activity", title: "Activity", component: { type: "numbers", items: activity } }] : [],
  };
}

/** MangaUpdates keeps one cover for each series. */
export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const s = await record(id, ctx);
  return image(s) ? [{ image: image(s)!, thumbnail: thumbnail(s) }] : [];
}
