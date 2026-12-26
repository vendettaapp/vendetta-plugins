import type * as V from "../sdk/vendetta";

/** Relation kinds by normalized name (lower case, letters only), because every site writes them differently. */
const RELATION_KINDS: Record<string, V.RelationKind> = {
  sequel: "sequel", prequel: "prequel",
  sidestory: "sideStory", expansion: "sideStory", spinoff: "spinOff",
  parent: "parent", parentstory: "parent", mainstory: "parent", full: "parent", main: "parent", fullstory: "parent", origin: "parent",
  alternative: "alternative", alternatestory: "alternative", alternateversion: "alternative", alternativestory: "alternative", alternativeversion: "alternative",
  alternativesetting: "alternative", reboot: "alternative", remake: "alternative", colored: "alternative", monochrome: "alternative", fullcolor: "alternative",
  adaptation: "adaptation", adaptedfrom: "adaptation", source: "adaptation", basedon: "adaptation",
};
/** Converts a site's relation name, such as "SIDE_STORY" or "Spin-Off", to a relation kind of the app. */
export const toRelationKind = (name?: string | null): V.RelationKind => RELATION_KINDS[(name ?? "").toLowerCase().replace(/[^a-z]/g, "")] ?? "other";
