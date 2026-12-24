import type * as V from "../../sdk/vendetta";
import { favicon, flag } from "../../shared/links";

/** What sites are called, by domain. */
const SITES: Record<string, string> = {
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
const comick = (file: string) => `https://comick.dev/static/sites-icons/${file}`;

/** Where Comick's ids lead. Values that already are addresses stay as they are. */
const IDS: [key: string, name: string, icon: string, url: (id: string) => string, group: "Trackers" | "Shops"][] = [
  ["mu", "MangaUpdates", comick("mu.jpg"), (id) => (/^\d+$/.test(id) ? `https://www.mangaupdates.com/series.html?id=${id}` : `https://www.mangaupdates.com/series/${id}`), "Trackers"],
  ["al", "AniList", comick("al.png"), (id) => `https://anilist.co/manga/${id}`, "Trackers"],
  ["mal", "MyAnimeList", comick("mal.png"), (id) => `https://myanimelist.net/manga/${id}`, "Trackers"],
  ["ap", "Anime-Planet", comick("ap.png"), (id) => `https://www.anime-planet.com/manga/${id}`, "Trackers"],
  ["nu", "NovelUpdates", comick("nu.png"), (id) => `https://www.novelupdates.com/series/${id}/`, "Trackers"],
  ["kt", "Kitsu", comick("kt.png"), (id) => `https://kitsu.app/manga/${id}`, "Trackers"],
  ["mb", "MangaBaka", comick("mb.png"), (id) => `https://mangabaka.org/${id}`, "Trackers"],
  ["amz", "Amazon", comick("amz.ico"), (id) => id, "Shops"],
  ["bw", "BookWalker", comick("bw.ico"), (id) => `https://bookwalker.jp/${id}`, "Shops"],
  ["ebj", "eBookJapan", comick("ebj.ico"), (id) => id, "Shops"],
  ["cdj", "CDJapan", comick("cdj.png"), (id) => id, "Shops"],
];

const host = (url: string) => /^https?:\/\/(?:www\.)?([^/:?#]+)/.exec(url)?.[1]?.toLowerCase() ?? url;
function site(url: string): string {
  // "th.kakaowebtoon.com" counts as "kakaowebtoon.com".
  for (let name = host(url); name.includes("."); name = name.slice(name.indexOf(".") + 1)) if (Object.hasOwn(SITES, name)) return SITES[name]!;
  return host(url);
}

/** Rows of links as on Comick's own page: where it can be read, by language, then other trackers and more about it. */
export function linkRows(links: any): V.MetadataRow[] {
  const rows = new Map<string, V.Chip[]>(["Raws", "English", "Other Languages", "Trackers", "Shops", "Resources"].map((label) => [label, []]));
  const seen = new Set<string>();
  const add = (label: string, target: any, language?: string) => {
    const url: unknown = typeof target === "string" ? target : target?.url;
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) return;
    const name = site(url);
    const lang: string | undefined = (typeof target === "object" && target?.lang) || language;
    const country = label === "Trackers" ? undefined : flag(lang);
    // Comick often has several addresses of one series on the same site.
    const key = `${label} ${name} ${country ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.get(label)!.push({ text: name, image: favicon(url), flag: country, action: { type: "openUrl", url } });
  };
  const all = (label: string, targets: any, language?: string) => {
    for (const t of Array.isArray(targets) ? targets : [targets]) add(label, t, language);
  };
  const urls = links.urls ?? {};
  all("Raws", urls.raw ?? links.raw);
  all("English", urls.engtl ?? links.engtl, "en");
  all("Other Languages", urls.othertl ?? links.othertl);
  for (const [key, name, image, address, group] of IDS) {
    const id = links[key];
    const url = typeof id === "string" || typeof id === "number" ? (String(id).startsWith("http") ? String(id) : address(String(id))) : "";
    if (url.startsWith("http")) rows.get(group)!.push({ text: name, image, action: { type: "openUrl", url } });
  }
  const external = links.resolved_external_links ?? {};
  all("Shops", external.available_at ?? []);
  all("Resources", external.resources ?? []);
  all("Resources", urls.wiki ?? links.wiki);
  all("Resources", links.fandom);
  return [...rows].filter(([, chips]) => chips.length).map(([label, chips]) => ({ label, chips }));
}
