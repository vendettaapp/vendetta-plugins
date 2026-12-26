import { type Link, languageCode } from "../../shared/links";
import { htmlToMarkdown } from "../../shared/text";

export const TYPE_LANGUAGES: Record<string, string> = {
  Manga: "ja", Manhwa: "ko", Manhua: "zh", Thai: "th", Vietnamese: "vi", Indonesian: "id", French: "fr", Spanish: "es", German: "de", Russian: "ru",
  OEL: "en",
};

const LANGUAGE_SUFFIX = /\s*\(([A-Z]\w+(?: [A-Z]\w+)?)\)\s*$/;
export const withoutLanguage = (name: string) => (languageCode(LANGUAGE_SUFFIX.exec(name)?.[1]) ? name.replace(LANGUAGE_SUFFIX, "") : name);
/** Guesses the language of a title from its script, because the API doesn't return it. */
export function detectLanguage(name: string, originalLanguage?: string): string | null {
  const statedLanguage = languageCode(LANGUAGE_SUFFIX.exec(name)?.[1]);
  if (statedLanguage) return statedLanguage;
  if (/\p{Script=Hangul}/u.test(name)) return "ko";
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name)) return "ja";
  if (/\p{Script=Thai}/u.test(name)) return "th";
  // Titles in Chinese characters can also be Japanese.
  if (/\p{Script=Han}/u.test(name)) return originalLanguage === "zh" ? "zh" : null;
  return null;
}

const SITE_NAMES: Record<string, string> = {
  "mangaplus.shueisha.co.jp": "MANGA Plus", "viz.com": "VIZ", "webtoons.com": "WEBTOON", "webtoon.kakao.com": "Kakao Webtoon", "page.kakao.com": "KakaoPage", "comic.naver.com": "Naver Webtoon",
  "series.naver.com": "Naver Series", "shonenjumpplus.com": "Shonen Jump+", "manga.bilibili.com": "Bilibili Comics", "ac.qq.com": "Tencent Comics", "kodansha.us": "Kodansha", "yenpress.com": "Yen Press",
};
function siteName(url: string): string {
  const host = /^https?:\/\/(?:www\.)?([^/:?#]+)/.exec(url)?.[1]?.toLowerCase() ?? url;
  const name = host.replace(/\.(co|com|ne|or)?\.?\w+$/, "").split(".").at(-1)!;
  return SITE_NAMES[host] ?? name.charAt(0).toUpperCase() + name.slice(1);
}
const LANGUAGE = /\b(?:(S(?:implified|\.)|T(?:raditional|\.)|Brazilian|Latin American) ?)?(English|Japanese|Korean|Chinese|French|German|Spanish|Italian|Portug[ue]+se|Russian|Thai|Vietnamese|Indonesian|Polish|Turkish|Arabic|Malay|Dutch|Hungarian|Czech|Ukrainian|Filipino)\b/i;
function findLanguage(text: string): string | undefined {
  const [, variant = "", name] = LANGUAGE.exec(text) ?? [];
  if (!name) return undefined;
  if (/chinese/i.test(name)) return /^s/i.test(variant) ? "zh-hans" : /^t/i.test(variant) ? "zh-hant" : "zh";
  if (/^portug/i.test(name)) return /^b/i.test(variant) ? "pt-br" : "pt";
  return languageCode(name[0]!.toUpperCase() + name.slice(1).toLowerCase());
}

/** Separates the links from a description. Publishers are listed there under headings such as "Official Translations". */
export function readDescription(description: string, originalLanguage?: string): { text: string; links: Link[] } {
  const links: Link[] = [];
  const textLines: string[] = [];
  let heading: { isRaw: boolean; language?: string } = { isRaw: false };
  let pendingLines: string[] = [];
  const addLines = (...lines: string[]) => { textLines.push(...pendingLines, ...lines); pendingLines = []; };
  for (const line of htmlToMarkdown(description).split("\n")) {
    const plainLine = line.replace(/[*_]/g, "").trim();
    const matches = [...line.matchAll(/\[([^\]]*)\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\)/g)].filter((m) => !/^https?:\/\/(www\.)?mangaupdates\.com/.test(m[2]!));
    if (!matches.length) {
      if (!plainLine) addLines(line);
      else if (/:$/.test(plainLine) && /official|original|\braws?\b|translat|licensed|read/i.test(plainLine)) {
        addLines();
        pendingLines = [line];
        heading = { isRaw: /original|\braws?\b/i.test(plainLine), language: findLanguage(plainLine) };
      } else {
        addLines(line);
        heading = { isRaw: false };
      }
      continue;
    }
    // A long sentence that contains a link is part of the description.
    const otherText = matches.reduce((text, m) => text.replace(m[0], " "), line);
    if ((otherText.match(/\p{L}{2,}/gu) ?? []).length > 10) {
      addLines(line);
      continue;
    }
    pendingLines = [];
    let currentLanguage: string | undefined;
    let isRaw = heading.isRaw;
    let end = 0;
    for (const m of matches) {
      const textBefore = line.slice(end, m.index);
      end = m.index + m[0].length;
      if (/\)/.test(textBefore)) currentLanguage = undefined;
      if (/original|\braws?\b/i.test(textBefore)) isRaw = true;
      else if (/translat|licensed/i.test(textBefore)) isRaw = false;
      currentLanguage = findLanguage(textBefore) ?? currentLanguage;
      const text = m[1]!.replace(/[*_]/g, "").trim();
      const language = findLanguage(text) ?? currentLanguage ?? heading.language ?? (isRaw ? originalLanguage : "en");
      const isGenericName = !text.replace(new RegExp(LANGUAGE, "gi"), "").replace(
        /official|original|raws?|licensed|site|webtoon|translations?|[^\p{L}]/giu, "",
      );
      const group = isRaw || (language === originalLanguage && originalLanguage !== "en") ? "Raws" : language === "en" ? "English" : "Other Languages";
      links.push({ group, name: isGenericName ? siteName(m[2]!) : text, url: m[2]!, language });
    }
  }
  addLines();
  return { text: textLines.join("\n").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim(), links };
}
