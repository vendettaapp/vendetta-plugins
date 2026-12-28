import type * as V from "../../sdk/vendetta";
import { API, SITE } from "../../shared/comick";
import { openSearchIncluding } from "../../shared/filters";
import { languageName, namesByLanguage } from "../../shared/links";
import { formatCompact, scoreCounts } from "../../shared/numbers";
import { toRelationKind } from "../../shared/relations";
import { HOUR, toIsoTime } from "../../shared/time";
import { DEMOGRAPHICS, TYPE_NAMES, PUBLICATION, isAllowed, fetchComic, isMature, isNameAllowed, genresOfComic } from "./api";
import { groupPage } from "./groups";
import { coverUrl, thumbnailUrl, toSeriesItem, loadGenreNames, titleFields, toReview, displayTitle } from "./mapping";
import { linkRows } from "./sites";

export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  // This endpoint only accepts the slug.
  const { slug } = (await fetchComic(id, ctx)).comic;
  const data = await ctx.http.json(`${API}/comic/${encodeURIComponent(slug)}/covers`, { cacheSeconds: HOUR });
  return (data.md_covers ?? []).filter((c: any) => c.b2key || c.gpurl).map((c: any) => ({
    image: c.b2key ? `https://meo.comick.pictures/${c.b2key}` : c.gpurl,
    thumbnail: c.b2key ? thumbnailUrl(c.b2key) : undefined,
    label: [c.vol && `Volume ${c.vol}`, languageName(c.locale) ?? c.locale].filter(Boolean).join(" · ") || undefined,
  }));
}

function toScores(comic: any): V.Scores | undefined {
  const statistics = comic.statistics?.[0];
  if (!statistics?.distribution || !statistics.score_count) return undefined;
  return {
    main: String(statistics.weighted_score ?? statistics.score),
    average: statistics.score ? String(statistics.score) : undefined,
    counts: scoreCounts((score) => statistics.distribution[score]),
    note: "Comick weights its score for accuracy. Ratings can take up to 24 hours to count.",
  };
}

/** Images that users and publishers uploaded. The endpoint is undocumented, so errors are ignored. */
async function fetchPreviews(id: string, ctx: V.Context): Promise<V.Picture[]> {
  try {
    const data = await ctx.http.json(
      `${API}/v1.0/comic/${encodeURIComponent(id)}/previews`, { query: { includeTitle: true, page: 1, limit: 24 }, cacheSeconds: HOUR },
    );
    return (data.previews ?? []).filter((p: any) => p.b2key && !p.spoiler)
      .map((p: any) => ({ image: thumbnailUrl(p.b2key), full: `https://meo.comick.pictures/${p.b2key}` }));
  } catch {
    return [];
  }
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const [data, previews] = await Promise.all([fetchComic(id, ctx), fetchPreviews(id, ctx)]);
  await loadGenreNames(ctx);
  const comic = data.comic;
  const title: string = data.display_titles?.main ?? displayTitle(comic);
  const url = `${SITE}/comic/${comic.slug}`;
  const canShow = isAllowed(ctx);
  const altTitles: string[] = [...new Set<string>((comic.md_titles ?? []).map((t: any) => t.title))].filter((t) => t !== title);
  const rating = comic.bayesian_rating ?? comic.rating;

  const scores = toScores(comic);
  const toPeople = (list: any[] = []): V.Person[] =>
    list.map((p) => ({ name: p.name, action: { type: "openPage", page: { id: "person", title: p.name, params: { slug: p.slug } } } }));
  const genres: any[] = genresOfComic(comic);
  const genreChips = (group: string): V.Chip[] =>
    genres.filter((g) => g.group?.toLowerCase() === group && isNameAllowed(ctx)(g.name)).map((g) => ({ text: g.name, action: openSearchIncluding("genres", g.slug) }));

  const tags: V.Chip[] = (comic.mu_comic_categories ?? [])
    .filter((t: any) => t.mu_categories && t.score > 0 && isNameAllowed(ctx)(t.mu_categories.title))
    .sort((a: any, b: any) => b.score - a.score)
    .map((t: any) => ({
      text: t.mu_categories.title,
      // The number of users who voted for the tag.
      count: String(t.score),
      action: openSearchIncluding("tags", t.mu_categories.slug),
    }));

  const links = linkRows(comic.links ?? {});

  const related = (comic.relate_from ?? []).filter((r: any) => r.relate_to?.media_type === "manga" && canShow(r.relate_to));
  const recommendations = (comic.recommendations ?? []).filter((r: any) => r.relates && canShow(r.relates));
  const reviews = (comic.reviews ?? []).filter((r: any) => r.content);

  return {
    id: comic.hid, title, altTitles, authors: (data.authors ?? []).map((a: any) => a.name), cover: coverUrl(comic), url,
    otherTitle: data.display_titles?.supporting ?? altTitles[0], names: namesByLanguage(
      (comic.md_titles ?? []).map((t: any) => [t.lang, t.title]), comic.iso639_1,
    ),
    reading: comic.country === "jp" ? "rightToLeft" : ["kr", "cn"].includes(comic.country) ? "vertical" : undefined,
    ...titleFields(comic), mature: isMature(comic), warning: comic.content_rating === "safe" ? undefined : comic.content_rating,

    kind: TYPE_NAMES[comic.country] ? { text: TYPE_NAMES[comic.country]! } : undefined, audience: DEMOGRAPHICS[comic.demographic] ? [{ text: DEMOGRAPHICS[comic.demographic]! }] : [],
    status: PUBLICATION[comic.status], started: comic.year ? String(comic.year) : undefined, ended: comic.to_year ? String(comic.to_year) : undefined,
    latestChapter: comic.last_chapter ? String(comic.last_chapter) : undefined, finalChapter: comic.final_chapter ? String(comic.final_chapter) : undefined, finalVolume: comic.final_volume ? String(comic.final_volume) : undefined,
    writers: toPeople(data.authors), artists: toPeople(data.artists),
    buttons: data.englishLink ? [{ title: "Official", icon: "book", action: { type: "openUrl", url: data.englishLink } }] : [],

    score: rating ? {
      value: Number(rating).toFixed(1), exact: scores?.main, votes: comic.rating_count ?? 0, average: scores?.average, counts: scores?.counts,
      note: scores?.note,
    } : undefined,
    rank: comic.follow_rank || undefined,
    numbers: comic.user_follow_count ? [{ icon: "bookmark", value: formatCompact(comic.user_follow_count), label: "Followers" }] : [],

    description: comic.desc || undefined,
    genres: genres.map((g) => g.name), genreLinks: genreChips("genre"), tags, links, samples: previews,
    details: [
      { label: "Themes", chips: genreChips("theme") },
      { label: "Format", chips: genreChips("format") },
      { label: "Translation", value: comic.translation_completed ? "Completed" : comic.translation_status === "ongoing" ? "Ongoing" : undefined },
      {
        label: "Publishers",
        chips: (comic.publishers ?? []).slice(0, 6).map((p: any): V.Chip => ({
          text: p.title, action: { type: "openPage", page: { id: "publisher", title: p.title, params: { slug: p.slug } } },
        })),
      },
    ],
    chapters: data.langList?.length ? data.langList : undefined,
    related: related.map((r: any) => toSeriesItem(r.relate_to, { subtitle: r.md_relates?.name, relationKind: toRelationKind(r.md_relates?.name) })),
    recommended: recommendations.map((r: any) => toSeriesItem(r.relates, { subtitle: `${formatCompact(r.total)} votes`, votes: r.total })),
    reviews: reviews.map((r: any) => toReview(r)),
  };
}

export async function chapters(id: string, language: string, ctx: V.Context): Promise<V.ChapterUploads> {
  const data = await ctx.http.json(`${API}/v1.0/comic/${encodeURIComponent(id)}/chapters`, {
    // The largest series have a few thousand uploads per language, and one large response is faster than many pages.
    query: { lang: language, limit: 100000, page: 1 },
    cacheSeconds: 60,
  });
  return {
    volumesRestart: Boolean(data.checkVol2Chap1),
    uploads: data.chapters.map((c: any): V.Upload => {
      const groups: any[] = (c.md_chapters_groups ?? []).map((g: any) => g.md_groups).filter(Boolean);
      const names: string[] = groups.length ? groups.map((g) => g.title) : (c.group_name ?? []);
      // Official releases belong to a group called "Official", which has no page.
      const groupLink = (g: any) => (g.slug && !g.official && g.title !== "Official" ? groupPage(g.title, g.slug) : undefined);
      const name = c.chap ? `${c.hid}-chapter-${c.chap}-${c.lang}` : c.hid;
      const url = `${SITE}/comic/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;
      return {
        id: c.hid,
        number: c.chap ?? undefined,
        volume: c.vol ?? undefined,
        title: c.title || undefined,
        groups: groups.length ? groups.map((g) => ({ name: g.title, page: groupLink(g) })) : names,
        official: groups.some((g) => g.official) || names.includes("Official"),
        releasedAt: toIsoTime(c.created_at),
        url,
        stats: c.up_count > 0 ? [{ icon: "thumbsUp", value: formatCompact(c.up_count) }] : [],
      };
    }),
  };
}
