import type * as V from "../sdk/vendetta";

const LANGUAGES: Record<string, [name: string, country: string]> = {
  ar: ["Arabic", "SA"], bg: ["Bulgarian", "BG"], ca: ["Catalan", ""], cs: ["Czech", "CZ"], da: ["Danish", "DK"], de: ["German", "DE"], el: ["Greek", "GR"],
  en: ["English", "GB"], es: ["Spanish", "ES"], "es-la": ["Latin American Spanish", "MX"], "es-419": ["Latin American Spanish", "MX"], fa: ["Persian", "IR"],
  fi: ["Finnish", "FI"], fr: ["French", "FR"], he: ["Hebrew", "IL"], hi: ["Hindi", "IN"], hu: ["Hungarian", "HU"], id: ["Indonesian", "ID"], it: ["Italian", "IT"],
  ja: ["Japanese", "JP"], ko: ["Korean", "KR"], ms: ["Malay", "MY"], nl: ["Dutch", "NL"], no: ["Norwegian", "NO"], pl: ["Polish", "PL"], pt: ["Portuguese", "PT"],
  "pt-br": ["Brazilian Portuguese", "BR"], ro: ["Romanian", "RO"], ru: ["Russian", "RU"], sv: ["Swedish", "SE"], th: ["Thai", "TH"], tl: ["Filipino", "PH"],
  tr: ["Turkish", "TR"], uk: ["Ukrainian", "UA"], vi: ["Vietnamese", "VN"], zh: ["Chinese", "CN"], "zh-hans": ["Simplified Chinese", "CN"],
  "zh-hans-cn": ["Simplified Chinese", "CN"], "zh-hant": ["Traditional Chinese", "TW"], "zh-hk": ["Chinese (Hong Kong)", "HK"], "zh-tw": ["Chinese (Taiwan)", "TW"],
};
/** The English name of a language code, or undefined if the code is unknown. */
export const languageName = (code?: string | null): string | undefined => LANGUAGES[code?.toLowerCase() ?? ""]?.[0];
export const countryOfLanguage = (code?: string | null): string | undefined => LANGUAGES[code?.toLowerCase() ?? ""]?.[1] || undefined;

/** Groups the names of a series by language, with the original language and English first. Codes ending in "-Latn" or "-ro" are romanized. */
export function namesByLanguage(names: [code: string | null | undefined, name: string | null | undefined][], originalLanguage?: string | null): V.ChipGroup[] {
  const groups = new Map<string, Set<string>>();
  const position = (code?: string | null) => (code && code.split("-")[0] === originalLanguage ? 0 : code === "en" ? 1 : code ? 2 : 3);
  for (const [code, name] of [...names].sort((a, b) => position(a[0]) - position(b[0]))) {
    if (!name?.trim()) continue;
    const language = code?.replace(/-(Latn|ro)$/, "");
    const title = !code ? "Other Names" : `${languageName(language) ?? language}${language === code ? "" : " (Romanised)"}`;
    groups.set(title, (groups.get(title) ?? new Set()).add(name.trim()));
  }
  // Some sites list the same name as both original and romanized.
  for (const [title, list] of groups) for (const name of groups.get(`${title} (Romanised)`) ?? []) list.delete(name);
  return [...groups].filter(([, list]) => list.size).map(([title, list]) => ({ title, chips: [...list].map((text) => ({ text })) }));
}

/** Google's copy of a site's icon. Only the domain is sent, because the full address would tell Google what the user reads. */
export const faviconUrl = (url: string): string =>
  `https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=64&url=${/^https?:\/\/[^/?#]+/.exec(url)?.[0]}`;

/** The groups in the order in which they are shown. They are the same for every tracker. */
export type LinkGroup = "Raws" | "English" | "Other Languages" | "Trackers" | "Shops" | "Resources";
export interface Link { group: LinkGroup; name: string; url: string; language?: string | null }

/** Other trackers and the address that an id leads to. */
export const TRACKER_SITES = {
  manga_updates: [
    "MangaUpdates",
    (id) => (/^\d{1,6}$/.test(id) ? `https://www.mangaupdates.com/series.html?id=${id}` : `https://www.mangaupdates.com/series/${id}`),
  ],
  anilist: ["AniList", (id) => `https://anilist.co/manga/${id}`],
  my_anime_list: ["MyAnimeList", (id) => `https://myanimelist.net/manga/${id}`],
  anime_planet: ["Anime-Planet", (id) => `https://www.anime-planet.com/manga/${id}`],
  kitsu: ["Kitsu", (id) => `https://kitsu.app/manga/${id}`],
  anime_news_network: ["Anime News Network", (id) => `https://www.animenewsnetwork.com/encyclopedia/manga.php?id=${id}`],
  shikimori: ["Shikimori", (id) => `https://shikimori.one/mangas/${id}`],
  mangabaka: ["MangaBaka", (id) => `https://mangabaka.org/${id}`],
} satisfies Record<string, [string, (id: string) => string]>;

/** The same links as `linkRows`, for the component that shows them in columns. */
export const linkGroups = (links: Link[]): V.ChipGroup[] => linkRows(links).map((r) => ({ title: r.label, chips: r.chips! }));

/** Groups links into rows with icons. A site appears once per row and language. */
export function linkRows(links: Link[]): V.MetadataRow[] {
  const rows = new Map<LinkGroup, V.Chip[]>((["Raws", "English", "Other Languages", "Trackers", "Shops", "Resources"] as const).map((g) => [g, []]));
  const seen = new Set<string>();
  for (const { group, name, url, language } of links) {
    const country = group === "Trackers" ? undefined : countryOfLanguage(language);
    const key = `${group} ${name} ${country ?? ""}`;
    if (!/^https?:\/\//.test(url) || seen.has(key)) continue;
    seen.add(key);
    rows.get(group)!.push({ text: name, image: faviconUrl(url), flag: country, action: { type: "openUrl", url } });
  }
  return [...rows].filter(([, chips]) => chips.length).map(([label, chips]) => ({ label, chips }));
}

/** The language code for an English language name. */
export const languageCode = (name?: string | null): string | undefined => Object.keys(LANGUAGES).find((code) => LANGUAGES[code]![0] === name);
