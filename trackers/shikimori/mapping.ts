import type * as V from "../../sdk/vendetta";
import { HIDDEN, brief, hidden, unique } from "../../shared/text";
import { isEnglish } from "../../shared/words";
import { PUBLICATION, isComic } from "./api";
import { type Word, say } from "./texts";

/** Like the site, falls back to the romanised name, which every series has. */
export const title = (m: any, ctx: V.Context): string => {
  const wanted = ctx.settings.own?.titles;
  return (wanted === "english" ? m.english : wanted === "original" ? m.japanese : m.russian)?.trim() || m.name || say(ctx)("untitled");
};
export const names = (m: any): string[] => unique<string>([m.name, m.russian, m.english, m.japanese, m.licenseNameRu, ...(m.synonyms ?? [])].map((n) => n?.trim()));
/** People, genres and characters. */
export const named = (o: any, ctx: V.Context): string => (isEnglish(ctx) ? o.name : o.russian?.trim() || o.name).replace(/\s+/g, " ");
/** Beside the title, unless it is the title. */
export const original = (m: any, ctx: V.Context): string | undefined => [m.name, m.english, m.japanese].map((n) => n?.trim()).find((n) => n && n !== title(m, ctx));
export const kind = (m: any, ctx: V.Context) => (isComic(m) ? say(ctx)(`kind_${m.kind}` as Word) : undefined);
export const status = (m: any, ctx: V.Context) => (PUBLICATION[m.status] ? say(ctx)(`status_${m.status}` as Word) : undefined);
export const cover = (m: any): string | undefined => m.poster?.main2xUrl ?? undefined;
const demographic = (m: any) => (m.genres ?? []).find((g: any) => g.kind === "demographic");

const COUNTRIES: Record<string, string> = { manga: "JP", one_shot: "JP", doujin: "JP", manhwa: "KR", manhua: "CN" };
/** What the app chooses the language of titles by. */
export const spelled = (m: any) => ({
  country: COUNTRIES[m.kind], titles: { english: m.english?.trim() || undefined, romanized: m.name?.trim() || undefined, original: m.japanese?.trim() || undefined },
});
export function item(m: any, ctx: V.Context, extra: Partial<V.SeriesItem> = {}): V.SeriesItem {
  const shown = title(m, ctx);
  return {
    id: String(m.id), title: shown, originalTitle: original(m, ctx), otherTitles: names(m).filter((n) => n !== shown), cover: cover(m), kind: kind(m, ctx), status: PUBLICATION[m.status],
    subtitle: [kind(m, ctx), demographic(m) && named(demographic(m), ctx)].filter(Boolean).join(" · "),
    score: m.score ? String(m.score) : undefined, genres: (m.genres ?? []).map((g: any) => named(g, ctx)), mature: !!m.isCensored, ...spelled(m), ...extra,
  };
}

export function detailedItem(m: any, ctx: V.Context): V.SeriesItem {
  const stats: V.Stat[] = [];
  if (m.score) stats.push({ icon: "star", value: String(m.score) });
  if (m.chapters) stats.push({ icon: "book", value: String(m.chapters) });
  return item(m, ctx, {
    subtitle: [kind(m, ctx), m.airedOn?.year, status(m, ctx)].filter(Boolean).join(" · "),
    description: m.description ? brief(bbcode(m.description)) : undefined,
    stats, tags: (m.genres ?? []).slice(0, 4).map((g: any) => named(g, ctx)),
  });
}

/** The innermost first, as they can stand in each other. One that never ends goes on to the end. */
function spoilers(text: string): string {
  const inside = /\[spoiler[^\]]*\]((?:(?!\[spoiler).)*?)\[\/spoiler\]/gs;
  let [before, after] = ["", text];
  while (after !== before) [before, after] = [after, after.replace(inside, (_, inner) => hidden(inner))];
  return after.replace(/\[spoiler[^\]]*\](.*)$/s, (_, inner) => hidden(inner));
}
/** The site's own markup, without pictures and with spoilers hidden. */
export const bbcode = (text: string): string =>
  spoilers(text.replace(/\r/g, ""))
    // Who is answered, and by whom.
    .replace(/^>\?.*$\n?/gm, "")
    .replace(/\[(?:replies|comment|topic|message)=[^\]]*\](?!.*?\[\/(?:comment|topic|message)\]),?[ \t]*/g, "")
    .replace(/\[quote[^\]]*\]((?:(?!\[quote).)*?)\[\/quote\]\s*/gs, (_, said) => (said.trim() ? `\n${said.trim().replace(/^/gm, "> ")}\n\n` : ""))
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
    // Pictures may have been all there was in one.
    .replace(HIDDEN, (_, inner) => hidden(inner))
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
