import type * as V from "../sdk/vendetta";

export const option = (id: string, title: string, group?: string): V.FilterOption => ({ id, title, group });

/** Wraps the chosen values of the search filters in typed getters. */
export function readFilters(values: Record<string, V.FilterValue>) {
  const getValue = <T extends V.FilterValue["type"]>(id: string, type: T) =>
    (values[id]?.type === type ? (values[id] as Extract<V.FilterValue, { type: T }>) : undefined);
  const nonEmpty = (items?: string[]) => (items?.length ? items : undefined);
  return {
    text: (id: string) => getValue(id, "text")?.value.trim() || undefined,
    select: (id: string) => getValue(id, "select")?.value || undefined,
    include: (id: string) => nonEmpty(getValue(id, "multiSelect")?.include),
    exclude: (id: string) => nonEmpty(getValue(id, "multiSelect")?.exclude),
    toggle: (id: string) => getValue(id, "toggle")?.value || undefined,
    min: (id: string) => getValue(id, "range")?.min ?? undefined,
    max: (id: string) => getValue(id, "range")?.max ?? undefined,
  };
}

/** Creates the action that opens the search with the given filters. */
export const openSearch = (filters: Record<string, V.FilterValue>): V.Action => ({ type: "openSearch", filters });
export const openSearchIncluding = (id: string, value: string): V.Action => openSearch({ [id]: { type: "multiSelect", include: [value] } });
