import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { chosen, option } from "../../shared/filters";
import { DAY, thisYear } from "../../shared/time";
import { STATUSES, mature, ratings } from "./api";
import { detailedItem, genreList, learnGenres } from "./mapping";

const MATURE_GENRES = ["adult", "erotica", "hentai", "mature", "smut"];

export async function filters(ctx: V.Context): Promise<V.Filter[]> {
  const [genres, tags] = await Promise.all([
    genreList(ctx),
    ctx.http.json<any[]>(`${API}/category/popular`, { cacheSeconds: 7 * DAY }),
  ]);
  const hidden = mature(ctx) ? [] : MATURE_GENRES;
  const groups = ["Genre", "Theme", "Format", "Content"];
  const group = (g: any) => groups.find((name) => name.toLowerCase() === g.group?.toLowerCase());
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
      options: groups.flatMap((name) => genres.filter((g) => group(g) === name && !hidden.includes(g.slug)).map((g) => option(g.slug, g.name, name))),
    },
    { type: "multiSelect", id: "tags", title: "Tags", canExclude: true, options: tags.map((t) => option(t.slug, t.title)) },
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
    { type: "range", id: "year", title: "Year", min: 1950, max: thisYear() + 1 },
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
  if (mature(ctx))
    list.push({
      type: "multiSelect",
      id: "content",
      title: "Content rating",
      options: [option("safe", "Safe"), option("suggestive", "Suggestive"), option("erotica", "Erotica"), option("pornographic", "Pornographic")],
    });
  return list;
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const number = Number(cursor ?? 1);
  const limit = 30;
  const f = chosen(values);
  const sort = f.choice("sort") ?? "user_follow_count";
  const [found] = await Promise.all([
    ctx.http.json<any[]>(`${API}/v1.0/search/`, {
      query: {
        q: text.trim() || undefined,
        page: number,
        limit,
        sort,
        genres: f.include("genres"),
        excludes: mature(ctx) ? f.exclude("genres") : [...(f.exclude("genres") ?? []), ...MATURE_GENRES],
        tags: f.include("tags"),
        "excluded-tags": f.exclude("tags"),
        country: f.include("country"),
        demographic: f.include("demographic"),
        status: f.choice("status"),
        completed: f.on("completed"),
        minimum: f.min("chapters"),
        maximum: f.max("chapters"),
        minimum_rating: f.min("score"),
        from: f.min("year"),
        to: f.max("year"),
        // The site limits "popular" to series added in the last year.
        time: f.choice("time") ?? (sort === "view" ? 365 : undefined),
        content_rating: (mature(ctx) && f.include("content")) || ratings(ctx),
        showall: text.trim() ? true : undefined,
      },
      cacheSeconds: 300,
    }),
    learnGenres(ctx),
  ]);
  const max = f.max("score") ?? 10;
  return {
    items: found.filter((c) => Number(c.bayesian_rating ?? 0) <= max).map((c) => detailedItem(c)),
    cursor: found.length === limit && number < 50 ? String(number + 1) : null,
  };
}
