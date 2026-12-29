import type * as V from "../sdk/vendetta";

/** A GraphQL enum value, which is written without quotes. */
export interface EnumValue { name: string }
/** Returns undefined for anything that isn't a single name: the value comes from a filter and could contain a query. */
export const enumValue = (value?: string): EnumValue | undefined => (value && /^[A-Za-z_]\w*$/.test(value) ? { name: value } : undefined);
export const enumValues = (values?: readonly string[]): EnumValue[] | undefined => {
  const list = (values ?? []).map(enumValue).filter((n) => n !== undefined);
  return list.length ? list : undefined;
};

type Value = string | number | boolean | EnumValue | readonly Value[];
const isList = (value: Value): value is readonly Value[] => Array.isArray(value);
const formatValue = (value: Value): string =>
  (isList(value) ? `[${value.map(formatValue).join(",")}]` : typeof value === "object" ? value.name : JSON.stringify(value));
/** Formats arguments that are inserted into a query as text instead of being passed as variables. Undefined values are left out. */
export const formatArguments = (values: Record<string, Value | undefined>): string =>
  Object.entries(values).flatMap(([key, value]) => (value === undefined ? [] : [`${key}:${formatValue(value)}`])).join(",");

/** Sends a query. `siteName` is used in error messages. */
export async function sendQuery(
  siteName: string, url: string, query: string, variables: Record<string, unknown> | undefined, ctx: V.Context, canWait = false,
): Promise<any> {
  const { data, errors } = await ctx.http.json(url, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ query, variables }), canWait,
  });
  if (!data) throw new Error(`${siteName}: ${errors?.[0]?.message ?? "no answer"}`);
  return data;
}
