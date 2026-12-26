import type * as V from "../../sdk/vendetta";
import { chosen, option } from "../../shared/filters";
import { DETAILS, STATUSES, TYPES, find, ranking } from "./api";
import { detailedItem } from "./mapping";

const PER_PAGE = 50;
/** What the site has a ranking of its own for. */
export const RANKINGS: Record<string, string> = { manga: "manga", manhwa: "manhwa", manhua: "manhua", one_shot: "oneshots", doujinshi: "doujin" };

export function filters(): V.Filter[] {
  return [
    { type: "note", text: "MyAnimeList only searches by name. The rest is picked from what it finds." },
    { type: "select", id: "sort", title: "Without a name", options: [option("", "Most popular"), option("rated", "Highest rated"), option("favorite", "Most favorited")] },
    { type: "select", id: "type", title: "Type", options: [option("", "Any"), ...Object.entries(TYPES).map(([id, title]) => option(id, title))] },
    { type: "select", id: "status", title: "Status", options: [option("", "Any"), ...Object.entries(STATUSES).map(([id, title]) => option(id, title))] },
  ];
}

export async function query(text: string, values: Record<string, V.FilterValue>, cursor: string | null, ctx: V.Context): Promise<V.SearchResults> {
  const f = chosen(values);
  const [type, status, sort] = [f.choice("type"), f.choice("status"), f.choice("sort")];
  const list = sort === "rated" ? (type && RANKINGS[type]) || "all" : sort ?? "bypopularity";
  const fits = (m: any) => (!type || m.media_type === type) && (!status || m.status === status);
  // A page of it can have nothing that fits. A few more are looked through before giving up for now.
  let offset = Number(cursor ?? 0);
  for (let tries = 1; ; tries++) {
    const { items, more } = text.trim() ? await find(text, offset, PER_PAGE, ctx) : await ranking(list, offset, PER_PAGE, ctx, DETAILS);
    offset += PER_PAGE;
    const fitting = items.filter(fits);
    if (fitting.length || !more || tries === 4) return { items: fitting.map(detailedItem), cursor: more ? String(offset) : null };
  }
}
