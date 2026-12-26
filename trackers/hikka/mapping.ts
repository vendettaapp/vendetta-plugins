import type * as V from "../../sdk/vendetta";
import { openSearchIncluding } from "../../shared/filters";
import { formatCompact, scoreCounts } from "../../shared/numbers";
import { toExcerpt, markAsSpoiler, decodeNumericEntities, toPlainText, htmlToMarkdown, unique } from "../../shared/text";
import { toIsoTime } from "../../shared/time";
import { isEnglish } from "../../shared/translations";
import { PUBLICATION, SITE, STATUSES, isAllowed, isMature } from "./api";
import { type TextKey, nounForNumber, translate, translateIfKnown } from "./texts";

/** The title in the chosen language, or the first available of Ukrainian, English and original, like on hikka.io. */
export function displayTitle(m: any, ctx: V.Context): string {
  const first = { en: m.title_en, original: m.title_original }[String(ctx.settings.own.titles)];
  return first || m.title_ua || m.title_en || m.title_original || m.title_native || m.slug;
}
export const allTitles = (m: any): string[] =>
  unique<string>([m.title_ua, m.title_en, m.title_original, m.title_native, ...(m.synonyms ?? [])].map((name) => name?.trim()));
/** The original title, unless it is the same as the shown one. */
export const otherTitle = (m: any, ctx: V.Context): string | undefined =>
  [m.title_original, m.title_en, m.title_ua].map((name) => name?.trim()).find((name) => name && name.toLowerCase() !== displayTitle(m, ctx).toLowerCase());
/** The name of a person, a character or a genre. */
export const displayName = (o: any, ctx: V.Context): string => (isEnglish(ctx) && o.name_en) || o.name_ua || o.name_en || o.name_native || o.name_ja || o.slug;
export const genreNames = (m: any, ctx: V.Context): string[] => (m.genres ?? []).map((g: any) => displayName(g, ctx));
export const demographicName = (m: any, ctx: V.Context): string | undefined =>
  (m.genres ?? []).filter((g: any) => g.type === "demographic").map((g: any) => displayName(g, ctx))[0];
export const typeName = (m: any, ctx: V.Context): string => translateIfKnown(m.media_type ?? "", ctx);
const typeLabel = (m: any, ctx: V.Context): string => [typeName(m, ctx), demographicName(m, ctx)].filter(Boolean).join(" · ");
/** The line that hikka.io shows below covers. */
export const yearAndType = (m: any, ctx: V.Context): string => [m.year, typeName(m, ctx)].filter(Boolean).join(" · ");
export const statusName = (m: any, ctx: V.Context): string => (STATUSES.includes(m.status) ? translate(m.status, ctx) : "");
/** The language code of the original. One-shots and doujinshi can come from any country, so their title decides. */
export const originalLanguage = (m: any): "ko" | "zh" | "ja" =>
  (m.media_type === "manhwa" || /[가-힣]/.test(m.title_native ?? "") ? "ko" : m.media_type === "manhua" ? "zh" : "ja");
/** The titles by language and the country, from which the app picks the title to show. */
export const titleFields = (m: any) => ({
  country: { ko: "KR", zh: "CN", ja: "JP" }[originalLanguage(m)],
  titles: { english: m.title_en || undefined, romanized: m.title_original || undefined, original: m.title_native || undefined },
});
export const toSeriesItem = (m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem => ({
  id: m.slug,
  title: displayTitle(m, ctx),
  originalTitle: otherTitle(m, ctx),
  otherTitles: allTitles(m).filter((name) => name !== displayTitle(m, ctx)),
  cover: m.image ?? undefined,
  subtitle: typeLabel(m, ctx) || undefined,
  genres: genreNames(m, ctx),
  mature: isMature(m),
  kind: typeName(m, ctx),
  status: PUBLICATION[m.status],
  score: m.score ? m.score.toFixed(2) : undefined,
  ...titleFields(m),
  ...extra,
});

/** Converts Hikka's Markdown dialect, which has spoilers and links to Hikka's own pages. */
export const toMarkdown = (body: string): string =>
  htmlToMarkdown(
    decodeNumericEntities(body)
      .replace(/​/g, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\(https?:[^)]*\)/g, "$1")
      .replace(/^:{3,}\s*spoiler[^\n]*\n([\s\S]*?)^:{3,}[ \t]*$/gm, (_, content) => markAsSpoiler(content))
      .replace(/:spoiler\[((?:\\.|[^\]\\])*)\]/g, (_, content) => markAsSpoiler(content))
      .replace(/\\\n/g, "\n")
      .replace(/^(\|\|)?#+[ \t]+/gm, (_, spoilerStart) => spoilerStart ?? ""),
  );

export const synopsis = (m: any, ctx: V.Context): string => toMarkdown((isEnglish(ctx) && m.synopsis_en) || m.synopsis_ua || m.synopsis_en || "");

export function toDetailedItem(m: any, ctx: V.Context): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (m.score) stats.push({ icon: "star", value: m.score.toFixed(2) });
  if (m.scored_by) stats.push({ icon: "person", value: formatCompact(m.scored_by) });
  if (m.chapters) stats.push({ icon: "book", value: String(m.chapters) });
  return toSeriesItem(m, ctx, {
    subtitle: [typeLabel(m, ctx), m.year, statusName(m, ctx)].filter(Boolean).join(" · "),
    description: toExcerpt(synopsis(m, ctx)) || undefined,
    stats,
    tags: genreNames(m, ctx).slice(0, 4),
  });
}

/** Hikka only returns upvotes minus downvotes. */
export const toVotes = (score?: number): Pick<V.Comment, "upvotes" | "downvotes"> => (score ? (score > 0 ? { upvotes: score } : { downvotes: -score }) : {});
const OPINIONS: Record<string, V.Comment["opinion"]> = { yes: "positive", maybe: "neutral", no: "negative" };
export const toReview = (review: any, ctx: V.Context, series?: V.SeriesItem): V.Comment => ({
  author: review.author?.username ?? translate("someone", ctx),
  avatar: review.author?.avatar ?? undefined,
  opinion: OPINIONS[review.review.recommended],
  opinionText: review.review.recommended ? translateIfKnown(review.review.recommended, ctx) : undefined,
  text: toMarkdown(review.text),
  ...toVotes(review.vote_score),
  replies: review.total_replies || undefined,
  score: review.review.score ? `${review.review.score}/10` : undefined,
  createdAt: toIsoTime(review.created),
  series,
});

export const toCollection = (collection: any, ctx: V.Context): V.Collection => ({
  title: collection.title,
  author: collection.author?.username ?? undefined,
  avatar: collection.author?.avatar ?? undefined,
  text: toExcerpt(toMarkdown(collection.description ?? "")) || undefined,
  createdAt: toIsoTime(collection.created),
  note: `${collection.entries} ${nounForNumber(collection.entries, "series", ctx)}`,
  stats: [
    ...(collection.vote_score > 0 ? [{ icon: "up" as const, value: String(collection.vote_score) }] : []),
    ...(collection.comments_count ? [{ icon: "chat" as const, value: String(collection.comments_count) }] : []),
  ],
  // `spoiler` means that the covers are spoilers.
  covers: collection.spoiler
    ? []
    : collection.collection.map((e: any) => e.content).filter(isAllowed(ctx)).map((m: any) => m.image).filter(Boolean).slice(0, 5),
  mature: collection.collection.some((e: any) => isMature(e.content ?? {})),
  action: { type: "openPage", page: { id: "collection", title: collection.title, params: { id: collection.reference } } },
});

/** The text of an article, which is a tree of paragraphs, pictures and links. */
const textOfNodes = (node: any): string =>
  (Array.isArray(node) ? node.map(textOfNodes).filter(Boolean).join(" ") : node.text ?? (node.children ?? []).map(textOfNodes).join(""));
const findImage = (nodes: any[]): string | undefined => {
  for (const n of nodes) {
    const found = n.type === "image" ? n.url : findImage(n.children ?? []);
    if (found) return found;
  }
};
const CATEGORIES: Record<string, TextKey> = { news: "news", reviews: "articleReviews", original: "original", system: "system" };
export const toArticleLink = (article: any, ctx: V.Context): V.Link => ({
  title: article.title,
  text: toPlainText(textOfNodes(article.preview)).slice(0, 200) || undefined,
  source: [CATEGORIES[article.category] && translate(CATEGORIES[article.category]!, ctx), article.author?.username].filter(Boolean).join(" · "),
  image: findImage(article.preview) ?? article.content?.image ?? undefined,
  createdAt: toIsoTime(article.created),
  action: { type: "openUrl", url: `${SITE}/articles/${article.slug}` },
});

export const openPage = (id: string, title: string, params?: Record<string, string>): V.Action => ({ type: "openPage", page: { id, title, params } });

/** The series of a person, most read first. The API returns them unsorted. */
export const sortByReaders = (response: any, ctx: V.Context): any[] =>
  response.list.map((e: any) => e.manga).filter(isAllowed(ctx)).sort((a: any, b: any) => b.scored_by - a.scored_by);

export const toGenreChip = (g: any, ctx: V.Context): V.Chip => ({ text: displayName(g, ctx), action: openSearchIncluding("genres", g.slug) });

const LIST_STATUSES = { reading: "reading", completed: "completed", planned: "planned", on_hold: "onHold", dropped: "dropped" } as const;
export const toListCounts = (m: any, ctx: V.Context) =>
  (["reading", "completed", "planned", "on_hold", "dropped"] as const).map((list) => ({
    status: LIST_STATUSES[list], title: translate(list, ctx), count: (m.stats?.[list] ?? 0) as number,
  })).filter((l) => l.count);
export const toScoreCounts = (m: any) => scoreCounts((score) => m.stats?.[`score_${score}`]);
export const toNumbers = (m: any, shown: "lists" | "scores", ctx: V.Context): V.Component =>
  shown === "lists"
    ? { type: "numbers", layout: "stack", items: toListCounts(m, ctx).map((l) => ({ label: l.title, amount: l.count, accent: l.status })) }
    : { type: "numbers", layout: "columns", items: toScoreCounts(m).map((s) => ({ label: s.label, amount: s.count })) };
