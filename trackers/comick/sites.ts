import type * as V from "../../sdk/vendetta";
import { faviconUrl, countryOfLanguage } from "../../shared/links";

/** Site names by domain. */
const SITE_NAMES: Record<string, string> = {
  "webtoons.com": "Webtoon",
  "comic.naver.com": "Naver Webtoon",
  "series.naver.com": "Naver Series",
  "namu.wiki": "namu.wiki",
  "manga.line.me": "LINE Manga",
  "page.kakao.com": "KakaoPage",
  "webtoon.kakao.com": "Kakao Webtoon",
  "kakaowebtoon.com": "Kakao Webtoon",
  "dongmanmanhua.cn": "Dongman Manhua",
  "tapas.io": "Tapas",
  "piccoma.com": "Piccoma",
  "tappytoon.com": "Tappytoon",
  "manga.bilibili.com": "Bilibili Manga",
  "kuaikanmanhua.com": "Kuaikan",
  "yenpress.com": "Yen Press",
  "munpia.com": "Munpia",
  "ac.qq.com": "Tencent Comics",
  "lezhinus.com": "Lezhin",
  "lezhin.com": "Lezhin",
  "lezhin.jp": "Lezhin",
  "lezhinde.com": "Lezhin",
  "lezhinfr.com": "Lezhin",
  "webcomicsapp.com": "WebComics",
  "mangaplus.shueisha.co.jp": "MANGA Plus",
  "webnovel.com": "Webnovel",
  "mangaplaza.com": "MangaPlaza",
  "inkr.com": "INKR",
  "pocket.shonenmagazine.com": "Magazine Pocket",
  "kodansha.us": "Kodansha",
  "kmanga.kodansha.com": "K MANGA",
  "manta.net": "Manta",
  "wikipedia.org": "Wikipedia",
  "coolmic.me": "Coolmic",
  "omoi.com": "Omoi",
  "comic.pixiv.net": "pixiv Comic",
  "shonenjumpplus.com": "Shonen Jump+",
  "mangatoon.mobi": "MangaToon",
  "dashtoon.com": "Dashtoon",
  "ridibooks.com": "RIDI",
  "youtube.com": "YouTube",
  "x.com": "X",
  "reddit.com": "Reddit",
  "fandom.com": "Fandom",
  "viz.com": "VIZ",
  "comikey.com": "Comikey",
  "delitoon.com": "Delitoon",
  "delitoon.de": "Delitoon",
  "toptoon.com": "Toptoon",
  "comico.jp": "comico",
  "cmoa.jp": "Comic Cmoa",
  "novelpia.com": "Novelpia",
  "carlsen.de": "Carlsen",
  "panini.it": "Panini",
  "panini.com.br": "Panini",
  "yes24.com": "YES24",
  "aladin.co.kr": "Aladin",
  "voyce.me": "VoyceMe",
  "mrblue.com": "Mr. Blue",
};
const iconUrl = (file: string) => `https://comick.dev/static/sites-icons/${file}`;

/** The addresses that Comick's ids lead to. Values that already are addresses are used as they are. */
const ID_SITES: [key: string, name: string, icon: string, url: (id: string) => string, group: "Trackers" | "Shops"][] = [
  ["mu", "MangaUpdates", iconUrl("mu.jpg"), (id) => (/^\d+$/.test(id) ? `https://www.mangaupdates.com/series.html?id=${id}` : `https://www.mangaupdates.com/series/${id}`), "Trackers"],
  ["al", "AniList", iconUrl("al.png"), (id) => `https://anilist.co/manga/${id}`, "Trackers"],
  ["mal", "MyAnimeList", iconUrl("mal.png"), (id) => `https://myanimelist.net/manga/${id}`, "Trackers"],
  ["ap", "Anime-Planet", iconUrl("ap.png"), (id) => `https://www.anime-planet.com/manga/${id}`, "Trackers"],
  ["nu", "NovelUpdates", iconUrl("nu.png"), (id) => `https://www.novelupdates.com/series/${id}/`, "Trackers"],
  ["kt", "Kitsu", iconUrl("kt.png"), (id) => `https://kitsu.app/manga/${id}`, "Trackers"],
  ["mb", "MangaBaka", iconUrl("mb.png"), (id) => `https://mangabaka.org/${id}`, "Trackers"],
  ["amz", "Amazon", iconUrl("amz.ico"), (id) => id, "Shops"],
  ["bw", "BookWalker", iconUrl("bw.ico"), (id) => `https://bookwalker.jp/${id}`, "Shops"],
  ["ebj", "eBookJapan", iconUrl("ebj.ico"), (id) => id, "Shops"],
  ["cdj", "CDJapan", iconUrl("cdj.png"), (id) => id, "Shops"],
];

const hostName = (url: string) => /^https?:\/\/(?:www\.)?([^/:?#]+)/.exec(url)?.[1]?.toLowerCase() ?? url;
function siteName(url: string): string {
  // Subdomains use the entry of their domain: "th.kakaowebtoon.com" matches "kakaowebtoon.com".
  for (let name = hostName(url); name.includes("."); name = name.slice(name.indexOf(".") + 1)) if (Object.hasOwn(SITE_NAMES, name)) return SITE_NAMES[name]!;
  return hostName(url);
}

/** The link rows of Comick's series page: reading sites by language, then trackers and other resources. */
export function linkRows(links: any): V.MetadataRow[] {
  const rows = new Map<string, V.Chip[]>(["Raws", "English", "Other Languages", "Trackers", "Shops", "Resources"].map((label) => [label, []]));
  const seen = new Set<string>();
  const addLink = (label: string, entry: any, language?: string) => {
    const url: unknown = typeof entry === "string" ? entry : entry?.url;
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) return;
    const name = siteName(url);
    const lang: string | undefined = (typeof entry === "object" && entry?.lang) || language;
    const country = label === "Trackers" ? undefined : countryOfLanguage(lang);
    // Comick often lists several addresses of a series on the same site.
    const key = `${label} ${name} ${country ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.get(label)!.push({ text: name, image: faviconUrl(url), flag: country, action: { type: "openUrl", url } });
  };
  const addLinks = (label: string, entries: any, language?: string) => {
    for (const t of Array.isArray(entries) ? entries : [entries]) addLink(label, t, language);
  };
  const urls = links.urls ?? {};
  addLinks("Raws", urls.raw ?? links.raw);
  addLinks("English", urls.engtl ?? links.engtl, "en");
  addLinks("Other Languages", urls.othertl ?? links.othertl);
  for (const [key, name, image, address, group] of ID_SITES) {
    const id = links[key];
    const url = typeof id === "string" || typeof id === "number" ? (String(id).startsWith("http") ? String(id) : address(String(id))) : "";
    if (url.startsWith("http")) rows.get(group)!.push({ text: name, image, action: { type: "openUrl", url } });
  }
  const externalLinks = links.resolved_external_links ?? {};
  addLinks("Shops", externalLinks.available_at ?? []);
  addLinks("Resources", externalLinks.resources ?? []);
  addLinks("Resources", urls.wiki ?? links.wiki);
  addLinks("Resources", links.fandom);
  return [...rows].filter(([, chips]) => chips.length).map(([label, chips]) => ({ label, chips }));
}
