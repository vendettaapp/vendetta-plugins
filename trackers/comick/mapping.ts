import type * as V from "../../sdk/vendetta";
import { API } from "../../shared/comick";
import { compact } from "../../shared/numbers";
import { DAY } from "../../shared/time";
import { DEMOGRAPHICS, ORIGINS, STATUSES, isMature, pageGenres } from "./api";

/** Comick serves a 500 px wide copy of every cover beside the original. */
export const image = (key: string) => `https://meo.comick.pictures/${key.replace(/\.[^.]+$/, "")}-s.jpg`;

export function cover(comic: any): string | undefined {
  const c = comic.md_covers?.[0];
  return c?.b2key ? image(c.b2key) : (c?.gpurl ?? undefined);
}

/** English titles by id. Some lists come without them, and one series should have one name everywhere. */
const names = new Map<string, string>();

export function title(comic: any): string {
  // As on the site: the one marked for English, or any English one before a romanised name.
  const all: any[] = (comic.md_titles ?? []).filter((t: any) => t.lang === "en");
  const english = all.find((t) => t.is_default) ?? all.find((t) => t.title === comic.title) ?? all[0];
  if (english) names.set(comic.hid, english.title);
  return english?.title ?? names.get(comic.hid) ?? comic.title ?? "Untitled";
}

export const kind = (comic: any): string | undefined =>
  [ORIGINS[comic.country], DEMOGRAPHICS[comic.demographic]].filter(Boolean).join(" · ") || undefined;

export const chapter = (n: unknown) => (n === null || n === undefined || n === "" ? undefined : `Ch. ${n}`);

/** Genre names by Comick's number for them. `learnGenres` fills it before a list is made. */
let genreNames = new Map<number, string>();
const genresOf = (comic: any): string[] =>
  (comic.genres?.map((id: number) => genreNames.get(id)) ?? pageGenres(comic).map((g) => g.name)).filter(Boolean);

const COUNTRIES = ["jp", "kr", "cn", "hk"];
/** What the app chooses the language of titles by. Lists come without most names. */
export function named(comic: any): Pick<V.SeriesItem, "titles" | "country"> {
  const of = (test: (language: string) => boolean): string | undefined => (comic.md_titles ?? []).find((t: any) => t.lang && test(t.lang))?.title;
  const own = ({ jp: "ja", kr: "ko", cn: "zh", hk: "zh" } as Record<string, string>)[comic.country];
  return {
    country: COUNTRIES.includes(comic.country) ? comic.country.toUpperCase() : undefined,
    titles: { english: of((l) => l === "en") && title(comic), romanized: own && of((l) => l.startsWith(own) && /-(ro|latn)$/i.test(l)), original: own && of((l) => l.startsWith(own) && !/-(ro|latn)$/i.test(l)) },
  };
}
export function item(comic: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  return { id: comic.hid ?? comic.slug, title: title(comic), cover: cover(comic), subtitle: kind(comic), genres: genresOf(comic), mature: isMature(comic), ...named(comic), ...extra };
}

export function detailedItem(comic: any): V.SeriesItem {
  const rating = comic.bayesian_rating ?? comic.rating;
  const stats: V.Stat[] = [];
  if (rating) stats.push({ icon: "star", value: Number(rating).toFixed(1) });
  if (comic.user_follow_count) stats.push({ icon: "bookmark", value: compact(comic.user_follow_count) });
  if (comic.last_chapter) stats.push({ icon: "book", value: String(comic.last_chapter) });
  return item(comic, {
    subtitle: [kind(comic), comic.year, STATUSES[comic.status]].filter(Boolean).join(" · "),
    description: comic.desc ? plain(comic.desc).slice(0, 240) : undefined,
    stats,
    tags: genresOf(comic).slice(0, 4),
  });
}

const plain = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_~]{2,}/g, "").replace(/\s+/g, " ").trim();

export function review(r: any, comic?: any): V.Comment {
  const traits = r.identities?.traits;
  return {
    author: traits?.username ?? "Someone",
    avatar: traits?.gravatar ?? undefined,
    title: r.title ?? undefined,
    text: r.content ?? "",
    score: r.rating ? `${Number(r.rating)}/10` : undefined,
    createdAt: r.created_at,
    series: comic && item(comic),
  };
}

export const genreList = (ctx: V.Context) => ctx.http.json<any[]>(`${API}/genre/`, { cacheSeconds: 7 * DAY });
/** Lists are worth showing without genres too. */
export async function learnGenres(ctx: V.Context): Promise<void> {
  if (genreNames.size) return;
  try {
    genreNames = new Map((await genreList(ctx)).map((g) => [g.id as number, g.name as string]));
  } catch {}
}
