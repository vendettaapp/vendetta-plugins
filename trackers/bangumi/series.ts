import type * as V from "../../sdk/vendetta";
import { search } from "../../shared/filters";
import { label } from "../../shared/library";
import { type Link, linkRows } from "../../shared/links";
import { optional } from "../../shared/missing";
import { unhtml, unique } from "../../shared/text";
import { DAY, HOUR } from "../../shared/time";
import { isEnglish } from "../../shared/words";
import { AUDIENCES, GENRES, LANGUAGES, SITE, SOURCES, get, mature } from "./api";
import { PUBLICATION, day, fact, facts, genreSearch, genres, isLatin, isVolume, kind, named, names, picture, portrait, readers, region, status, title, vocabulary } from "./mapping";
import { type Word, isWord, say } from "./texts";

export const everyRelation = async (id: string, ctx: V.Context): Promise<any[]> => (await get(`subjects/${Number(id)}/subjects`, DAY, ctx)).filter((s: any) => s.type === 1);
export const belongs = (all: any[]): any[] => all.filter((s) => s.relation !== "单行本" && s.relation !== "画集" && !isVolume(s));
interface Volume { s: any; n: number }
const volumesOf = (all: any[]): Volume[] =>
  all.filter((s) => s.relation === "单行本")
    .map((s) => ({ s, n: Number(/[(（]\s*(\d+)\s*[)）]|第\s*(\d+)|(\d+)\s*$/.exec(s.name)?.slice(1).find(Boolean) ?? NaN) }))
    .sort((a, b) => (a.n || 1e4) - (b.n || 1e4));
const volumeName = ({ s, n }: Volume, ctx: V.Context): string => (Number.isNaN(n) ? s.name_cn || s.name : say(ctx)("volume").replace("#", String(n)));
/** The gallery is a look at them. All are where the covers are. */
const VOLUMES = 24;
const LISTED: Record<string, V.TrackingStatus> = { wish: "planned", doing: "reading", collect: "completed", on_hold: "onHold", dropped: "dropped" };

const AUTHOR = /^(作者|原作|脚本|编剧)$/;
const ARTIST = /^(作画|作者|漫画|主笔|线稿)$/;

/** The site has names of people as they write them. In English, the ones in Latin letters are better. */
async function people(found: any[], ctx: V.Context): Promise<Map<number, string>> {
  const shown = new Map<number, string>(found.map((p) => [p.id, p.name]));
  if (!isEnglish(ctx)) return shown;
  await Promise.all(found.filter((p) => !isLatin(p.name)).slice(0, 6).map(async (p) => {
    const person = await optional(get(`persons/${p.id}`, 30 * DAY, ctx), null);
    const latin = person && facts(person, "别名", "英文名", "罗马字").filter((n) => isLatin(n.v)).sort((a, b) => Number(/罗马|英/.test(b.k ?? "")) - Number(/罗马|英/.test(a.k ?? "")))[0];
    if (latin) shown.set(p.id, latin.v.trim());
  }));
  return shown;
}

function links(m: any, ctx: V.Context): V.MetadataRow[] {
  const own = LANGUAGES[region(m) ?? ""];
  const all = facts(m, "链接", "官方网站", "官网", "website").flatMap(({ k, v }): Link[] => {
    const url = v.trim();
    const host = /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(url)?.[1];
    if (!host) return [];
    const language = /英/.test(k ?? "") ? "en" : /韩/.test(k ?? "") ? "ko" : /日/.test(k ?? "") || /\.jp$/.test(host) ? "ja" : /繁|台/.test(k ?? "") ? "zh-tw" : /简|中/.test(k ?? "") ? "zh" : undefined;
    const group = !language ? "Resources" : language === "en" ? "English" : language === own ? "Raws" : "Other Languages";
    return [{ group, name: k?.replace(/[(（][^)）]*[)）]$/, "").trim() || host, url, language }];
  });
  return linkRows(all).map((r) => ({ ...r, label: say(ctx)(`link_${r.label}` as Word) }));
}

export async function series(id: string, ctx: V.Context): Promise<V.SeriesForm> {
  const t = say(ctx);
  const [m, staff, cast, everything] = await Promise.all([
    ctx.memo(`series ${id}`, HOUR, () => get(`subjects/${Number(id)}`, HOUR, ctx)),
    optional<any[]>(get(`subjects/${Number(id)}/persons`, DAY, ctx), []),
    optional<any[]>(get(`subjects/${Number(id)}/characters`, DAY, ctx), []),
    optional(everyRelation(id, ctx), []),
  ]);
  const linked = belongs(everything);
  if (m.type !== 1 || m.platform === "小说") throw new Error(`Bangumi's ${id} is not a manga`);
  const name = title(m, ctx);
  const url = `${SITE}/subject/${m.id}`;
  const from = region(m);
  const state = status(m);

  const makers = [...new Map([AUTHOR, ARTIST].flatMap((role) => staff.filter((p) => role.test(p.relation))).map((p) => [p.id, p])).values()];
  const called = await people(makers, ctx);
  // Not everyone has a page.
  const makersOf = (relation: RegExp, ...keys: string[]): V.Person[] => {
    const known = [...new Map(staff.filter((p) => relation.test(p.relation)).map((p) => [p.id, p])).values()].map((p): V.Person => ({
      name: called.get(p.id) ?? p.name, image: portrait(p), detail: unique([AUTHOR.test(p.relation) && t("author"), ARTIST.test(p.relation) && !AUTHOR.test(p.relation) && t("artist")]).join(", "),
      action: { type: "openPage", page: { id: "person", title: called.get(p.id) ?? p.name, params: { id: String(p.id) } } },
    }));
    return known.length ? known : facts(m, ...keys).map((f) => ({ name: f.v }));
  };
  const counts = Object.entries<number>(m.rating?.count ?? {}).map(([score, count]) => ({ label: score, count })).sort((a, b) => Number(b.label) - Number(a.label));
  const roles = ["主角", "配角", "客串"];
  const characters: V.Person[] = cast.map((c) => ({ c, at: roles.indexOf(c.relation) })).sort((a, b) => (a.at < 0 ? 9 : a.at) - (b.at < 0 ? 9 : b.at)).slice(0, 30).map(({ c, at }) => ({
    name: c.name, image: portrait(c), detail: at < 0 ? undefined : t(`role_${c.relation}` as Word), action: { type: "openUrl", url: `${SITE}/character/${c.id}` },
  }));

  // Readers also tag with names, years and what is known already.
  const known = new Set([...names(m), ...staff.map((p) => p.name), ...genres(m), ...SOURCES, ...facts(m, "作者", "原作", "作画", "出版社", "连载杂志").map((f) => f.v)].map((n) => n.toLowerCase()));
  const boring = /^(\d{4}(年.*)?|.*漫画系列|漫画|漫畫|マンガ|manga|comic|webtoon|漫画分卷|漫画单行本|系列|单行本|已完结|完结|连载中?|未完结|連載中|补标|标签|纸质书|电子书|日本|韩国|中国.*|日漫|韩漫|韓漫|国漫|国产|日本漫画|韩国漫画|国产漫画)$/i;
  const tags = (m.tags ?? [])
    .filter((g: any) => !boring.test(g.name) && !known.has(g.name.toLowerCase()) && (mature(ctx) || !/R-?18|本子|成年|工口|卖肉|エロ|成人/i.test(g.name)))
    .slice(0, 16)
    .map((g: any): V.Chip => ({
      text: isWord(g.name) ? t(g.name) : g.name, count: String(g.count),
      action: isWord(g.name) && (GENRES.includes(g.name) || AUDIENCES.includes(g.name)) ? genreSearch(g.name) : search({ tag: { type: "text", value: g.name } }),
    }));
  const sites = links(m, ctx);
  const others = facts(m, "别名").map((f) => f.v.trim());

  const volumes = volumesOf(everything).filter((v) => picture(v.s));
  const extras: V.Section[] = [];
  if (volumes.length) extras.push({ id: "volumes", title: t("volumes"), count: String(volumes.length), component: { type: "pictures", items: volumes.slice(0, VOLUMES).map((v) => ({ image: picture(v.s)!, caption: volumeName(v, ctx) })), layout: "rail" } });
  if (makers.length) extras.push({ id: `author:${makers[0].id}:${m.id}`, title: t("sameAuthor"), placeholder: "rail" });
  const writers = makersOf(AUTHOR, "作者", "原作", "脚本"), artists = makersOf(ARTIST, "作画", "作者");

  return {
    language: isEnglish(ctx) ? "en" : "zh-Hans",
    id: String(m.id), title: name, altTitles: names(m).filter((n) => n !== name), authors: [...called.values()].length ? [...called.values()] : facts(m, "作者", "原作", "作画").map((f) => f.v), cover: picture(m), url,
    otherTitle: [m.name, m.name_cn].find((n) => n && n !== name),
    names: ([["names_cn", [m.name_cn]], ["names_original", [m.name]], ["names_other", others]] as [Word, string[]][])
      .map(([word, list]) => ({ title: t(word), chips: unique(list).map((text) => ({ text })) })).filter((g) => g.chips.length),
    reading: from === "KR" || from === "CN" ? "vertical" : from ? "rightToLeft" : undefined,
    ...named(m), mature: m.nsfw ?? false, warning: m.nsfw ? "R18" : undefined,

    kind: { text: kind(m, ctx) }, audience: vocabulary(m, AUDIENCES).map((g) => ({ text: t(g), action: genreSearch(g) })),
    status: state && PUBLICATION[state], started: m.date?.slice(0, 4),
    published: unique([day(fact(m, "开始", "连载开始"), ctx), day(fact(m, "结束", "连载结束"), ctx)]).join(" – ") || undefined,
    latestChapter: label(m.eps) ?? undefined, chapterCount: m.eps || undefined, finalChapter: fact(m, "话数"), finalVolume: fact(m, "册数") ?? label(m.volumes) ?? undefined,
    writers, artists,

    score: m.rating?.score ? { value: m.rating.score.toFixed(1), votes: m.rating.total, counts } : undefined,
    rank: m.rating?.rank || undefined, readers: readers(m) || undefined,
    lists: (["wish", "doing", "collect", "on_hold", "dropped"] as const).map((l) => ({ status: LISTED[l], title: t(`list_${l}`), count: m.collection?.[l] ?? 0 })).filter((l) => l.count),

    description: unhtml(m.summary ?? "").replace(/^[　 \t]+/gm, "") || undefined,
    genres: genres(m).map(t), genreLinks: vocabulary(m, GENRES).map((g) => ({ text: t(g), action: genreSearch(g) })), tags,
    details: [
      { label: t("source"), value: vocabulary(m, SOURCES).map(t).join(", ") },
      { label: t("magazine"), value: fact(m, "连载杂志") },
      { label: t("publisher"), value: unique([fact(m, "出版社"), fact(m, "其他出版社")]).join(", ") },
      { label: t("released"), value: day(m.date ?? fact(m, "发售日"), ctx) },
    ],
    characters, links: sites,

    extras,
    tabs: [
      { id: "about", parts: ["description", "tags", "scores", "lists", "volumes", "details", "links"] },
      { id: "characters", parts: ["characters", "authors"] },
      { id: "related", parts: ["related", ...(makers.length ? [`author:${makers[0].id}:${m.id}`] : [])] },
    ],
    parts: {
      characters: { shows: "grid" }, authors: { title: t("staff") }, scores: { count: String(m.rating?.total ?? 0) }, lists: { count: String(readers(m)) },
      ...(linked.length ? { related: { load: `related:${m.id}`, shows: "list" as const } } : {}),
    },
  };
}

/** Its own, and those of its volumes. */
export async function covers(id: string, ctx: V.Context): Promise<V.Cover[]> {
  const [m, linked] = await Promise.all([get(`subjects/${Number(id)}`, HOUR, ctx), optional(everyRelation(id, ctx), [])]);
  const cover = (s: any, label?: string): V.Cover[] => (picture(s, "large") ? [{ image: picture(s, "large")!, thumbnail: picture(s), label }] : []);
  return [...cover(m), ...volumesOf(linked).flatMap((v) => cover(v.s, volumeName(v, ctx)))];
}
