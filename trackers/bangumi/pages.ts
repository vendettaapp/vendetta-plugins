import type * as V from "../../sdk/vendetta";
import { unique } from "../../shared/text";
import { DAY, HOUR, isoDate } from "../../shared/time";
import { isEnglish } from "../../shared/translations";
import { API, GENRES, PAGE_SIZE, REGIONS, type SearchOptions, fetchSeriesByIds, searchSeries, collectPages, fetchJson, nextPage, fetchRanking } from "./api";
import { isAllowed, formatReleaseDate, openGenreSearch, isVolume, toSeriesItem, typeName, readerCount, detectRegion, toSeriesRow } from "./mapping";
import { withoutVolumes, fetchRelatedSeries } from "./series";
import { type TextKey, isTextKey, translator } from "./texts";

/** Lists that have their own page. */
const LISTS: Record<string, { title: TextKey; optional?: boolean; hasTypes?: boolean; hasPeriods?: boolean; wanted: (days: string) => SearchOptions }> = {
  rated: { title: "rated", hasTypes: true, wanted: () => ({ sort: "rank" }) },
  popular: { title: "popular", hasTypes: true, wanted: () => ({ sort: "heat" }) },
  newcomers: {
    title: "newcomers", hasTypes: true, hasPeriods: true,
    wanted: (days) => ({ sort: "heat", filter: { air_date: [`>=${isoDate(Number(days))}`, `<=${isoDate()}`] } }),
  },
  manhwa: { title: "manhwa", optional: true, wanted: () => ({ sort: "heat", metaTags: ["韩国"] }) },
  manhua: { title: "manhua", optional: true, wanted: () => ({ sort: "heat", metaTags: ["中国"] }) },
  upcoming: { title: "upcoming", optional: true, hasTypes: true, wanted: () => ({ sort: "heat", filter: { air_date: [`>${isoDate()}`] } }) },
  volumesOnly: { title: "volumesOnly", optional: true, hasTypes: true, wanted: () => ({ sort: "rank", metaTags: ["单行本"] }) },
};
/** The number of series in the ranking on the home page. */
const HOME_RANKING_SIZE = 5;
const periodSelector = (ctx: V.Context): V.Selector => ({
  id: "days", options: (["180", "90", "365"] as const).map((n) => ({ id: n, title: translator(ctx)(`days${n}`) })),
});
const typeSelector = (ctx: V.Context): V.Selector => ({
  id: "type", style: "menu", options: [
    { id: "", title: translator(ctx)("allTypes") }, ...Object.values(REGIONS).map((r) => ({ id: r, title: translator(ctx)(r) })),
  ],
});

function listSection(id: string, ctx: V.Context): V.Section {
  const list = LISTS[id]!;
  const title = translator(ctx)(list.title);
  return {
    id, title, optional: list.optional, placeholder: id === "rated" ? "ranking" : "rail", selectors: list.hasPeriods ? [periodSelector(ctx)] : undefined,
    seeAll: { type: "openPage", page: { id: "list", title, params: { list: id } } },
  };
}

export function page(ref: V.PageRef, ctx: V.Context): V.Page {
  const translate = translator(ctx);
  switch (ref.id) {
    case "home":
      return {
        title: "Bangumi 番组计划",
        sections: [
          { id: "history", title: translate("history"), component: { type: "series", library: "history" } },
          ...["rated", "popular"].map((id) => listSection(id, ctx)),
          {
            id: "genres", title: translate("genreList"),
            component: { type: "chips", layout: "row", items: GENRES.map((g) => ({ text: translate(g), action: openGenreSearch(g) })) },
          },
          listSection("newcomers", ctx),
          { id: "latest", title: translate("latest"), placeholder: "rail", seeAll: { type: "openPage", page: { id: "latest", title: translate("latest") } } },
          ...["upcoming", "manhwa", "manhua", "volumesOnly"].map((id) => listSection(id, ctx)),
          {
            id: "byGenre", title: translate("byGenre"), optional: true, placeholder: "rail",
            selectors: [{ id: "genre", style: "menu", options: GENRES.map((g) => ({ id: g, title: translate(g) })) }],
          },
          { id: "everything", title: translate("everything"), optional: true, endless: true, placeholder: "grid", selectors: [typeSelector(ctx)] },
        ],
      };
    case "list": {
      const list = LISTS[ref.params?.list ?? ""];
      if (!list) break;
      return {
        title: translate(list.title),
        sections: [{
          id: "list", placeholder: "rows", endless: true,
          selectors: [...(list.hasPeriods ? [periodSelector(ctx)] : []), ...(list.hasTypes ? [typeSelector(ctx)] : [])],
        }],
      };
    }
    case "latest":
      return { title: translate("latest"), sections: [{ id: "allLatest", placeholder: "grid", endless: true }] };
    case "person":
      return { title: ref.title, sections: [{ id: "person", placeholder: "grid", endless: true }], follow: "person" };
  }
  throw new Error(`Bangumi has no page called ${ref.id}`);
}

/** Fetches the releases of a month, newest first. The cursor contains the month and an offset. */
async function fetchReleases(cursor: string | null, ctx: V.Context): Promise<{ items: V.SeriesItem[]; cursor: string | null }> {
  const [month, offset] = (cursor ?? `${isoDate().slice(0, 7)} 0`).split(" ") as [string, string];
  const [y, m] = month.split("-").map(Number) as [number, number];
  const response = await ctx.http.json(
    `${API}/subjects`,
    { query: { type: 1, cat: 1001, series: true, sort: "date", year: y, month: m, limit: 50, offset: Number(offset) }, cacheSeconds: HOUR },
  );
  const nextOffset = Number(offset) + 50;
  const items = response.data.filter((s: any) => isAllowed(ctx)(s) && detectRegion(s) && s.date <= isoDate()).map((s: any) => toSeriesItem(
    s, ctx, { subtitle: [typeName(s, ctx), formatReleaseDate(s.date, ctx)].join(" · ") },
  ));
  // An empty month ends the list, unless it is the current month, which may have just begun.
  const isEnd = !response.total && cursor !== null;
  return {
    items,
    cursor: isEnd ? null : nextOffset < response.total ? `${month} ${nextOffset}` : `${new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)} 0`,
  };
}

const RELATION_KINDS: Record<string, V.RelationKind> = {
  前传: "prequel", 续集: "sequel", 番外篇: "sideStory", 主线故事: "parent", 衍生: "spinOff", 不同世界观: "alternative", 不同版本: "alternative", 不同演绎: "alternative",
};

/** Fetches the works of a person without single volumes. */
const fetchWorks = async (id: string, ctx: V.Context): Promise<any[]> => {
  const subjects: any[] = await fetchJson(`persons/${Number(id)}/subjects`, DAY, ctx);
  return [...new Map(subjects.filter((s) => s.type === 1 && !isVolume(s)).map((s) => [s.id, s])).values()];
};

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const translate = translator(ctx);
  const canShow = isAllowed(ctx);
  const page = Number(cursor ?? 1);
  const fetchList = async (options: SearchOptions, toItem = toSeriesItem): Promise<{ items: V.SeriesItem[]; cursor: string | null }> => {
    const metaTags = [...(options.metaTags ?? []), ...(selected.type ? [selected.type] : [])];
    const fetchPage = (n: number) =>
      (options.sort === "rank" && !metaTags.length
        ? fetchRanking(n, ctx)
        : searchSeries({ ...options, metaTags: metaTags.length ? ["漫画", ...metaTags] : [] }, n, HOUR, ctx));
    const { series, cursor } = await collectPages(fetchPage, page, (m) => canShow(m) && !isVolume(m));
    return { items: series.map((m) => toItem(m, ctx)), cursor };
  };
  const grid = ({ items, cursor }: { items: V.SeriesItem[]; cursor: string | null }): V.SectionContent => ({ component: { type: "series", layout: "grid", items }, cursor });
  if (id === "rated") return { component: {
    type: "series", layout: "ranking", items: (await fetchList(LISTS.rated!.wanted(""), toSeriesRow)).items.slice(0, HOME_RANKING_SIZE),
  } };
  // The number of readers says more here than the rank.
  const withReaderCount = (m: any): V.SeriesItem =>
    toSeriesItem(m, ctx, { note: readerCount(m) ? translate("noticed").replace("#", String(readerCount(m))) : undefined });
  if (id in LISTS) return { component: {
    type: "series", items: (await fetchList(LISTS[id]!.wanted(selected.days ?? "180"), id === "popular" ? withReaderCount : toSeriesItem)).items,
  } };
  const [name, argument = "", excludedId] = id.split(":");
  switch (name) {
    case "list": {
      const list = LISTS[ref.params?.list ?? ""];
      if (!list) break;
      const { items, cursor: nextCursor } = await fetchList(list.wanted(selected.days ?? "180"), toSeriesRow);
      return { component: { type: "series", layout: "rows", items }, cursor: nextCursor };
    }
    case "everything":
      return grid(await fetchList({ sort: "heat" }));
    case "byGenre":
      return { component: { type: "series", items: (await fetchList({ sort: "heat", metaTags: [selected.genre ?? GENRES[0]!] })).items } };
    case "latest": {
      const first = await fetchReleases(null, ctx);
      // At the beginning of a month there are few releases, so the previous month is added.
      const items = first.items.length < 12 ? [...first.items, ...(await fetchReleases(first.cursor, ctx)).items] : first.items;
      return { component: { type: "series", items: items.slice(0, 20) } };
    }
    case "allLatest":
      return grid(await fetchReleases(cursor, ctx));
    case "person": {
      const works = await fetchWorks(ref.params!.id!, ctx);
      const series = await fetchSeriesByIds(works.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((s) => s.id), ctx);
      return grid({ items: series.filter(canShow).map((m) => toSeriesItem(m, ctx)), cursor: nextPage(page, works.length) });
    }
    case "author": {
      const works = (await fetchWorks(argument, ctx)).filter((s) => String(s.id) !== excludedId);
      const items = (await fetchSeriesByIds(works.slice(0, 15).map((s) => s.id), ctx)).filter(canShow).map((m) => toSeriesItem(m, ctx));
      return { component: items.length ? { type: "series", items } : { type: "text", layout: "page", title: translate("nothing"), icon: "book" } };
    }
    case "related": {
      const relatedSeries = withoutVolumes(await fetchRelatedSeries(argument, ctx));
      const relationById = new Map(relatedSeries.map((s) => [s.id, s.relation]));
      const relationOrder = unique(relatedSeries.map((s) => s.relation as string));
      const items = (await fetchSeriesByIds(relatedSeries.slice(0, 24).map((s) => s.id), ctx)).filter(canShow).map((m) => {
        const relation = relationById.get(m.id) ?? "";
        return {
          relation,
          item: toSeriesRow(
            m, ctx,
            {
              relationKind: RELATION_KINDS[relation] ?? "other",
              relation: isTextKey(relation) ? translate(relation) : isEnglish(ctx) ? translate("其他") : relation,
            },
          ),
        };
      }).sort((a, b) => relationOrder.indexOf(a.relation) - relationOrder.indexOf(b.relation)).map((r) => r.item);
      return { component: items.length
        ? { type: "series", layout: "rows", items }
        : { type: "text", layout: "page", title: translate("nothing"), icon: "book" } };
    }
  }
  throw new Error(`Bangumi has no section called ${id}`);
}
