import type * as V from "../sdk/vendetta";

/** What GraphQL writes without quotes, such as what to sort by. */
export interface Name { name: string }
/** Nothing for anything but one name: it comes from a filter, and could be a query of its own. */
export const name = (value?: string): Name | undefined => (value && /^[A-Za-z_]\w*$/.test(value) ? { name: value } : undefined);
export const names = (values?: readonly string[]): Name[] | undefined => {
  const list = (values ?? []).map(name).filter((n) => n !== undefined);
  return list.length ? list : undefined;
};

type Value = string | number | boolean | Name | readonly Value[];
const isList = (value: Value): value is readonly Value[] => Array.isArray(value);
const write = (value: Value): string => (isList(value) ? `[${value.map(write).join(",")}]` : typeof value === "object" ? value.name : JSON.stringify(value));
/** Arguments written into a query, for those with several parts that variables would have to be declared for. What is undefined is left out. */
export const args = (values: Record<string, Value | undefined>): string =>
  Object.entries(values).flatMap(([key, value]) => (value === undefined ? [] : [`${key}:${write(value)}`])).join(",");

/** `site` is for what went wrong. The app doesn't keep answers to POST by itself. */
export async function send(site: string, url: string, query: string, variables: Record<string, unknown> | undefined, ctx: V.Context): Promise<any> {
  const { data, errors } = await ctx.http.json(url, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ query, variables }),
  });
  if (!data) throw new Error(`${site}: ${errors?.[0]?.message ?? "no answer"}`);
  return data;
}
