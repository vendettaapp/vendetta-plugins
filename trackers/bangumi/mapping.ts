import type * as V from "../../sdk/vendetta";
import { openSearchIncluding, openSearch } from "../../shared/filters";
import { sum } from "../../shared/numbers";
import { toExcerpt, unique } from "../../shared/text";
import { formatDate, isoDate } from "../../shared/time";
import { isEnglish } from "../../shared/translations";
import { AUDIENCES, GENRES, allowsMature } from "./api";
import { type TextKey, translator } from "./texts";

interface InfoboxValue { k?: string; v: string }
/** Reads values from the infobox, which contains texts and lists of texts with or without a label. */
export function infoboxValues(m: any, ...keys: string[]): InfoboxValue[] {
  return (m.infobox ?? []).filter((f: any) => keys.includes(f.key)).flatMap((f: any) => (Array.isArray(f.value) ? f.value : [{ v: f.value }])).filter((f: InfoboxValue) => f.v?.trim());
}
export const infoboxText = (m: any, ...keys: string[]): string | undefined => infoboxValues(m, ...keys)[0]?.v.trim();

const allTags = (m: any): string[] => [...(m.meta_tags ?? []), ...(m.tags ?? []).slice(0, 15).map((t: any) => t.name)];
const WESTERN_TAG = /^(美国|欧美|美漫|欧漫|英国|法国|意大利|西班牙|比利时|德国|加拿大|DC|Marvel|漫威)$/i;

/** The country code of the original language, or undefined if it is unknown. */
export function detectRegion(m: any): string | undefined {
  const regionOfTags = (tags: string[]) => {
    if (tags.some((t) => /^(中国台湾|台湾|台漫)$/.test(t))) return "TW";
    if (tags.some((t) => /^(中国香港|香港|港漫)$/.test(t))) return "HK";
    if (tags.some((t) => /^(韩国|韩漫|韓漫|韩国漫画)$/.test(t))) return "KR";
    if (tags.some((t) => /^(中国|国漫|国产|国产漫画|中国漫画|中国大陆)$/.test(t))) return "CN";
    if (tags.some((t) => /^(日本|日漫|日本漫画)$/.test(t))) return "JP";
  };
  // Editors' tags are the most reliable, then user tags, then the script of the title.
  return regionOfTags(m.meta_tags ?? []) ?? regionOfTags(allTags(m)) ?? (/[가-힯]/.test(m.name) ? "KR" : /[ぁ-ヿ]/.test(m.name) ? "JP" : undefined);
}
export const isComic = (m: any): boolean => m?.type === 1 && m.platform === "漫画" && (!!detectRegion(m) || !allTags(m).some((t) => WESTERN_TAG.test(t)));
/** Whether a series can be shown. Western comics often have no tag, so Latin titles without a Chinese one are left out. */
export const isAllowed = (ctx: V.Context) => (m: any) => isComic(m) && (!!detectRegion(m) || !isLatin(m.name) || !!m.name_cn) && (allowsMature(ctx) || !m.nsfw);
/** Whether an entry is a single volume. Volumes have their own entries on Bangumi and would clutter the lists. */
export const isVolume = (m: any): boolean => !m.series && /[(（]\s*\d+\s*[)）]|第\s*[\d一二三四五六七八九十]+\s*[巻卷集]|\bvol\.?\s*\d+|\s\d{1,3}$/i.test(m.name);

export const isLatin = (name: string) => /[a-z]/i.test(name) && /^[\x20-\x7e -ɏ‐-‧★☆♡×]+$/.test(name);
/** Whether a title consists of Japanese syllables. Each "n" must match in only one way, otherwise long titles take minutes (backtracking). */
export const isRomanized = (name: string) =>
  /^(?![\s\-:!?,.'~])(?:(?:[kgsztdnhbpmyrwjf]|sh|ch|ts|[kgnhbpmr]y|kk|tt|pp|ss|tch|ssh)?[aeiouâêîôûāēīōū]|n(?!y?[aeiouâêîôûāēīōū])|[\s\-:!?,.'~])+$/i.test(name);

/** The title of the English edition, or another Latin title that isn't romanized Japanese. */
export function englishName(m: any): string | undefined {
  if (isLatin(m.name)) return m.name;
  const latinNames = infoboxValues(m, "别名", "英文名").filter((n) => isLatin(n.v));
  const editionName = (m.infobox ?? []).filter((f: any) => /^版本:.*(北美|美版|英文|英语|英版|Seven Seas|Yen Press|VIZ)/i.test(f.key) && Array.isArray(f.value)).flatMap((f: any) => f.value).find((f: InfoboxValue) => f.k === "版本名" && isLatin(f.v));
  const translatedNames = latinNames.filter((n) => !isRomanized(n.v));
  return (latinNames.find((n) => /^en|英|美/.test(n.k ?? "")) ?? editionName ?? translatedNames.find((n) => !n.k) ?? translatedNames.find((n) => /非官方|副标/.test(n.k!)) ?? latinNames.find((n) => !n.k || /罗马/.test(n.k)))?.v.trim();
}
export const displayTitle = (m: any, ctx: V.Context): string => {
  const wanted = ctx.settings.own?.titles;
  return (wanted === "english" ? englishName(m) : wanted === "original" ? undefined : m.name_cn?.trim()) || m.name?.trim() || translator(ctx)("untitled");
};
export const allTitles = (m: any): string[] =>
  unique<string>([m.name_cn, m.name, englishName(m), ...infoboxValues(m, "别名").map((f) => f.v)].map((n) => n?.trim()));

export const typeName = (m: any, ctx: V.Context) => translator(ctx)(`kind_${detectRegion(m) ?? "other"}` as TextKey);
export const matchingTags = (m: any, allowedTags: TextKey[]): TextKey[] => {
  const editorTags = unique<TextKey>((m.meta_tags ?? []).filter((t: string) => allowedTags.includes(t as TextKey)));
  return editorTags.length
    ? editorTags
    : unique<TextKey>((m.tags ?? []).slice(0, 10).map((t: any) => t.name).filter((t: TextKey) => allowedTags.includes(t))).slice(0, 5);
};
export const genreTags = (m: any): TextKey[] => [...matchingTags(m, AUDIENCES), ...matchingTags(m, GENRES)];

export function publicationTag(m: any): "连载中" | "已完结" | "未发售" | undefined {
  const tags = allTags(m);
  if ((m.meta_tags ?? []).includes("已完结") || infoboxText(m, "结束", "连载结束")) return "已完结";
  if ((m.meta_tags ?? []).includes("连载中")) return "连载中";
  if (m.date > isoDate() && !infoboxText(m, "开始", "连载开始")) return "未发售";
  return tags.some((t) => /^(已完结|完结)$/.test(t)) ? "已完结" : tags.some((t) => /^(连载中|未完结|連載中)$/.test(t)) ? "连载中" : undefined;
}
export const PUBLICATION: Record<string, V.Publication> = { 连载中: "releasing", 已完结: "completed", 未发售: "upcoming" };

export const coverUrl = (m: any, size: "common" | "large" = "common"): string | undefined => {
  const url = m.images?.[size];
  return url && !/no_icon|no_img/.test(url) ? url : undefined;
};
/** The picture of a person or character. */
export const portraitUrl = (o: any): string | undefined => o.images?.medium || o.images?.grid || undefined;
/** Formats dates such as "2009-09-09 (2009年10月号)". Other formats are returned unchanged. */
export function formatReleaseDate(text: string | undefined, ctx: V.Context): string | undefined {
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(text ?? "")?.[0];
  if (!iso) return text;
  const [y, m, d] = iso.split("-").map(Number);
  return isEnglish(ctx) ? formatDate(iso) : `${y}年${m}月${d}日`;
}

const COUNTRIES = ["JP", "KR", "CN", "TW", "HK"];
/** The titles by language and the country, from which the app picks the title to show. */
export function titleFields(m: any): Required<Pick<V.SeriesItem, "titles">> & Pick<V.SeriesItem, "country"> {
  const region = detectRegion(m);
  const latinNames = infoboxValues(m, "别名", "罗马字").filter((n) => isLatin(n.v));
  // Most titles have no label, so romanized ones are detected by their letters.
  const romanized = (latinNames.find((n) => /罗马/.test(n.k ?? "")) ?? latinNames.find((n) => !n.k && isRomanized(n.v)))?.v.trim();
  return {
    country: region && COUNTRIES.includes(region) ? region : undefined,
    titles: { english: englishName(m), romanized, original: m.name?.trim() || undefined },
  };
}
export function toSeriesItem(m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  const translate = translator(ctx);
  const title = displayTitle(m, ctx);
  const publication = publicationTag(m);
  return {
    id: String(m.id), title, originalTitle: m.name?.trim() && m.name.trim() !== title ? m.name.trim() : undefined, otherTitles: allTitles(m).filter((n) => n !== title), cover: coverUrl(m), kind: typeName(m, ctx), status: publication && PUBLICATION[publication],
    subtitle: [typeName(m, ctx), ...matchingTags(m, AUDIENCES).slice(0, 1).map(translate)].join(" · "),
    score: m.rating?.score ? m.rating.score.toFixed(1) : undefined, genres: genreTags(m).map(translate), mature: !!m.nsfw, ...titleFields(m), ...extra,
  };
}

/** A list row as on the site: chapters, date, authors and publisher in one line, then the score and the number of votes. */
export function toSeriesRow(m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  const translate = translator(ctx);
  const stats: V.Stat[] = [];
  if (m.rating?.score) stats.push({ icon: "star", value: m.rating.score.toFixed(1) }, { value: translate("rated1").replace("#", String(m.rating.total)) });
  return toSeriesItem(m, ctx, {
    subtitle: unique<string>([
      m.eps && translate("chapters1").replace("#", String(m.eps)), m.date, infoboxText(m, "作者", "原作", "作画")?.replace(/[(（][^)）]*[)）]/g, "").trim(),
      infoboxText(m, "出版社"),
    ]).join(" / ") || typeName(m, ctx),
    // The site ranks all books, so the ranks of manga have gaps.
    rank: m.rating?.rank || undefined,
    stats, ...extra,
  });
}
export const toDetailedItem = (m: any, ctx: V.Context): V.SeriesItem =>
  toSeriesRow(m, ctx, { description: m.summary ? toExcerpt(m.summary) : undefined, tags: genreTags(m).slice(0, 4).map(translator(ctx)) });
export const readerCount = (m: any): number => sum(Object.values<number>(m.collection ?? {}));
export const openGenreSearch = (tag: TextKey): V.Action =>
  (AUDIENCES.includes(tag) ? openSearch({ audience: { type: "select", value: tag } }) : openSearchIncluding("genres", tag));
