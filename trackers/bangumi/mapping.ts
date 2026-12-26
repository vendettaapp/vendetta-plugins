import type * as V from "../../sdk/vendetta";
import { include, search } from "../../shared/filters";
import { sum } from "../../shared/numbers";
import { brief, unique } from "../../shared/text";
import { date, isoDay } from "../../shared/time";
import { isEnglish } from "../../shared/words";
import { AUDIENCES, GENRES, mature } from "./api";
import { type Word, say } from "./texts";

interface Fact { k?: string; v: string }
/** The site's infobox has texts, and lists of texts with or without a name. */
export function facts(m: any, ...keys: string[]): Fact[] {
  return (m.infobox ?? []).filter((f: any) => keys.includes(f.key)).flatMap((f: any) => (Array.isArray(f.value) ? f.value : [{ v: f.value }])).filter((f: Fact) => f.v?.trim());
}
export const fact = (m: any, ...keys: string[]): string | undefined => facts(m, ...keys)[0]?.v.trim();

const tagsOf = (m: any): string[] => [...(m.meta_tags ?? []), ...(m.tags ?? []).slice(0, 15).map((t: any) => t.name)];
const WESTERN = /^(美国|欧美|美漫|欧漫|英国|法国|意大利|西班牙|比利时|德国|加拿大|DC|Marvel|漫威)$/i;

/** Where it comes from, or nothing when that can't be told. */
export function region(m: any): string | undefined {
  const has = (list: string[]) => {
    if (list.some((t) => /^(中国台湾|台湾|台漫)$/.test(t))) return "TW";
    if (list.some((t) => /^(中国香港|香港|港漫)$/.test(t))) return "HK";
    if (list.some((t) => /^(韩国|韩漫|韓漫|韩国漫画)$/.test(t))) return "KR";
    if (list.some((t) => /^(中国|国漫|国产|国产漫画|中国漫画|中国大陆)$/.test(t))) return "CN";
    if (list.some((t) => /^(日本|日漫|日本漫画)$/.test(t))) return "JP";
  };
  // Editors know better than readers, and those than the letters.
  return has(m.meta_tags ?? []) ?? has(tagsOf(m)) ?? (/[가-힯]/.test(m.name) ? "KR" : /[ぁ-ヿ]/.test(m.name) ? "JP" : undefined);
}
export const isComic = (m: any): boolean => m?.type === 1 && m.platform === "漫画" && (!!region(m) || !tagsOf(m).some((t) => WESTERN.test(t)));
/** Western comics are here as well, and new ones often without a tag that says so. */
export const allowed = (ctx: V.Context) => (m: any) => isComic(m) && (!!region(m) || !isLatin(m.name) || !!m.name_cn) && (mature(ctx) || !m.nsfw);
/** Each volume of a series has a page of its own, which is not what people look for. */
export const isVolume = (m: any): boolean => !m.series && /[(（]\s*\d+\s*[)）]|第\s*[\d一二三四五六七八九十]+\s*[巻卷集]|\bvol\.?\s*\d+|\s\d{1,3}$/i.test(m.name);

export const isLatin = (name: string) => /[a-z]/i.test(name) && /^[\x20-\x7e -ɏ‐-‧★☆♡×]+$/.test(name);
/** Syllables of Japanese, and what stands between words. Each "n" can only be read in one way: with several, a long name takes minutes. */
export const isRomanised = (name: string) =>
  /^(?![\s\-:!?,.'~])(?:(?:[kgsztdnhbpmyrwjf]|sh|ch|ts|[kgnhbpmr]y|kk|tt|pp|ss|tch|ssh)?[aeiouâêîôûāēīōū]|n(?!y?[aeiouâêîôûāēīōū])|[\s\-:!?,.'~])+$/i.test(name);

/** The English name comes from its edition, or is one of the others in Latin letters. */
export function englishName(m: any): string | undefined {
  if (isLatin(m.name)) return m.name;
  const names = facts(m, "别名", "英文名").filter((n) => isLatin(n.v));
  const edition = (m.infobox ?? []).filter((f: any) => /^版本:.*(北美|美版|英文|英语|英版|Seven Seas|Yen Press|VIZ)/i.test(f.key) && Array.isArray(f.value)).flatMap((f: any) => f.value).find((f: Fact) => f.k === "版本名" && isLatin(f.v));
  const translated = names.filter((n) => !isRomanised(n.v));
  return (names.find((n) => /^en|英|美/.test(n.k ?? "")) ?? edition ?? translated.find((n) => !n.k) ?? translated.find((n) => /非官方|副标/.test(n.k!)) ?? names.find((n) => !n.k || /罗马/.test(n.k)))?.v.trim();
}
export const title = (m: any, ctx: V.Context): string => {
  const wanted = ctx.settings.own?.titles;
  return (wanted === "english" ? englishName(m) : wanted === "original" ? undefined : m.name_cn?.trim()) || m.name?.trim() || say(ctx)("untitled");
};
export const names = (m: any): string[] => unique<string>([m.name_cn, m.name, englishName(m), ...facts(m, "别名").map((f) => f.v)].map((n) => n?.trim()));

export const kind = (m: any, ctx: V.Context) => say(ctx)(`kind_${region(m) ?? "other"}` as Word);
export const vocabulary = (m: any, list: Word[]): Word[] => {
  const known = unique<Word>((m.meta_tags ?? []).filter((t: string) => list.includes(t as Word)));
  return known.length ? known : unique<Word>((m.tags ?? []).slice(0, 10).map((t: any) => t.name).filter((t: Word) => list.includes(t))).slice(0, 5);
};
export const genres = (m: any): Word[] => [...vocabulary(m, AUDIENCES), ...vocabulary(m, GENRES)];

export function status(m: any): "连载中" | "已完结" | "未发售" | undefined {
  const tags = tagsOf(m);
  if ((m.meta_tags ?? []).includes("已完结") || fact(m, "结束", "连载结束")) return "已完结";
  if ((m.meta_tags ?? []).includes("连载中")) return "连载中";
  if (m.date > isoDay() && !fact(m, "开始", "连载开始")) return "未发售";
  return tags.some((t) => /^(已完结|完结)$/.test(t)) ? "已完结" : tags.some((t) => /^(连载中|未完结|連載中)$/.test(t)) ? "连载中" : undefined;
}
export const PUBLICATION: Record<string, V.Publication> = { 连载中: "releasing", 已完结: "completed", 未发售: "upcoming" };

export const picture = (m: any, size: "common" | "large" = "common"): string | undefined => {
  const url = m.images?.[size];
  return url && !/no_icon|no_img/.test(url) ? url : undefined;
};
/** Of a person or character. */
export const portrait = (o: any): string | undefined => o.images?.medium || o.images?.grid || undefined;
/** Dates come as "2009-09-09 (2009年10月号)" and in other ways that are better left alone. */
export function day(text: string | undefined, ctx: V.Context): string | undefined {
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(text ?? "")?.[0];
  if (!iso) return text;
  const [y, m, d] = iso.split("-").map(Number);
  return isEnglish(ctx) ? date(iso) : `${y}年${m}月${d}日`;
}

const COUNTRIES = ["JP", "KR", "CN", "TW", "HK"];
/** What the app chooses the language of titles by. */
export function named(m: any): Required<Pick<V.SeriesItem, "titles">> & Pick<V.SeriesItem, "country"> {
  const from = region(m);
  const latin = facts(m, "别名", "罗马字").filter((n) => isLatin(n.v));
  // Most have no mark, and then only the letters tell.
  const romanized = (latin.find((n) => /罗马/.test(n.k ?? "")) ?? latin.find((n) => !n.k && isRomanised(n.v)))?.v.trim();
  return { country: from && COUNTRIES.includes(from) ? from : undefined, titles: { english: englishName(m), romanized, original: m.name?.trim() || undefined } };
}
export function item(m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  const t = say(ctx);
  const shown = title(m, ctx);
  const state = status(m);
  return {
    id: String(m.id), title: shown, originalTitle: m.name?.trim() && m.name.trim() !== shown ? m.name.trim() : undefined, otherTitles: names(m).filter((n) => n !== shown), cover: picture(m), kind: kind(m, ctx), status: state && PUBLICATION[state],
    subtitle: [kind(m, ctx), ...vocabulary(m, AUDIENCES).slice(0, 1).map(t)].join(" · "),
    score: m.rating?.score ? m.rating.score.toFixed(1) : undefined, genres: genres(m).map(t), mature: !!m.nsfw, ...named(m), ...extra,
  };
}

/** As rows on the site: how many chapters, when, who and where in one line, then the score and how many gave one. */
export function row(m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  const t = say(ctx);
  const stats: V.Stat[] = [];
  if (m.rating?.score) stats.push({ icon: "star", value: m.rating.score.toFixed(1) }, { value: t("rated1").replace("#", String(m.rating.total)) });
  return item(m, ctx, {
    subtitle: unique<string>([m.eps && t("chapters1").replace("#", String(m.eps)), m.date, fact(m, "作者", "原作", "作画")?.replace(/[(（][^)）]*[)）]/g, "").trim(), fact(m, "出版社")]).join(" / ") || kind(m, ctx),
    // The site ranks all books, so a list of only manga has gaps.
    rank: m.rating?.rank || undefined,
    stats, ...extra,
  });
}
export const detailedItem = (m: any, ctx: V.Context): V.SeriesItem =>
  row(m, ctx, { description: m.summary ? brief(m.summary) : undefined, tags: genres(m).slice(0, 4).map(say(ctx)) });
export const readers = (m: any): number => sum(Object.values<number>(m.collection ?? {}));
export const genreSearch = (tag: Word): V.Action => (AUDIENCES.includes(tag) ? search({ audience: { type: "select", value: tag } }) : include("genres", tag));
