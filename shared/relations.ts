import type * as V from "../sdk/vendetta";

/** Without spaces, dashes and capitals, because every site writes them in its own way. */
const KINDS: Record<string, V.RelationKind> = {
  sequel: "sequel", prequel: "prequel",
  sidestory: "sideStory", expansion: "sideStory", spinoff: "spinOff",
  parent: "parent", parentstory: "parent", mainstory: "parent", full: "parent", main: "parent", fullstory: "parent", origin: "parent",
  alternative: "alternative", alternatestory: "alternative", alternateversion: "alternative", alternativestory: "alternative", alternativeversion: "alternative",
  alternativesetting: "alternative", reboot: "alternative", remake: "alternative", colored: "alternative", monochrome: "alternative", fullcolor: "alternative",
  adaptation: "adaptation", adaptedfrom: "adaptation", source: "adaptation", basedon: "adaptation",
};
/** What the app makes of the site's own word, such as "SIDE_STORY" or "Spin-Off". */
export const relationKind = (word?: string | null): V.RelationKind => KINDS[(word ?? "").toLowerCase().replace(/[^a-z]/g, "")] ?? "other";
