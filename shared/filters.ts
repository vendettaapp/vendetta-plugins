import type * as V from "../sdk/vendetta";

export const option = (id: string, title: string, group?: string): V.FilterOption => ({ id, title, group });

/** Reads what was chosen in the search filters. */
export function chosen(values: Record<string, V.FilterValue>) {
  const of = <T extends V.FilterValue["type"]>(id: string, type: T) => (values[id]?.type === type ? (values[id] as Extract<V.FilterValue, { type: T }>) : undefined);
  const list = (items?: string[]) => (items?.length ? items : undefined);
  return {
    text: (id: string) => of(id, "text")?.value.trim() || undefined,
    choice: (id: string) => of(id, "select")?.value || undefined,
    include: (id: string) => list(of(id, "multiSelect")?.include),
    exclude: (id: string) => list(of(id, "multiSelect")?.exclude),
    on: (id: string) => of(id, "toggle")?.value || undefined,
    min: (id: string) => of(id, "range")?.min ?? undefined,
    max: (id: string) => of(id, "range")?.max ?? undefined,
  };
}

/** Opens the search with these filters. */
export const search = (filters: Record<string, V.FilterValue>): V.Action => ({ type: "openSearch", filters });
export const include = (id: string, value: string): V.Action => search({ [id]: { type: "multiSelect", include: [value] } });
