import type * as V from "../../sdk/vendetta";
import { flag } from "../../shared/links";
import { plain, unique } from "../../shared/text";
import { DEMOGRAPHICS, STATUSES, TYPES, isMature } from "./api";

/** The site offers 120, 180, 240, 280, 360, 480, 560, 720 and 960. */
export const image = (cover: any, width = 360): string | undefined => cover?.url_template?.replace("{width}", String(width)).replace("{format}", "jpg");

/** The main title in the reader's language, else in English, else as it is read out where it comes from. */
export function title(s: any, ctx: V.Context): string {
  if (s.title) return s.title;
  const primary = (test: (language: string) => boolean) => s.titles?.find((t: any) => t.is_primary && test(t.language))?.title;
  const own = ctx.locale.slice(0, 2).toLowerCase();
  return primary((l) => l === own) ?? primary((l) => l === "en") ?? primary((l) => l.endsWith("-Latn")) ?? s.titles?.[0]?.title ?? "Untitled";
}

export const isDemographic = (t: any) => DEMOGRAPHICS.includes(t.name);
export const isGenre = (t: any) => t.is_genre || isDemographic(t);
/** The top of the tree it is in. */
export const categoryOf = (t: any): string => t.name_path?.split(" > ")[0] || "Other";
export const genres = (s: any): string[] => (s.tags ?? []).filter(isGenre).map((t: any) => t.name);
const kind = (s: any): string | undefined =>
  [TYPES[s.type], (s.tags ?? []).find(isDemographic)?.name].filter(Boolean).join(" · ") || undefined;
export const year = (day?: string | null) => day?.slice(0, 4);

/** What the app chooses the language of titles by. */
export const named = (s: any) => {
  const of = (language: string): string | undefined => {
    const all = (s.titles ?? []).filter((t: any) => t.language === language);
    return (all.find((t: any) => t.is_primary) ?? all[0])?.title;
  };
  // Entries of a library come without it.
  const own: string | undefined = s.original_language ?? s.titles?.find((t: any) => t.traits?.includes("native"))?.language;
  return { country: flag(own), titles: { english: of("en"), romanized: own && of(`${own}-Latn`), original: own && of(own) } };
};
export const item = (s: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: String(s.id), title: title(s, ctx), cover: image(s.cover), subtitle: kind(s), genres: genres(s), kind: TYPES[s.type],
  status: s.status in STATUSES ? s.status : undefined, score: s.rating ? String(Math.round(s.rating)) : undefined, mature: isMature(s), ...named(s), ...extra,
});
/** How many places it went up in a week. */
export function climbed(s: any, within: "global" | "type"): number | undefined {
  const { current, history } = s.popularity?.[within] ?? {};
  return current && history?.["1w"] ? history["1w"] - current : undefined;
}
export const stackItem = (s: any): V.Collection => ({
  title: s.title,
  subtitle: s.owner?.name ? `by ${s.owner.name}` : undefined,
  note: `${s.entry_count} series`,
  covers: unique<string>((s.covers ?? []).slice(0, 3).map((c: any) => image(c.cover, 240))),
  action: { type: "openPage", page: { id: "stack", title: s.title, params: { id: String(s.id) } } },
});

export function detailedItem(s: any, ctx: V.Context): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (s.rating) stats.push({ icon: "star", value: String(Math.round(s.rating)) });
  if (s.popularity?.global?.current) stats.push({ icon: "trophy", value: `#${s.popularity.global.current}` });
  if (s.total_chapters) stats.push({ icon: "book", value: String(s.total_chapters) });
  return item(s, ctx, {
    subtitle: [kind(s), year(s.published?.start_date), STATUSES[s.status]].filter(Boolean).join(" · "),
    description: s.description ? plain(s.description).slice(0, 240) : undefined,
    stats,
    tags: genres(s).slice(0, 4),
  });
}
export const typePage = (type: string): V.Action => ({ type: "openPage", page: { id: "type", title: TYPES[type], params: { type } } });
