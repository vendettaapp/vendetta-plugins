const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
/** Letters that are written as their number, such as "&#39;" and "&#x27;". Numbers that no letter has stay as they are. */
export const numeric = (text: string): string =>
  text.replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi, (all, hex, decimal) => {
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : all;
  });
/** Turns the little HTML that sites use in descriptions into text with Markdown emphasis. */
export const unhtml = (text: string): string =>
  text
    .replace(/\r/g, "")
    // Some write a tag and a line break after it.
    .replace(/<br\s*\/?>\n?/gi, "\n")
    .replace(/<\/p>\s*/gi, "\n\n")
    .replace(/<(i|em)>([^<]*\S)(\s*)<\/\1>/gi, "*$2*$3")
    .replace(/<(b|strong)>([^<]*\S)(\s*)<\/\1>/gi, "**$2**$3")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (all, name) => (Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : numeric(all)))
    // Some write Markdown, with a backslash before what isn't meant as such.
    .replace(/\\([!-\/:-@[-`{-~])/g, (all, mark) => ("*_`".includes(mark) ? all : mark))
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** One paragraph without any formatting, for lists. */
export const plain = (text: string): string =>
  unhtml(text).replace(/\\(?=[*_`])/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_~]{1,3}(?=\S)|(?<=\S)[*_~]{1,3}/g, "").replace(/\s+/g, " ").trim();

/** Paragraphs that start with ">!" as the app hides them: between "||". */
export const hideSpoilers = (text: string): string =>
  text.replace(/^>! ?(.*(?:\n>.*)*)/gm, (_, inside: string) => `||${inside.replace(/^> ?/gm, "").trim()}||`);
/** Hides what gives something away, until it is tapped. */
export const hidden = (text: string): string => {
  const inside = text.replace(/\|\|/g, "").trim();
  return inside && `||${inside}||`;
};
/** What is hidden in a text. */
export const HIDDEN = /\|\|(.*?)\|\|/gs;
/** The start of a text, for lists. Cutting through something hidden would show it, so that is left out. */
export const brief = (text: string, length = 240): string => plain(text.replace(HIDDEN, "…")).slice(0, length);

export const unique = <T>(list: readonly (T | null | undefined | "" | false)[]): T[] => [...new Set(list.filter(Boolean) as T[])];
