import type * as V from "../../sdk/vendetta";
import { include } from "../../shared/filters";
import { compact, scoreCounts } from "../../shared/numbers";
import { brief, hidden, numeric, plain, unhtml, unique } from "../../shared/text";
import { isoTime } from "../../shared/time";
import { isEnglish } from "../../shared/words";
import { PUBLICATION, SITE, STATUSES, allowed, isMature } from "./api";
import { type Text, counted, t, translated } from "./texts";

/** The chosen one first, then as on hikka.io: Ukrainian, English, original. */
export function title(m: any, ctx: V.Context): string {
  const first = { en: m.title_en, original: m.title_original }[String(ctx.settings.own.titles)];
  return first || m.title_ua || m.title_en || m.title_original || m.title_native || m.slug;
}
export const titles = (m: any): string[] => unique<string>([m.title_ua, m.title_en, m.title_original, m.title_native, ...(m.synonyms ?? [])].map((name) => name?.trim()));
/** As on hikka.io, the original one if it says something new. */
export const otherTitle = (m: any, ctx: V.Context): string | undefined =>
  [m.title_original, m.title_en, m.title_ua].map((name) => name?.trim()).find((name) => name && name.toLowerCase() !== title(m, ctx).toLowerCase());
/** Of people, characters and genres. */
export const nameOf = (o: any, ctx: V.Context): string => (isEnglish(ctx) && o.name_en) || o.name_ua || o.name_en || o.name_native || o.name_ja || o.slug;
export const genres = (m: any, ctx: V.Context): string[] => (m.genres ?? []).map((g: any) => nameOf(g, ctx));
export const demographic = (m: any, ctx: V.Context): string | undefined => (m.genres ?? []).filter((g: any) => g.type === "demographic").map((g: any) => nameOf(g, ctx))[0];
export const typeOf = (m: any, ctx: V.Context): string => translated(m.media_type ?? "", ctx);
const kind = (m: any, ctx: V.Context): string => [typeOf(m, ctx), demographic(m, ctx)].filter(Boolean).join(" · ");
/** Below covers, as on hikka.io. */
export const when = (m: any, ctx: V.Context): string => [m.year, typeOf(m, ctx)].filter(Boolean).join(" · ");
export const status = (m: any, ctx: V.Context): string => (STATUSES.includes(m.status) ? t(m.status, ctx) : "");
/** One-shots and doujinshi can come from anywhere, which only the letters of their name tell. */
export const language = (m: any): "ko" | "zh" | "ja" => (m.media_type === "manhwa" || /[가-힣]/.test(m.title_native ?? "") ? "ko" : m.media_type === "manhua" ? "zh" : "ja");
/** What the app chooses the language of titles by. */
export const named = (m: any) => ({
  country: { ko: "KR", zh: "CN", ja: "JP" }[language(m)],
  titles: { english: m.title_en || undefined, romanized: m.title_original || undefined, original: m.title_native || undefined },
});
export const item = (m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: m.slug,
  title: title(m, ctx),
  originalTitle: otherTitle(m, ctx),
  otherTitles: titles(m).filter((name) => name !== title(m, ctx)),
  cover: m.image ?? undefined,
  subtitle: kind(m, ctx) || undefined,
  genres: genres(m, ctx),
  mature: isMature(m),
  kind: typeOf(m, ctx),
  status: PUBLICATION[m.status],
  score: m.score ? m.score.toFixed(2) : undefined,
  ...named(m),
  ...extra,
});

/** Hikka's Markdown, with spoilers and links to its own pages. */
export const text = (body: string): string =>
  unhtml(
    numeric(body)
      .replace(/​/g, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\(https?:[^)]*\)/g, "$1")
      .replace(/^:{3,}\s*spoiler[^\n]*\n([\s\S]*?)^:{3,}[ \t]*$/gm, (_, inside) => hidden(inside))
      .replace(/:spoiler\[((?:\\.|[^\]\\])*)\]/g, (_, inside) => hidden(inside))
      .replace(/\\\n/g, "\n")
      .replace(/^(\|\|)?#+[ \t]+/gm, (_, mark) => mark ?? ""),
  );

export const synopsis = (m: any, ctx: V.Context): string => text((isEnglish(ctx) && m.synopsis_en) || m.synopsis_ua || m.synopsis_en || "");

export function detailedItem(m: any, ctx: V.Context): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (m.score) stats.push({ icon: "star", value: m.score.toFixed(2) });
  if (m.scored_by) stats.push({ icon: "person", value: compact(m.scored_by) });
  if (m.chapters) stats.push({ icon: "book", value: String(m.chapters) });
  return item(m, ctx, {
    subtitle: [kind(m, ctx), m.year, status(m, ctx)].filter(Boolean).join(" · "),
    description: brief(synopsis(m, ctx)) || undefined,
    stats,
    tags: genres(m, ctx).slice(0, 4),
  });
}

/** Hikka only says by how many the ones for it are more. */
export const votes = (score?: number): Pick<V.Comment, "upvotes" | "downvotes"> => (score ? (score > 0 ? { upvotes: score } : { downvotes: -score }) : {});
const OPINIONS: Record<string, V.Comment["opinion"]> = { yes: "positive", maybe: "neutral", no: "negative" };
export const review = (r: any, ctx: V.Context, series?: V.SeriesItem): V.Comment => ({
  author: r.author?.username ?? t("someone", ctx),
  avatar: r.author?.avatar ?? undefined,
  opinion: OPINIONS[r.review.recommended],
  opinionText: r.review.recommended ? translated(r.review.recommended, ctx) : undefined,
  text: text(r.text),
  ...votes(r.vote_score),
  replies: r.total_replies || undefined,
  score: r.review.score ? `${r.review.score}/10` : undefined,
  createdAt: isoTime(r.created),
  series,
});

export const collection = (c: any, ctx: V.Context): V.Collection => ({
  title: c.title,
  author: c.author?.username ?? undefined,
  avatar: c.author?.avatar ?? undefined,
  text: brief(text(c.description ?? "")) || undefined,
  createdAt: isoTime(c.created),
  note: `${c.entries} ${counted(c.entries, "series", ctx)}`,
  stats: [...(c.vote_score > 0 ? [{ icon: "up" as const, value: String(c.vote_score) }] : []), ...(c.comments_count ? [{ icon: "chat" as const, value: String(c.comments_count) }] : [])],
  // Its writer says that the covers give something away.
  covers: c.spoiler ? [] : c.collection.map((e: any) => e.content).filter(allowed(ctx)).map((m: any) => m.image).filter(Boolean).slice(0, 5),
  mature: c.collection.some((e: any) => isMature(e.content ?? {})),
  action: { type: "openPage", page: { id: "collection", title: c.title, params: { id: c.reference } } },
});

/** Articles are trees of paragraphs, pictures and links. */
const words = (node: any): string => (Array.isArray(node) ? node.map(words).filter(Boolean).join(" ") : node.text ?? (node.children ?? []).map(words).join(""));
const picture = (nodes: any[]): string | undefined => {
  for (const n of nodes) {
    const found = n.type === "image" ? n.url : picture(n.children ?? []);
    if (found) return found;
  }
};
const CATEGORIES: Record<string, Text> = { news: "news", reviews: "articleReviews", original: "original", system: "system" };
export const article = (a: any, ctx: V.Context): V.Link => ({
  title: a.title,
  text: plain(words(a.preview)).slice(0, 200) || undefined,
  source: [CATEGORIES[a.category] && t(CATEGORIES[a.category]!, ctx), a.author?.username].filter(Boolean).join(" · "),
  image: picture(a.preview) ?? a.content?.image ?? undefined,
  createdAt: isoTime(a.created),
  action: { type: "openUrl", url: `${SITE}/articles/${a.slug}` },
});

export const open = (id: string, title: string, params?: Record<string, string>): V.Action => ({ type: "openPage", page: { id, title, params } });

/** Someone's series, which come in no useful order. */
export const byReaders = (found: any, ctx: V.Context): any[] => found.list.map((e: any) => e.manga).filter(allowed(ctx)).sort((a: any, b: any) => b.scored_by - a.scored_by);

export const genreChip = (g: any, ctx: V.Context): V.Chip => ({ text: nameOf(g, ctx), action: include("genres", g.slug) });

const LISTED = { reading: "reading", completed: "completed", planned: "planned", on_hold: "onHold", dropped: "dropped" } as const;
export const inLists = (m: any, ctx: V.Context) =>
  (["reading", "completed", "planned", "on_hold", "dropped"] as const).map((list) => ({ status: LISTED[list], title: t(list, ctx), count: (m.stats?.[list] ?? 0) as number })).filter((l) => l.count);
export const scores = (m: any) => scoreCounts((score) => m.stats?.[`score_${score}`]);
export const numbers = (m: any, about: "lists" | "scores", ctx: V.Context): V.Component =>
  about === "lists" ? { type: "numbers", layout: "stack", items: inLists(m, ctx).map((l) => ({ label: l.title, amount: l.count, accent: l.status })) } : { type: "numbers", layout: "columns", items: scores(m).map((s) => ({ label: s.label, amount: s.count })) };
