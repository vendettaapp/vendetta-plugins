import { type Link, languageCode } from "../../shared/links";
import { unhtml } from "../../shared/text";

export const SPOKEN: Record<string, string> = { Manga: "ja", Manhwa: "ko", Manhua: "zh", Thai: "th", Vietnamese: "vi", Indonesian: "id", French: "fr", Spanish: "es", German: "de", Russian: "ru", OEL: "en" };

const SAID = /\s*\(([A-Z]\w+(?: [A-Z]\w+)?)\)\s*$/;
export const bareName = (name: string) => (languageCode(SAID.exec(name)?.[1]) ? name.replace(SAID, "") : name);
/** Names come without a language. The way they are written says it for some. */
export function languageOf(name: string, own?: string): string | null {
  const said = languageCode(SAID.exec(name)?.[1]);
  if (said) return said;
  if (/\p{Script=Hangul}/u.test(name)) return "ko";
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name)) return "ja";
  if (/\p{Script=Thai}/u.test(name)) return "th";
  // Chinese characters alone can be Japanese too.
  if (/\p{Script=Han}/u.test(name)) return own === "zh" ? "zh" : null;
  return null;
}

const SITES: Record<string, string> = {
  "mangaplus.shueisha.co.jp": "MANGA Plus", "viz.com": "VIZ", "webtoons.com": "WEBTOON", "webtoon.kakao.com": "Kakao Webtoon", "page.kakao.com": "KakaoPage", "comic.naver.com": "Naver Webtoon",
  "series.naver.com": "Naver Series", "shonenjumpplus.com": "Shonen Jump+", "manga.bilibili.com": "Bilibili Comics", "ac.qq.com": "Tencent Comics", "kodansha.us": "Kodansha", "yenpress.com": "Yen Press",
};
function siteName(url: string): string {
  const host = /^https?:\/\/(?:www\.)?([^/:?#]+)/.exec(url)?.[1]?.toLowerCase() ?? url;
  const name = host.replace(/\.(co|com|ne|or)?\.?\w+$/, "").split(".").at(-1)!;
  return SITES[host] ?? name.charAt(0).toUpperCase() + name.slice(1);
}
const LANGUAGE = /\b(?:(S(?:implified|\.)|T(?:raditional|\.)|Brazilian|Latin American) ?)?(English|Japanese|Korean|Chinese|French|German|Spanish|Italian|Portug[ue]+se|Russian|Thai|Vietnamese|Indonesian|Polish|Turkish|Arabic|Malay|Dutch|Hungarian|Czech|Ukrainian|Filipino)\b/i;
function languageIn(text: string): string | undefined {
  const [, which = "", name] = LANGUAGE.exec(text) ?? [];
  if (!name) return undefined;
  if (/chinese/i.test(name)) return /^s/i.test(which) ? "zh-hans" : /^t/i.test(which) ? "zh-hant" : "zh";
  if (/^portug/i.test(name)) return /^b/i.test(which) ? "pt-br" : "pt";
  return languageCode(name[0]!.toUpperCase() + name.slice(1).toLowerCase());
}

/** Where a series is published is written into its description, under headings such as "Official Translations". */
export function readDescription(description: string, own?: string): { text: string; links: Link[] } {
  const links: Link[] = [];
  const kept: string[] = [];
  let heading: { raw: boolean; language?: string } = { raw: false };
  let waiting: string[] = [];
  const keep = (...lines: string[]) => { kept.push(...waiting, ...lines); waiting = []; };
  for (const line of unhtml(description).split("\n")) {
    const bare = line.replace(/[*_]/g, "").trim();
    const found = [...line.matchAll(/\[([^\]]*)\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\)/g)].filter((m) => !/^https?:\/\/(www\.)?mangaupdates\.com/.test(m[2]!));
    if (!found.length) {
      if (!bare) keep(line);
      else if (/:$/.test(bare) && /official|original|\braws?\b|translat|licensed|read/i.test(bare)) {
        keep();
        waiting = [line];
        heading = { raw: /original|\braws?\b/i.test(bare), language: languageIn(bare) };
      } else {
        keep(line);
        heading = { raw: false };
      }
      continue;
    }
    // A sentence that happens to have a link stays.
    const rest = found.reduce((text, m) => text.replace(m[0], " "), line);
    if ((rest.match(/\p{L}{2,}/gu) ?? []).length > 10) {
      keep(line);
      continue;
    }
    waiting = [];
    let here: string | undefined;
    let raw = heading.raw;
    let end = 0;
    for (const m of found) {
      const before = line.slice(end, m.index);
      end = m.index + m[0].length;
      if (/\)/.test(before)) here = undefined;
      if (/original|\braws?\b/i.test(before)) raw = true;
      else if (/translat|licensed/i.test(before)) raw = false;
      here = languageIn(before) ?? here;
      const text = m[1]!.replace(/[*_]/g, "").trim();
      const language = languageIn(text) ?? here ?? heading.language ?? (raw ? own : "en");
      const isPlain = !text.replace(new RegExp(LANGUAGE, "gi"), "").replace(/official|original|raws?|licensed|site|webtoon|translations?|[^\p{L}]/giu, "");
      const group = raw || (language === own && own !== "en") ? "Raws" : language === "en" ? "English" : "Other Languages";
      links.push({ group, name: isPlain ? siteName(m[2]!) : text, url: m[2]!, language });
    }
  }
  keep();
  return { text: kept.join("\n").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim(), links };
}
