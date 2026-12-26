import type * as V from "../../sdk/vendetta";
import { unique } from "../../shared/text";
import { DAY, HOUR, isoDay } from "../../shared/time";
import { isEnglish } from "../../shared/words";
import { API, GENRES, PAGE, REGIONS, type Wanted, details, find, gather, get, more, ranking } from "./api";
import { allowed, day, genreSearch, isVolume, item, kind, readers, region, row } from "./mapping";
import { belongs, everyRelation } from "./series";
import { type Word, isWord, say } from "./texts";

/** Lists with a page of their own. */
const LISTS: Record<string, { word: Word; optional?: boolean; hasTypes?: boolean; hasPeriods?: boolean; wanted: (days: string) => Wanted }> = {
  rated: { word: "rated", hasTypes: true, wanted: () => ({ sort: "rank" }) },
  popular: { word: "popular", hasTypes: true, wanted: () => ({ sort: "heat" }) },
  newcomers: { word: "newcomers", hasTypes: true, hasPeriods: true, wanted: (days) => ({ sort: "heat", filter: { air_date: [`>=${isoDay(Number(days))}`, `<=${isoDay()}`] } }) },
  manhwa: { word: "manhwa", optional: true, wanted: () => ({ sort: "heat", meta: ["韩国"] }) },
  manhua: { word: "manhua", optional: true, wanted: () => ({ sort: "heat", meta: ["中国"] }) },
  upcoming: { word: "upcoming", optional: true, hasTypes: true, wanted: () => ({ sort: "heat", filter: { air_date: [`>${isoDay()}`] } }) },
  volumesOnly: { word: "volumesOnly", optional: true, hasTypes: true, wanted: () => ({ sort: "rank", meta: ["单行本"] }) },
};
/** How many the ranking on home has. */
const BEST = 5;
const periods = (ctx: V.Context): V.Selector => ({ id: "days", options: (["180", "90", "365"] as const).map((n) => ({ id: n, title: say(ctx)(`days${n}`) })) });
const types = (ctx: V.Context): V.Selector => ({
  id: "type", style: "menu", options: [{ id: "", title: say(ctx)("allTypes") }, ...Object.values(REGIONS).map((r) => ({ id: r, title: say(ctx)(r) }))],
});

function listSection(id: string, ctx: V.Context): V.Section {
  const list = LISTS[id]!;
  const title = say(ctx)(list.word);
  return {
    id, title, optional: list.optional, placeholder: id === "rated" ? "ranking" : "rail", selectors: list.hasPeriods ? [periods(ctx)] : undefined,
    seeAll: { type: "openPage", page: { id: "list", title, params: { list: id } } },
  };
}

export function page(ref: V.PageRef, ctx: V.Context): V.Page {
  const t = say(ctx);
  switch (ref.id) {
    case "home":
      return {
        title: "Bangumi 番组计划",
        sections: [
          { id: "history", title: t("history"), component: { type: "series", library: "history" } },
          ...["rated", "popular"].map((id) => listSection(id, ctx)),
          { id: "genres", title: t("genreList"), component: { type: "chips", layout: "row", items: GENRES.map((g) => ({ text: t(g), action: genreSearch(g) })) } },
          listSection("newcomers", ctx),
          { id: "latest", title: t("latest"), placeholder: "rail", seeAll: { type: "openPage", page: { id: "latest", title: t("latest") } } },
          ...["upcoming", "manhwa", "manhua", "volumesOnly"].map((id) => listSection(id, ctx)),
          { id: "byGenre", title: t("byGenre"), optional: true, placeholder: "rail", selectors: [{ id: "genre", style: "menu", options: GENRES.map((g) => ({ id: g, title: t(g) })) }] },
          { id: "everything", title: t("everything"), optional: true, endless: true, placeholder: "grid", selectors: [types(ctx)] },
        ],
      };
    case "list": {
      const list = LISTS[ref.params?.list ?? ""];
      if (!list) break;
      return { title: t(list.word), sections: [{ id: "list", placeholder: "rows", endless: true, selectors: [...(list.hasPeriods ? [periods(ctx)] : []), ...(list.hasTypes ? [types(ctx)] : [])] }] };
    }
    case "latest":
      return { title: t("latest"), sections: [{ id: "allLatest", placeholder: "grid", endless: true }] };
    case "person":
      return { title: ref.title, sections: [{ id: "person", placeholder: "grid", endless: true }], follow: "person" };
  }
  throw new Error(`Bangumi has no page called ${ref.id}`);
}

/** What came out in a month, newest first. The cursor is that month, and how many of it were seen. */
async function releases(cursor: string | null, ctx: V.Context): Promise<{ items: V.SeriesItem[]; cursor: string | null }> {
  const [month, seen] = (cursor ?? `${isoDay().slice(0, 7)} 0`).split(" ") as [string, string];
  const [y, m] = month.split("-").map(Number) as [number, number];
  const found = await ctx.http.json(`${API}/subjects`, { query: { type: 1, cat: 1001, series: true, sort: "date", year: y, month: m, limit: 50, offset: Number(seen) }, cacheSeconds: HOUR });
  const next = Number(seen) + 50;
  const items = found.data.filter((s: any) => allowed(ctx)(s) && region(s) && s.date <= isoDay()).map((s: any) => item(s, ctx, { subtitle: [kind(s, ctx), day(s.date, ctx)].join(" · ") }));
  // A month without any is the end, except for this one, which may have just begun.
  const isEnd = !found.total && cursor !== null;
  return { items, cursor: isEnd ? null : next < found.total ? `${month} ${next}` : `${new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)} 0` };
}

const KINDS: Record<string, V.RelationKind> = {
  前传: "prequel", 续集: "sequel", 番外篇: "sideStory", 主线故事: "parent", 衍生: "spinOff", 不同世界观: "alternative", 不同版本: "alternative", 不同演绎: "alternative",
};

/** Works of a person that aren't volumes of something. */
const works = async (id: string, ctx: V.Context): Promise<any[]> => {
  const all: any[] = await get(`persons/${Number(id)}/subjects`, DAY, ctx);
  return [...new Map(all.filter((s) => s.type === 1 && !isVolume(s)).map((s) => [s.id, s])).values()];
};

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const t = say(ctx);
  const ok = allowed(ctx);
  const page = Number(cursor ?? 1);
  const list = async (wanted: Wanted, as = item): Promise<{ items: V.SeriesItem[]; cursor: string | null }> => {
    const meta = [...(wanted.meta ?? []), ...(selected.type ? [selected.type] : [])];
    const load = (n: number) => (wanted.sort === "rank" && !meta.length ? ranking(n, ctx) : find({ ...wanted, meta: meta.length ? ["漫画", ...meta] : [] }, n, HOUR, ctx));
    const { found, cursor } = await gather(load, page, (m) => ok(m) && !isVolume(m));
    return { items: found.map((m) => as(m, ctx)), cursor };
  };
  const grid = ({ items, cursor }: { items: V.SeriesItem[]; cursor: string | null }): V.SectionContent => ({ component: { type: "series", layout: "grid", items }, cursor });
  if (id === "rated") return { component: { type: "series", layout: "ranking", items: (await list(LISTS.rated!.wanted(""), row)).items.slice(0, BEST) } };
  // Numbers of people say more here than a place in the list.
  const noted = (m: any): V.SeriesItem => item(m, ctx, { note: readers(m) ? t("noticed").replace("#", String(readers(m))) : undefined });
  if (id in LISTS) return { component: { type: "series", items: (await list(LISTS[id]!.wanted(selected.days ?? "180"), id === "popular" ? noted : item)).items } };
  const [name, about = "", without] = id.split(":");
  switch (name) {
    case "list": {
      const found = LISTS[ref.params?.list ?? ""];
      if (!found) break;
      const { items, cursor: following } = await list(found.wanted(selected.days ?? "180"), row);
      return { component: { type: "series", layout: "rows", items }, cursor: following };
    }
    case "everything":
      return grid(await list({ sort: "heat" }));
    case "byGenre":
      return { component: { type: "series", items: (await list({ sort: "heat", meta: [selected.genre ?? GENRES[0]!] })).items } };
    case "latest": {
      const first = await releases(null, ctx);
      // Early in a month there isn't much yet.
      const items = first.items.length < 12 ? [...first.items, ...(await releases(first.cursor, ctx)).items] : first.items;
      return { component: { type: "series", items: items.slice(0, 20) } };
    }
    case "allLatest":
      return grid(await releases(cursor, ctx));
    case "person": {
      const all = await works(ref.params!.id!, ctx);
      const found = await details(all.slice((page - 1) * PAGE, page * PAGE).map((s) => s.id), ctx);
      return grid({ items: found.filter(ok).map((m) => item(m, ctx)), cursor: more(page, all.length) });
    }
    case "author": {
      const all = (await works(about, ctx)).filter((s) => String(s.id) !== without);
      const items = (await details(all.slice(0, 15).map((s) => s.id), ctx)).filter(ok).map((m) => item(m, ctx));
      return { component: items.length ? { type: "series", items } : { type: "text", layout: "page", title: t("nothing"), icon: "book" } };
    }
    case "related": {
      const all = belongs(await everyRelation(about, ctx));
      const how = new Map(all.map((s) => [s.id, s.relation]));
      const order = unique(all.map((s) => s.relation as string));
      const items = (await details(all.slice(0, 24).map((s) => s.id), ctx)).filter(ok).map((m) => {
        const relation = how.get(m.id) ?? "";
        return { relation, item: row(m, ctx, { relationKind: KINDS[relation] ?? "other", relation: isWord(relation) ? t(relation) : isEnglish(ctx) ? t("其他") : relation }) };
      }).sort((a, b) => order.indexOf(a.relation) - order.indexOf(b.relation)).map((r) => r.item);
      return { component: items.length ? { type: "series", layout: "rows", items } : { type: "text", layout: "page", title: t("nothing"), icon: "book" } };
    }
  }
  throw new Error(`Bangumi has no section called ${id}`);
}
