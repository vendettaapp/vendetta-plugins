import type * as V from "../../sdk/vendetta";

export const DEMOGRAPHICS = ["", "Shounen", "Shoujo", "Seinen", "Josei"];
export const STATUSES = ["", "Ongoing", "Completed", "Cancelled", "Hiatus"];
export const PUBLICATION: (V.Publication | undefined)[] = [undefined, "releasing", "completed", "cancelled", "hiatus"];
export const TRANSLATIONS: Record<string, string> = { ongoing: "Ongoing", completed: "Completed", dropped: "Dropped", inactive: "Inactive" };
export const ORIGINS: Record<string, string> = { jp: "Manga", kr: "Manhwa", cn: "Manhua", hk: "Manhua", tw: "Manhua" };

export const mature = (ctx: V.Context) => ctx.settings.matureContent;
export const ratings = (ctx: V.Context) => (mature(ctx) ? undefined : ["safe", "suggestive"]);

/** What is ticked under Preferences on the site, as its own requests have it. Comick can't tell an app what someone chose there. */
const TYPES = ["manga", "manhwa", "manhua", "others"];
export const types = (ctx: V.Context): string[] | undefined => {
  const wanted = TYPES.filter((t) => ctx.settings.own[t] !== false);
  // All of them and none of them both mean that it doesn't matter.
  return wanted.length === TYPES.length || !wanted.length ? undefined : wanted;
};
/** The numbers in `DEMOGRAPHICS`. Series that don't say it have 0 or nothing. */
export const audiences = (ctx: V.Context): number[] | undefined => {
  const wanted = ["unstated", "shounen", "shoujo", "seinen", "josei"].flatMap((id, number) => (ctx.settings.own[id] !== false ? [number] : []));
  return wanted.length === 5 || !wanted.length ? undefined : wanted;
};
/** Comick itself only knows two halves, each with the series that don't say it. Asking for one brings more of what fits. */
export const gender = (wanted?: number[]) => {
  if (!wanted?.some((n) => n)) return undefined;
  return wanted.every((n) => !n || n % 2) ? 1 : wanted.every((n) => n % 2 === 0) ? 2 : undefined;
};
export const preferences = (ctx: V.Context) => ({ gender: gender(audiences(ctx)), comic_types: types(ctx), accept_mature_content: mature(ctx) || undefined });

/** Adult, Mature, Hentai, Erotica and Smut. Comick rates many series "suggestive" or even "safe" that have one of these. */
const MATURE_GENRES = [2, 3, 36, 46, 270];
export const isMature = (comic: any): boolean =>
  ["erotica", "pornographic"].includes(comic.content_rating) ||
  (comic.genres ?? comic.md_comic_md_genres?.map((g: any) => g.md_genres?.id) ?? []).some((id: number) => MATURE_GENRES.includes(id));
export const allowed = (ctx: V.Context) => (record: any) => mature(ctx) || !isMature(record.md_comics ?? record);
/** For the lists on Home and Updates, which follow the settings. */
export const suits = (ctx: V.Context, wanted = audiences(ctx)) => (record: any) =>
  allowed(ctx)(record) && (!wanted || wanted.includes((record.md_comics ?? record).demographic ?? 0));
