const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”",
};
/** Decodes numeric entities such as "&#39;" and "&#x27;". Invalid code points are left unchanged. */
export const decodeNumericEntities = (text: string): string =>
  text.replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi, (match, hex, decimal) => {
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match;
  });
/** Converts the simple HTML that sites use in descriptions to Markdown. */
export const htmlToMarkdown = (text: string): string =>
  text
    .replace(/\r/g, "")
    // Some descriptions have a line break after the tag as well.
    .replace(/<br\s*\/?>\n?/gi, "\n")
    .replace(/<\/p>\s*/gi, "\n\n")
    .replace(/<(i|em)>([^<]*\S)(\s*)<\/\1>/gi, "*$2*$3")
    .replace(/<(b|strong)>([^<]*\S)(\s*)<\/\1>/gi, "**$2**$3")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (match, name) => (Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : decodeNumericEntities(match)))
    // Some descriptions are written in Markdown and escape characters with a backslash.
    .replace(/\\([!-\/:-@[-`{-~])/g, (match, character) => ("*_`".includes(character) ? match : character))
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Removes all formatting and line breaks, for descriptions in lists. */
export const toPlainText = (text: string): string =>
  htmlToMarkdown(text).replace(/\\(?=[*_`])/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_~]{1,3}(?=\S)|(?<=\S)[*_~]{1,3}/g, "").replace(/\s+/g, " ").trim();

/** Converts paragraphs that start with ">!" to the app's spoiler syntax `||…||`. */
export const convertSpoilerQuotes = (text: string): string =>
  text.replace(/^>! ?(.*(?:\n>.*)*)/gm, (_, content: string) => `||${content.replace(/^> ?/gm, "").trim()}||`);
/** Hides text until the user taps it. */
export const markAsSpoiler = (text: string): string => {
  const content = text.replace(/\|\|/g, "").trim();
  return content && `||${content}||`;
};
/** Matches a spoiler and captures its content. */
export const SPOILER = /\|\|(.*?)\|\|/gs;
/** The beginning of a text, for lists. It ends with a sentence if possible, otherwise after a word. Spoilers are removed first, because a
 *  cut-off spoiler would be visible. */
export function toExcerpt(text: string, length = 240): string {
  const plain = toPlainText(text.replace(SPOILER, "…"));
  if (plain.length <= length) return plain;
  // One more character shows whether the last word is complete. A period after one or two letters is usually an abbreviation or an initial.
  const beginning = plain.slice(0, length + 1);
  const sentences = beginning.match(/^.*(?:[\p{L}\p{N}]{3}[.!?…]+["”’)]*(?= )|[。！？]+[」』）]*)/su)?.[0];
  if (sentences && sentences.length >= length / 2 && sentences.length <= length) return sentences;
  // Some languages have no spaces. The text is then cut between any two characters.
  const end = beginning.lastIndexOf(" ");
  return `${plain.slice(0, end > length / 3 ? end : length - 1).replace(/[\s,.;:…、。\ud800-\udbff]+$/, "")}…`;
}

export const unique = <T>(list: readonly (T | null | undefined | "" | false)[]): T[] => [...new Set(list.filter(Boolean) as T[])];
