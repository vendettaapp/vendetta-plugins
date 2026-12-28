import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { readFilters, option } from "../../shared/filters";
import { DAY, currentYear } from "../../shared/time";
import { MATURE_GENRES, STATUSES, allowsMature, contentRatings, isNameAllowed } from "./api";
import { toDetailedItem, fetchGenres, loadGenreNames } from "./mapping";

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const [genres, tags] = await Promise.all([
    fetchGenres(ctx),
    ctx.http.json<any[]>(`${API}/category/popular`, { cacheSeconds: 7 * DAY }),
  ]);
  const hiddenGenres = allowsMature(ctx) ? [] : MATURE_GENRES;
  const GROUPS = ["Genre", "Theme", "Format", "Content"];
  const groupOf = (g: any) => GROUPS.find((name) => name.toLowerCase() === g.group?.toLowerCase());
  const list: V.Filter[] = [
    {
      type: "select",
      id: "sort",
      title: "Sort by",
      options: [
        option("user_follow_count", "Most followed"),
        option("view", "Popular this year"),
        option("rating", "Bayesian rating"),
        option("average_rating", "Average rating"),
        option("uploaded", "Last updated"),
        option("created_at", "Latest"),
      ],
    },
    {
      type: "multiSelect",
      id: "genres",
      title: "Genres",
      canExclude: true,
      options: GROUPS.flatMap((name) => genres.filter((g) => groupOf(g) === name && !hiddenGenres.includes(g.slug)).map((g) => option(g.slug, g.name, name))),
    },
    { type: "multiSelect", id: "tags", title: "Tags", canExclude: true, options: tags.filter((t) => isNameAllowed(ctx)(t.title)).map((t) => option(t.slug, t.title)) },
    {
      type: "multiSelect",
      id: "country",
      title: "Type",
      options: [option("jp", "Manga"), option("kr", "Manhwa"), option("cn", "Manhua"), option("others", "Others")],
    },
    {
      type: "multiSelect",
      id: "demographic",
      title: "Demographic",
      options: [option("1", "Shounen"), option("2", "Shoujo"), option("3", "Seinen"), option("4", "Josei"), option("5", "None")],
    },
    {
      type: "select",
      id: "status",
      title: "Status",
      options: [option("", "Any"), ...STATUSES.slice(1).map((s, i) => option(String(i + 1), s))],
    },
    { type: "toggle", id: "completed", title: "Fully translated" },
    { type: "range", id: "chapters", title: "Chapters", min: 0, max: 1000 },
    { type: "range", id: "score", title: "Score", min: 0, max: 10, step: 0.5 },
    { type: "range", id: "year", title: "Year", min: 1950, max: currentYear() + 1 },
    {
      type: "select",
      id: "time",
      title: "Added to Comick",
      options: [
        option("", "Any time"), option("3", "3 days"), option("7", "7 days"), option("30", "30 days"),
        option("90", "3 months"), option("180", "6 months"), option("365", "1 year"), option("730", "2 years"),
      ],
    },
  ];
  if (allowsMature(ctx))
    list.push({
      type: "multiSelect",
      id: "content",
      title: "Content rating",
      options: [option("safe", "Safe"), option("suggestive", "Suggestive"), option("erotica", "Erotica"), option("pornographic", "Pornographic")],
    });
  return list;
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const page = Number(cursor ?? 1);
  const limit = 30;
  const chosen = readFilters(values);
  const sort = chosen.select("sort") ?? "user_follow_count";
  const [comics] = await Promise.all([
    ctx.http.json<any[]>(`${API}/v1.0/search/`, {
      query: {
        q: text.trim() || undefined,
        page,
        limit,
        sort,
        genres: chosen.include("genres"),
        excludes: allowsMature(ctx) ? chosen.exclude("genres") : [...(chosen.exclude("genres") ?? []), ...MATURE_GENRES],
        tags: chosen.include("tags"),
        "excluded-tags": chosen.exclude("tags"),
        country: chosen.include("country"),
        demographic: chosen.include("demographic"),
        status: chosen.select("status"),
        completed: chosen.toggle("completed"),
        minimum: chosen.min("chapters"),
        maximum: chosen.max("chapters"),
        minimum_rating: chosen.min("score"),
        from: chosen.min("year"),
        to: chosen.max("year"),
        // The site limits "popular" to series added in the last year.
        time: chosen.select("time") ?? (sort === "view" ? 365 : undefined),
        content_rating: (allowsMature(ctx) && chosen.include("content")) || contentRatings(ctx),
        showall: text.trim() ? true : undefined,
      },
      cacheSeconds: 300,
    }),
    loadGenreNames(ctx),
  ]);
  const maxScore = chosen.max("score") ?? 10;
  return {
    items: comics.filter((c) => Number(c.bayesian_rating ?? 0) <= maxScore).map((c) => toDetailedItem(c, ctx)),
    cursor: comics.length === limit && page < 50 ? String(page + 1) : null,
  };
}
