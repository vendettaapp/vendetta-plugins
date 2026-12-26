import type * as V from "../../sdk/vendetta";
import { API, SITE } from "../../shared/comick";
import { include } from "../../shared/filters";
import { language, namesByLanguage } from "../../shared/links";
import { compact, scoreCounts } from "../../shared/numbers";
import { relationKind } from "../../shared/relations";
import { HOUR, isoTime } from "../../shared/time";
import { DEMOGRAPHICS, ORIGINS, PUBLICATION, allowed, comic, isMature, pageGenres } from "./api";
import { groupPage } from "./groups";
import { cover, image, item, learnGenres, named, review, title } from "./mapping";
import { linkRows } from "./sites";

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  // This address only knows series by their slug.
  const { slug } = (await comic(id, ctx)).comic;
  const data = await ctx.http.json(`${API}/comic/${encodeURIComponent(slug)}/covers`, { cacheSeconds: HOUR });
  return (data.md_covers ?? []).filter((c: any) => c.b2key || c.gpurl).map((c: any) => ({
    image: c.b2key ? `https://meo.comick.pictures/${c.b2key}` : c.gpurl,
    thumbnail: c.b2key ? image(c.b2key) : undefined,
    label: [c.vol && `Volume ${c.vol}`, language(c.locale) ?? c.locale].filter(Boolean).join(" · ") || undefined,
  }));
}

/** How often each score was given. */
function scores(c: any): V.Scores | undefined {
  const s = c.statistics?.[0];
  if (!s?.distribution || !s.score_count) return undefined;
  return {
    main: String(s.weighted_score ?? s.score),
    average: s.score ? String(s.score) : undefined,
    counts: scoreCounts((score) => s.distribution[score]),
    note: "Comick weights its score for accuracy. Ratings can take up to 24 hours to count.",
  };
}

/** Pages that readers and publishers put there. Not in Comick's documentation, and nothing depends on them. */
async function samples(id: string, ctx: V.Context): Promise<V.Picture[]> {
  try {
    const data = await ctx.http.json(`${API}/v1.0/comic/${encodeURIComponent(id)}/previews`, { query: { includeTitle: true, page: 1, limit: 24 }, cacheSeconds: HOUR });
    return (data.previews ?? []).filter((p: any) => p.b2key && !p.spoiler)
      .map((p: any) => ({ image: image(p.b2key), full: `https://meo.comick.pictures/${p.b2key}` }));
  } catch {
    return [];
  }
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const [data, pages] = await Promise.all([comic(id, ctx), samples(id, ctx)]);
  await learnGenres(ctx);
  const c = data.comic;
  const name: string = data.display_titles?.main ?? title(c);
  const url = `${SITE}/comic/${c.slug}`;
  const ok = allowed(ctx);
  const alternatives: string[] = [...new Set<string>((c.md_titles ?? []).map((t: any) => t.title))].filter((t) => t !== name);
  const rating = c.bayesian_rating ?? c.rating;

  const how = scores(c);
  const people = (list: any[] = []): V.Person[] =>
    list.map((p) => ({ name: p.name, action: { type: "openPage", page: { id: "person", title: p.name, params: { slug: p.slug } } } }));
  const genres: any[] = pageGenres(c);
  const ofGroup = (group: string): V.Chip[] => genres.filter((g) => g.group?.toLowerCase() === group).map((g) => ({ text: g.name, action: include("genres", g.slug) }));

  const tags: V.Chip[] = (c.mu_comic_categories ?? [])
    .filter((t: any) => t.mu_categories && t.score > 0)
    .sort((a: any, b: any) => b.score - a.score)
    .map((t: any) => ({
      text: t.mu_categories.title,
      // How many readers say so.
      count: String(t.score),
      action: include("tags", t.mu_categories.slug),
    }));

  const links = linkRows(c.links ?? {});

  const related = (c.relate_from ?? []).filter((r: any) => r.relate_to?.media_type === "manga" && ok(r.relate_to));
  const similar = (c.recommendations ?? []).filter((r: any) => r.relates && ok(r.relates));
  const reviews = (c.reviews ?? []).filter((r: any) => r.content);

  return {
    id: c.hid, title: name, altTitles: alternatives, authors: (data.authors ?? []).map((a: any) => a.name), cover: cover(c), url,
    otherTitle: data.display_titles?.supporting ?? alternatives[0], names: namesByLanguage((c.md_titles ?? []).map((t: any) => [t.lang, t.title]), c.iso639_1),
    reading: c.country === "jp" ? "rightToLeft" : ["kr", "cn"].includes(c.country) ? "vertical" : undefined,
    ...named(c), mature: isMature(c), warning: c.content_rating === "safe" ? undefined : c.content_rating,

    kind: ORIGINS[c.country] ? { text: ORIGINS[c.country]! } : undefined, audience: DEMOGRAPHICS[c.demographic] ? [{ text: DEMOGRAPHICS[c.demographic]! }] : [],
    status: PUBLICATION[c.status], started: c.year ? String(c.year) : undefined, ended: c.to_year ? String(c.to_year) : undefined,
    latestChapter: c.last_chapter ? String(c.last_chapter) : undefined, finalChapter: c.final_chapter ? String(c.final_chapter) : undefined, finalVolume: c.final_volume ? String(c.final_volume) : undefined,
    writers: people(data.authors), artists: people(data.artists),
    buttons: data.englishLink ? [{ title: "Official", icon: "book", action: { type: "openUrl", url: data.englishLink } }] : [],

    score: rating ? { value: Number(rating).toFixed(1), exact: how?.main, votes: c.rating_count ?? 0, average: how?.average, counts: how?.counts, note: how?.note } : undefined,
    rank: c.follow_rank || undefined,
    numbers: c.user_follow_count ? [{ icon: "bookmark", value: compact(c.user_follow_count), label: "Followers" }] : [],

    description: c.desc || undefined,
    genres: genres.map((g) => g.name), genreLinks: ofGroup("genre"), tags, links, samples: pages,
    details: [
      { label: "Themes", chips: ofGroup("theme") },
      { label: "Format", chips: ofGroup("format") },
      { label: "Translation", value: c.translation_completed ? "Completed" : c.translation_status === "ongoing" ? "Ongoing" : undefined },
      { label: "Publishers", chips: (c.publishers ?? []).slice(0, 6).map((p: any): V.Chip => ({ text: p.title, action: { type: "openPage", page: { id: "publisher", title: p.title, params: { slug: p.slug } } } })) },
    ],
    chapters: data.langList?.length ? data.langList : undefined,
    related: related.map((r: any) => item(r.relate_to, { subtitle: r.md_relates?.name, relationKind: relationKind(r.md_relates?.name) })),
    recommended: similar.map((r: any) => item(r.relates, { subtitle: `${compact(r.total)} votes`, votes: r.total })),
    reviews: reviews.map((r: any) => review(r)),
  };
}

export async function chapters(id: string, language: string, ctx: V.Context): Promise<V.ChapterUploads> {
  const data = await ctx.http.json(`${API}/v1.0/comic/${encodeURIComponent(id)}/chapters`, {
    // The biggest series have a few thousand uploads per language, and one answer is quicker than many pages.
    query: { lang: language, limit: 100000, page: 1 },
    cacheSeconds: 60,
  });
  return {
    volumesRestart: Boolean(data.checkVol2Chap1),
    uploads: data.chapters.map((c: any): V.Upload => {
      const groups: any[] = (c.md_chapters_groups ?? []).map((g: any) => g.md_groups).filter(Boolean);
      const names: string[] = groups.length ? groups.map((g) => g.title) : (c.group_name ?? []);
      // The one that Comick puts official releases under isn't a group.
      const page = (g: any) => (g.slug && !g.official && g.title !== "Official" ? groupPage(g.title, g.slug) : undefined);
      const name = c.chap ? `${c.hid}-chapter-${c.chap}-${c.lang}` : c.hid;
      const url = `${SITE}/comic/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;
      return {
        id: c.hid,
        number: c.chap ?? undefined,
        volume: c.vol ?? undefined,
        title: c.title || undefined,
        groups: groups.length ? groups.map((g) => ({ name: g.title, page: page(g) })) : names,
        official: groups.some((g) => g.official) || names.includes("Official"),
        releasedAt: isoTime(c.created_at),
        url,
        stats: c.up_count > 0 ? [{ icon: "thumbsUp", value: compact(c.up_count) }] : [],
      };
    }),
  };
}
