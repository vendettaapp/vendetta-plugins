import type * as V from "../../sdk/vendetta";
import { openSearch } from "../../shared/filters";
import { formatNumber } from "../../shared/library";
import { type Link, linkRows } from "../../shared/links";
import { withFallback } from "../../shared/errors";
import { htmlToMarkdown, unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { isEnglish } from "../../shared/translations";
import { AUDIENCES, GENRES, LANGUAGES, SITE, SOURCES, fetchJson, allowsMature } from "./api";
import { PUBLICATION, formatReleaseDate, infoboxText, infoboxValues, openGenreSearch, genreTags, isLatin, isVolume, typeName, titleFields, allTitles, coverUrl, portraitUrl, readerCount, detectRegion, publicationTag, displayTitle, matchingTags } from "./mapping";
import { type TextKey, isTextKey, translator } from "./texts";

export const fetchRelatedSeries = async (id: string, ctx: V.Context): Promise<any[]> =>
  (await fetchJson(`subjects/${Number(id)}/subjects`, DAY, ctx)).filter((s: any) => s.type === 1);
export const withoutVolumes = (relatedSeries: any[]): any[] => relatedSeries.filter((s) => s.relation !== "单行本" && s.relation !== "画集" && !isVolume(s));
interface Volume { subject: any; number: number }
const toVolumes = (relatedSeries: any[]): Volume[] =>
  relatedSeries.filter((s) => s.relation === "单行本")
    .map((s) => ({ subject: s, number: Number(/[(（]\s*(\d+)\s*[)）]|第\s*(\d+)|(\d+)\s*$/.exec(s.name)?.slice(1).find(Boolean) ?? NaN) }))
    .sort((a, b) => (a.number || 1e4) - (b.number || 1e4));
const volumeName = ({ subject: s, number: n }: Volume, ctx: V.Context): string =>
  (Number.isNaN(n) ? s.name_cn || s.name : translator(ctx)("volume").replace("#", String(n)));
/** The limit for the row on the series page. The covers page shows all volumes. */
const MAX_VOLUMES = 24;
const LIST_STATUSES: Record<string, V.TrackingStatus> = { wish: "planned", doing: "reading", collect: "completed", on_hold: "onHold", dropped: "dropped" };

const AUTHOR_ROLE = /^(作者|原作|脚本|编剧)$/;
const ARTIST_ROLE = /^(作画|作者|漫画|主笔|线稿)$/;

/** Fetches romanized names, because the site lists people by their native names. */
async function fetchPeopleNames(people: any[], ctx: V.Context): Promise<Map<number, string>> {
  const names = new Map<number, string>(people.map((p) => [p.id, p.name]));
  if (!isEnglish(ctx)) return names;
  await Promise.all(people.filter((p) => !isLatin(p.name)).slice(0, 6).map(async (p) => {
    const person = await withFallback(fetchJson(`persons/${p.id}`, 30 * DAY, ctx), null);
    const latinName = person && infoboxValues(person, "别名", "英文名", "罗马字").filter((n) => isLatin(n.v)).sort((a, b) => Number(/罗马|英/.test(b.k ?? "")) - Number(/罗马|英/.test(a.k ?? "")))[0];
    if (latinName) names.set(p.id, latinName.v.trim());
  }));
  return names;
}

function toLinkRows(m: any, ctx: V.Context): V.MetadataRow[] {
  const originalLanguage = LANGUAGES[detectRegion(m) ?? ""];
  const links = infoboxValues(m, "链接", "官方网站", "官网", "website").flatMap(({ k, v }): Link[] => {
    const url = v.trim();
    const host = /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(url)?.[1];
    if (!host) return [];
    const language = /英/.test(k ?? "") ? "en"
      : /韩/.test(k ?? "") ? "ko"
      : /日/.test(k ?? "") || /\.jp$/.test(host) ? "ja"
      : /繁|台/.test(k ?? "") ? "zh-tw"
      : /简|中/.test(k ?? "") ? "zh"
      : undefined;
    const group = !language ? "Resources" : language === "en" ? "English" : language === originalLanguage ? "Raws" : "Other Languages";
    return [{ group, name: k?.replace(/[(（][^)）]*[)）]$/, "").trim() || host, url, language }];
  });
  return linkRows(links).map((r) => ({ ...r, label: translator(ctx)(`link_${r.label}` as TextKey) }));
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const translate = translator(ctx);
  const [subject, staff, cast, allRelated] = await Promise.all([
    ctx.memo(`series ${id}`, HOUR, () => fetchJson(`subjects/${Number(id)}`, HOUR, ctx)),
    withFallback<any[]>(fetchJson(`subjects/${Number(id)}/persons`, DAY, ctx), []),
    withFallback<any[]>(fetchJson(`subjects/${Number(id)}/characters`, DAY, ctx), []),
    withFallback(fetchRelatedSeries(id, ctx), []),
  ]);
  const relatedSeries = withoutVolumes(allRelated);
  if (subject.type !== 1 || subject.platform === "小说") throw new Error(`Bangumi's ${id} is not a manga`);
  const title = displayTitle(subject, ctx);
  const url = `${SITE}/subject/${subject.id}`;
  const region = detectRegion(subject);
  const publication = publicationTag(subject);

  const creators = [...new Map([AUTHOR_ROLE, ARTIST_ROLE].flatMap((role) => staff.filter((p) => role.test(p.relation))).map((p) => [p.id, p])).values()];
  const creatorNames = await fetchPeopleNames(creators, ctx);
  // Not every person has a page on the site.
  const toPeople = (relation: RegExp, ...keys: string[]): V.Person[] => {
    const people = [...new Map(staff.filter((p) => relation.test(p.relation)).map((p) => [p.id, p])).values()].map((p): V.Person => ({
      name: creatorNames.get(p.id) ?? p.name, image: portraitUrl(p), detail: unique([
        AUTHOR_ROLE.test(p.relation) && translate("author"), ARTIST_ROLE.test(p.relation) && !AUTHOR_ROLE.test(p.relation) && translate("artist"),
      ]).join(", "),
      action: { type: "openPage", page: { id: "person", title: creatorNames.get(p.id) ?? p.name, params: { id: String(p.id) } } },
    }));
    return people.length ? people : infoboxValues(subject, ...keys).map((f) => ({ name: f.v }));
  };
  const counts = Object.entries<number>(subject.rating?.count ?? {}).map(([score, count]) => ({ label: score, count })).sort((a, b) => Number(b.label) - Number(a.label));
  const roles = ["主角", "配角", "客串"];
  const characters: V.Person[] = cast.map((c) => ({ c, order: roles.indexOf(c.relation) })).sort((a, b) => (a.order < 0 ? 9 : a.order) - (b.order < 0 ? 9 : b.order)).slice(0, 30).map(({ c, order: at }) => ({
    name: c.name, image: portraitUrl(c), detail: at < 0 ? undefined : translate(`role_${c.relation}` as TextKey), action: { type: "openUrl", url: `${SITE}/character/${c.id}` },
  }));

  // User tags often repeat titles, names, years and other facts that the page already shows.
  const knownNames = new Set([
    ...allTitles(subject), ...staff.map((p) => p.name), ...genreTags(subject), ...SOURCES,
    ...infoboxValues(subject, "作者", "原作", "作画", "出版社", "连载杂志").map((f) => f.v),
  ].map((n) => n.toLowerCase()));
  const uselessTags = /^(\d{4}(年.*)?|.*漫画系列|漫画|漫畫|マンガ|manga|comic|webtoon|漫画分卷|漫画单行本|系列|单行本|已完结|完结|连载中?|未完结|連載中|补标|标签|纸质书|电子书|日本|韩国|中国.*|日漫|韩漫|韓漫|国漫|国产|日本漫画|韩国漫画|国产漫画)$/i;
  const tags = (subject.tags ?? [])
    .filter((g: any) => !uselessTags.test(g.name) && !knownNames.has(g.name.toLowerCase()) && (allowsMature(ctx) || !/R-?18|本子|成年|工口|卖肉|エロ|成人/i.test(g.name)))
    .slice(0, 16)
    .map((g: any): V.Chip => ({
      text: isTextKey(g.name) ? translate(g.name) : g.name, count: String(g.count),
      action: isTextKey(g.name) && (GENRES.includes(g.name) || AUDIENCES.includes(g.name))
        ? openGenreSearch(g.name)
        : openSearch({ tag: { type: "text", value: g.name } }),
    }));
  const links = toLinkRows(subject, ctx);
  const otherNames = infoboxValues(subject, "别名").map((f) => f.v.trim());

  const volumes = toVolumes(allRelated).filter((v) => coverUrl(v.subject));
  const extras: V.Section[] = [];
  if (volumes.length) extras.push({
    id: "volumes", title: translate("volumes"), count: String(volumes.length),
    component: {
      type: "pictures", items: volumes.slice(0, MAX_VOLUMES).map((v) => ({ image: coverUrl(v.subject)!, caption: volumeName(v, ctx) })),
      layout: "rail",
    },
  });
  if (creators.length) extras.push({ id: `author:${creators[0].id}:${subject.id}`, title: translate("sameAuthor"), placeholder: "rail" });
  const writers = toPeople(AUTHOR_ROLE, "作者", "原作", "脚本"), artists = toPeople(ARTIST_ROLE, "作画", "作者");

  return {
    language: isEnglish(ctx) ? "en" : "zh-Hans",
    id: String(subject.id), title, altTitles: allTitles(subject).filter((n) => n !== title), authors: [...creatorNames.values()].length
      ? [...creatorNames.values()]
      : infoboxValues(subject, "作者", "原作", "作画").map((f) => f.v), cover: coverUrl(subject), url,
    otherTitle: [subject.name, subject.name_cn].find((n) => n && n !== title),
    names: ([["names_cn", [subject.name_cn]], ["names_original", [subject.name]], ["names_other", otherNames]] as [TextKey, string[]][])
      .map(([word, list]) => ({ title: translate(word), chips: unique(list).map((text) => ({ text })) })).filter((g) => g.chips.length),
    reading: region === "KR" || region === "CN" ? "vertical" : region ? "rightToLeft" : undefined,
    ...titleFields(subject), mature: subject.nsfw ?? false, warning: subject.nsfw ? "R18" : undefined,

    kind: { text: typeName(subject, ctx) }, audience: matchingTags(subject, AUDIENCES).map((g) => ({ text: translate(g), action: openGenreSearch(g) })),
    status: publication && PUBLICATION[publication], started: subject.date?.slice(0, 4),
    published: unique([
      formatReleaseDate(infoboxText(subject, "开始", "连载开始"), ctx), formatReleaseDate(infoboxText(subject, "结束", "连载结束"), ctx),
    ]).join(" – ") || undefined,
    latestChapter: formatNumber(subject.eps) ?? undefined, chapterCount: subject.eps || undefined, finalChapter: infoboxText(subject, "话数"), finalVolume: infoboxText(subject, "册数") ?? formatNumber(subject.volumes) ?? undefined,
    writers, artists,

    score: subject.rating?.score ? { value: subject.rating.score.toFixed(1), votes: subject.rating.total, counts } : undefined,
    rank: subject.rating?.rank || undefined, readers: readerCount(subject) || undefined,
    lists: (["wish", "doing", "collect", "on_hold", "dropped"] as const).map((l) => ({
      status: LIST_STATUSES[l], title: translate(`list_${l}`), count: subject.collection?.[l] ?? 0,
    })).filter((l) => l.count),

    description: htmlToMarkdown(subject.summary ?? "").replace(/^[　 \t]+/gm, "") || undefined,
    genres: genreTags(subject).map(translate), genreLinks: matchingTags(subject, GENRES).map((g) => ({ text: translate(g), action: openGenreSearch(g) })), tags,
    details: [
      { label: translate("source"), value: matchingTags(subject, SOURCES).map(translate).join(", ") },
      { label: translate("magazine"), value: infoboxText(subject, "连载杂志") },
      { label: translate("publisher"), value: unique([infoboxText(subject, "出版社"), infoboxText(subject, "其他出版社")]).join(", ") },
      { label: translate("released"), value: formatReleaseDate(subject.date ?? infoboxText(subject, "发售日"), ctx) },
    ],
    characters, links,

    extras,
    tabs: [
      { id: "about", parts: ["description", "tags", "scores", "lists", "volumes", "details", "links"] },
      { id: "characters", parts: ["characters", "authors"] },
      { id: "related", parts: ["related", ...(creators.length ? [`author:${creators[0].id}:${subject.id}`] : [])] },
    ],
    parts: {
      characters: { shows: "grid" }, authors: { title: translate("staff") }, scores: { count: String(subject.rating?.total ?? 0) }, lists: { count: String(readerCount(subject)) },
      ...(relatedSeries.length ? { related: { load: `related:${subject.id}`, shows: "list" as const } } : {}),
    },
  };
}

/** The covers of the series and of its volumes. */
export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const [subject, relatedSeries] = await Promise.all([fetchJson(`subjects/${Number(id)}`, HOUR, ctx), withFallback(fetchRelatedSeries(id, ctx), [])]);
  const toCover = (s: any, label?: string): V.Cover[] => (coverUrl(s, "large") ? [{ image: coverUrl(s, "large")!, thumbnail: coverUrl(s), label }] : []);
  return [...toCover(subject), ...toVolumes(relatedSeries).flatMap((v) => toCover(v.subject, volumeName(v, ctx)))];
}
