import type * as V from "../../sdk/vendetta";
import { compact } from "../../shared/numbers";
import { brief, unique } from "../../shared/text";
import { DEMOGRAPHICS, PUBLICATION, STATUSES, TYPES, isMature } from "./api";

export const LANGUAGES: Record<string, string> = { manga: "ja", one_shot: "ja", doujinshi: "ja", manhwa: "ko", manhua: "zh", oel: "en" };

export const title = (m: any): string => m.alternative_titles?.en?.trim() || m.title;
/** Called "ja" for all of them, whatever language it is in. */
export const originalTitle = (m: any): string | undefined => [m.alternative_titles?.ja?.trim(), m.title].find((t) => t && t !== title(m));
export const names = (m: any): string[] => unique<string>([m.alternative_titles?.en, m.title, m.alternative_titles?.ja, ...(m.alternative_titles?.synonyms ?? [])].map((t) => t?.trim()));
export const cover = (m: any): string | undefined => m.main_picture?.large ?? m.main_picture?.medium ?? undefined;
export const year = (date?: string | null): string | undefined => date?.slice(0, 4);
export const score = (m: any): string | undefined => (m.mean ? m.mean.toFixed(2) : undefined);
export const genres = (m: any): string[] => (m.genres ?? []).map((g: any) => g.name);
export const demographics = (m: any): string[] => genres(m).filter((g) => DEMOGRAPHICS.includes(g));
const kind = (m: any) => [TYPES[m.media_type], demographics(m)[0]].filter(Boolean).join(" · ") || undefined;

const COUNTRIES: Record<string, string> = { ja: "JP", ko: "KR", zh: "CN" };
/** What the app chooses the language of titles by. */
export const named = (m: any) => ({
  country: COUNTRIES[LANGUAGES[m.media_type] ?? ""],
  titles: { english: m.alternative_titles?.en?.trim() || undefined, romanized: m.title, original: m.alternative_titles?.ja?.trim() || undefined },
});
export const item = (m: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: String(m.id), title: title(m), originalTitle: originalTitle(m), otherTitles: names(m).filter((n) => n !== title(m)), cover: cover(m), subtitle: kind(m),
  genres: genres(m), kind: TYPES[m.media_type], status: PUBLICATION[m.status], score: score(m), mature: isMature(m), ...named(m), ...extra,
});

export function detailedItem(m: any): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (score(m)) stats.push({ icon: "star", value: score(m)! });
  if (m.num_list_users) stats.push({ icon: "person", value: compact(m.num_list_users) });
  if (m.num_chapters) stats.push({ icon: "book", value: String(m.num_chapters) });
  return item(m, {
    subtitle: [kind(m), year(m.start_date), STATUSES[m.status]].filter(Boolean).join(" · "),
    description: m.synopsis ? brief(m.synopsis) : undefined, stats, tags: genres(m).slice(0, 4),
  });
}
