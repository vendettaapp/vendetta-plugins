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
/** The English name of a language code, or nothing for unknown ones. */
export const language = (code?: string | null): string | undefined => LANGUAGES[code?.toLowerCase() ?? ""]?.[0];
export const flag = (code?: string | null): string | undefined => LANGUAGES[code?.toLowerCase() ?? ""]?.[1] || undefined;

/** All names of a series by language, those of its own and in English first. Codes ending in "-Latn" or "-ro" are in Latin letters. */
export function namesByLanguage(names: [code: string | null | undefined, name: string | null | undefined][], own?: string | null): V.ChipGroup[] {
  const groups = new Map<string, Set<string>>();
  const place = (code?: string | null) => (code && code.split("-")[0] === own ? 0 : code === "en" ? 1 : code ? 2 : 3);
  for (const [code, name] of [...names].sort((a, b) => place(a[0]) - place(b[0]))) {
    if (!name?.trim()) continue;
    const spoken = code?.replace(/-(Latn|ro)$/, "");
    const title = !code ? "Other Names" : `${language(spoken) ?? spoken}${spoken === code ? "" : ", read out"}`;
    groups.set(title, (groups.get(title) ?? new Set()).add(name.trim()));
  }
  // Some sites have the same one in both ways of writing.
  for (const [title, list] of groups) for (const name of groups.get(`${title}, read out`) ?? []) list.delete(name);
  return [...groups].filter(([, list]) => list.size).map(([title, list]) => ({ title, chips: [...list].map((text) => ({ text })) }));
}

/** Google's copy of a site's icon. Only gets the domain, because the rest can say what someone reads. */
export const favicon = (url: string): string =>
  `https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=64&url=${/^https?:\/\/[^/?#]+/.exec(url)?.[0]}`;

/** In the order in which they are shown, and called as on every tracker's page. */
export type LinkGroup = "Raws" | "English" | "Other Languages" | "Trackers" | "Shops" | "Resources";
export interface Link { group: LinkGroup; name: string; url: string; language?: string | null }

/** Other sites that keep lists, by where an id leads. */
export const TRACKERS = {
  manga_updates: ["MangaUpdates", (id) => (/^\d{1,6}$/.test(id) ? `https://www.mangaupdates.com/series.html?id=${id}` : `https://www.mangaupdates.com/series/${id}`)],
  anilist: ["AniList", (id) => `https://anilist.co/manga/${id}`],
  my_anime_list: ["MyAnimeList", (id) => `https://myanimelist.net/manga/${id}`],
  anime_planet: ["Anime-Planet", (id) => `https://www.anime-planet.com/manga/${id}`],
  kitsu: ["Kitsu", (id) => `https://kitsu.app/manga/${id}`],
  anime_news_network: ["Anime News Network", (id) => `https://www.animenewsnetwork.com/encyclopedia/manga.php?id=${id}`],
  shikimori: ["Shikimori", (id) => `https://shikimori.one/mangas/${id}`],
  mangabaka: ["MangaBaka", (id) => `https://mangabaka.org/${id}`],
} satisfies Record<string, [string, (id: string) => string]>;

/** The same as `linkRows`, for the component that has them in columns. */
export const linkGroups = (links: Link[]): V.ChipGroup[] => linkRows(links).map((r) => ({ title: r.label, chips: r.chips! }));

/** The same site once per row and language, with its icon. */
export function linkRows(links: Link[]): V.MetadataRow[] {
  const rows = new Map<LinkGroup, V.Chip[]>((["Raws", "English", "Other Languages", "Trackers", "Shops", "Resources"] as const).map((g) => [g, []]));
  const seen = new Set<string>();
  for (const { group, name, url, language } of links) {
    const country = group === "Trackers" ? undefined : flag(language);
    const key = `${group} ${name} ${country ?? ""}`;
    if (!/^https?:\/\//.test(url) || seen.has(key)) continue;
    seen.add(key);
    rows.get(group)!.push({ text: name, image: favicon(url), flag: country, action: { type: "openUrl", url } });
  }
  return [...rows].filter(([, chips]) => chips.length).map(([label, chips]) => ({ label, chips }));
}

/** The code for a language's English name. */
export const languageCode = (name?: string | null): string | undefined => Object.keys(LANGUAGES).find((code) => LANGUAGES[code]![0] === name);
