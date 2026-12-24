import type * as V from "../sdk/vendetta";

/**
 * For sites in another language than English: every text a plugin writes, first as on the site and then in English.
 * The manifest needs a setting called `language` with the options `site` and `en`.
 */
export const words = <K extends string>(table: Record<K, readonly [site: string, english: string]>) =>
  (ctx: V.Context) => (key: K): string => table[key][isEnglish(ctx) ? 1 : 0];

export const isEnglish = (ctx: V.Context): boolean => ctx.settings.own?.language === "en";
