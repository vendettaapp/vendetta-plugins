import type * as V from "../../sdk/vendetta";
import { formatCompact } from "../../shared/numbers";
import { toExcerpt, unique } from "../../shared/text";
import { DEMOGRAPHICS, PUBLICATION, STATUS_NAMES, TYPE_NAMES, isMature } from "./api";

export const LANGUAGES: Record<string, string> = { manga: "ja", one_shot: "ja", doujinshi: "ja", manhwa: "ko", manhua: "zh", oel: "en" };

const isSameTitle = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
export const displayTitle = (m: any): string => m.alternative_titles?.en?.trim() || m.title;
/** The original title. The API calls it "ja" even for Korean and Chinese series. */
export const originalTitle = (m: any): string | undefined => [m.alternative_titles?.ja?.trim(), m.title].find((t) => t && !isSameTitle(t, displayTitle(m)));
export const otherTitles = (m: any): string[] =>
  unique<string>([m.title, m.alternative_titles?.ja, ...(m.alternative_titles?.synonyms ?? [])].map((t) => t?.trim())).filter((t) => !isSameTitle(t, displayTitle(m)));
export const coverUrl = (m: any): string | undefined => m.main_picture?.large ?? m.main_picture?.medium ?? undefined;
export const yearOf = (date?: string | null): string | undefined => date?.slice(0, 4);
export const formatScore = (m: any): string | undefined => (m.mean ? m.mean.toFixed(2) : undefined);
/** One "genre" is only a mark for a contest of the site. */
export const genreNames = (m: any): string[] => (m.genres ?? []).map((g: any) => g.name).filter((g: string) => !g.startsWith("Eligible Titles"));
/** The description without the names of its writers. More text can follow them, such as a list of the one-shots in the volumes. */
export const descriptionOf = (m: any): string | undefined =>
  (m.synopsis ?? "").replace(/\s*(?:\[Written by [^\]]*\]|[[(]Source:[^\])]*[\])])\s*/gi, "\n\n").trim() || undefined;
export const demographicNames = (m: any): string[] => genreNames(m).filter((g) => DEMOGRAPHICS.includes(g));
const typeLabel = (m: any) => [TYPE_NAMES[m.media_type], demographicNames(m)[0]].filter(Boolean).join(" · ") || undefined;

export const personName = (person: any): string => [person.first_name, person.last_name].filter(Boolean).join(" ");

const COUNTRIES: Record<string, string> = { ja: "JP", ko: "KR", zh: "CN" };
/** The titles by language and the country, from which the app picks the title to show. */
export const titleFields = (m: any) => ({
  country: COUNTRIES[LANGUAGES[m.media_type] ?? ""],
  titles: { english: m.alternative_titles?.en?.trim() || undefined, romanized: m.title, original: m.alternative_titles?.ja?.trim() || undefined },
});
export const toSeriesItem = (m: any, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: String(m.id), title: displayTitle(m), originalTitle: originalTitle(m), otherTitles: otherTitles(m), cover: coverUrl(m), subtitle: typeLabel(m),
  genres: genreNames(m), kind: TYPE_NAMES[m.media_type], status: PUBLICATION[m.status], score: formatScore(m), mature: isMature(m),
  authors: unique<string>((m.authors ?? []).filter((a: any) => a.node).map((a: any) => personName(a.node))), ...titleFields(m), ...extra,
});

export function toDetailedItem(m: any): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (formatScore(m)) stats.push({ icon: "star", value: formatScore(m)! });
  if (m.num_list_users) stats.push({ icon: "person", value: formatCompact(m.num_list_users) });
  if (m.num_chapters) stats.push({ icon: "book", value: String(m.num_chapters) });
  return toSeriesItem(m, {
    subtitle: [typeLabel(m), yearOf(m.start_date), STATUS_NAMES[m.status]].filter(Boolean).join(" · "),
    description: descriptionOf(m) && toExcerpt(descriptionOf(m)!), stats, tags: genreNames(m).slice(0, 4),
  });
}
