import type * as V from "../sdk/vendetta";

/**
 * Creates the translator of a plugin for a site that isn't in English. Every text is given in the site's language and in English.
 * The manifest needs a setting called `language` with the options `site` and `en`.
 */
export const createTranslator = <K extends string>(texts: Record<K, readonly [site: string, english: string]>) =>
  (ctx: V.Context) => (key: K): string => texts[key][isEnglish(ctx) ? 1 : 0];

export const isEnglish = (ctx: V.Context): boolean => ctx.settings.own?.language === "en";
