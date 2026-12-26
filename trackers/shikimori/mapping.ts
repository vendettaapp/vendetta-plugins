import type * as V from "../../sdk/vendetta";
import { SPOILER, toExcerpt, markAsSpoiler, unique } from "../../shared/text";
import { isEnglish } from "../../shared/translations";
import { PUBLICATION, isComic } from "./api";
import { type TextKey, translator } from "./texts";

/** The title in the chosen language, or the romanized one, which every series has. */
export const displayTitle = (m: any, ctx: V.Context): string => {
  const titleSetting = ctx.settings.own?.titles;
  return (titleSetting === "english" ? m.english : titleSetting === "original" ? m.japanese : m.russian)?.trim() || m.name || translator(ctx)("untitled");
};
export const allTitles = (m: any): string[] =>
  unique<string>([m.name, m.russian, m.english, m.japanese, m.licenseNameRu, ...(m.synonyms ?? [])].map((n) => n?.trim()));
/** The name of a person, a genre or a character in the chosen language. */
export const localName = (record: any, ctx: V.Context): string => (isEnglish(ctx) ? record.name : record.russian?.trim() || record.name).replace(/\s+/g, " ");
/** A second title, unless it is the same as the shown one. */
export const originalTitle = (m: any, ctx: V.Context): string | undefined =>
  [m.name, m.english, m.japanese].map((n) => n?.trim()).find((n) => n && n !== displayTitle(m, ctx));
export const typeName = (m: any, ctx: V.Context) => (isComic(m) ? translator(ctx)(`kind_${m.kind}` as TextKey) : undefined);
export const statusName = (m: any, ctx: V.Context) => (PUBLICATION[m.status] ? translator(ctx)(`status_${m.status}` as TextKey) : undefined);
export const coverUrl = (m: any): string | undefined => m.poster?.main2xUrl ?? undefined;
const demographicGenre = (m: any) => (m.genres ?? []).find((g: any) => g.kind === "demographic");

const COUNTRIES: Record<string, string> = { manga: "JP", one_shot: "JP", doujin: "JP", manhwa: "KR", manhua: "CN" };
/** The titles by language and the country, from which the app picks the title to show. */
export const titleFields = (m: any) => ({
  country: COUNTRIES[m.kind], titles: {
    english: m.english?.trim() || undefined, romanized: m.name?.trim() || undefined, original: m.japanese?.trim() || undefined,
  },
});
export function toSeriesItem(m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  const title = displayTitle(m, ctx);
  return {
    id: String(m.id), title, originalTitle: originalTitle(m, ctx), otherTitles: allTitles(m).filter((n) => n !== title), cover: coverUrl(m), kind: typeName(m, ctx), status: PUBLICATION[m.status],
    subtitle: [typeName(m, ctx), demographicGenre(m) && localName(demographicGenre(m), ctx)].filter(Boolean).join(" · "),
    score: m.score ? String(m.score) : undefined, genres: (m.genres ?? []).map((g: any) => localName(g, ctx)), mature: !!m.isCensored, ...titleFields(m), ...extra,
  };
}

export function toDetailedItem(m: any, ctx: V.Context): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (m.score) stats.push({ icon: "star", value: String(m.score) });
  if (m.chapters) stats.push({ icon: "book", value: String(m.chapters) });
  return toSeriesItem(m, ctx, {
    subtitle: [typeName(m, ctx), m.airedOn?.year, statusName(m, ctx)].filter(Boolean).join(" · "),
    description: m.description ? toExcerpt(bbcodeToMarkdown(m.description)) : undefined,
    stats, tags: (m.genres ?? []).slice(0, 4).map((g: any) => localName(g, ctx)),
  });
}

/** Converts spoiler tags, starting with the innermost. A tag without an end hides the rest of the text. */
function convertSpoilers(text: string): string {
  const SPOILER_TAG = /\[spoiler[^\]]*\]((?:(?!\[spoiler).)*?)\[\/spoiler\]/gs;
  let [previous, current] = ["", text];
  while (current !== previous) [previous, current] = [current, current.replace(SPOILER_TAG, (_, content) => markAsSpoiler(content))];
  return current.replace(/\[spoiler[^\]]*\](.*)$/s, (_, content) => markAsSpoiler(content));
}
/** Converts the site's BBCode to Markdown. Images are removed. */
export const bbcodeToMarkdown = (text: string): string =>
  convertSpoilers(text.replace(/\r/g, ""))
    // Reply markers, which contain the ids of comments and users
    .replace(/^>\?.*$\n?/gm, "")
    .replace(/\[(?:replies|comment|topic|message)=[^\]]*\](?!.*?\[\/(?:comment|topic|message)\]),?[ \t]*/g, "")
    .replace(/\[quote[^\]]*\]((?:(?!\[quote).)*?)\[\/quote\]\s*/gs, (_, quote) => (quote.trim() ? `\n${quote.trim().replace(/^/gm, "> ")}\n\n` : ""))
    .replace(/\[(?:img|video)[^\]]*\].*?\[\/(?:img|video)\]|\[(?:image|poster|wall_image|video|entry)=[^\]]*\]|!\[[^\]]*\]\([^)]*\)/gs, "")
    .replace(/\[(manga|anime|ranobe|character|person|url)=[^\]]*\](.*?)\[\/\1\]/gs, "$2")
    .replace(/\[(?:manga|anime|ranobe|character|person)=\d+[ -]([^\]]+)\]/g, "$1")
    .replace(/\[b\]\s*([^[\n]*?\S)\s*\[\/b\]/g, "**$1**")
    .replace(/\[i\]\s*([^[\n]*?\S)\s*\[\/i\]/g, "*$1*")
    .replace(/\[\*\]\s*/g, "• ")
    .replace(/\[br\]/g, "\n")
    .replace(/\[\/?[a-z_]+\d?(?:[=; ][^\]]*)?\]/g, "")
    .replace(/:[a-zA-Z][\w-]{1,20}:/g, "")
    .replace(/^#+[ \t]*/gm, "")
    // A spoiler may have contained only images, which are removed above.
    .replace(SPOILER, (_, content) => markAsSpoiler(content))
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
