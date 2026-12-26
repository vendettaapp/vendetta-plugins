import type * as V from "../../sdk/vendetta";
import { toExcerpt, unique } from "../../shared/text";
import { DAY, HOUR, toIsoTime, currentYear } from "../../shared/time";
import { TYPES, SITE, isAllowed, runCachedQuery, fetchSeriesByIds, isComic, runQuery, mangasQuery, allowsMature, fetchRest } from "./api";
import { bbcodeToMarkdown, toSeriesItem, localName, displayTitle } from "./mapping";
import { RELATION_ORDER, openGenreSearch, fetchSeries, shownRelations, toRelatedItem } from "./series";
import { type TextKey, translator } from "./texts";

const seasonFilter = (years: string): string => {
  const thisYear = currentYear();
  return years === "1" ? String(thisYear) : `${thisYear - Number(years) + 1}_${thisYear}`;
};

/** Lists that have their own page. */
const LISTS: Record<string, { word: TextKey; hasPeriods?: boolean; hasTypes?: boolean; optional?: boolean; args: (years: string) => Record<string, string> }> = {
  ongoing: { word: "ongoing", hasTypes: true, args: () => ({ order: "popularity", status: "ongoing" }) },
  rated: { word: "rated", hasTypes: true, args: () => ({ order: "ranked" }) },
  popular: { word: "popular", hasTypes: true, args: () => ({ order: "popularity" }) },
  newcomers: { word: "newcomers", hasPeriods: true, hasTypes: true, optional: true, args: (years) => ({ order: "popularity", season: seasonFilter(years) }) },
  manga: { word: "kind_all", optional: true, args: () => ({ order: "popularity", kind: "manga" }) },
  manhwa: { word: "manhwa", optional: true, args: () => ({ order: "popularity", kind: "manhwa" }) },
  manhua: { word: "manhua", optional: true, args: () => ({ order: "popularity", kind: "manhua" }) },
  added: { word: "added", hasTypes: true, optional: true, args: () => ({ order: "created_at_desc" }) },
  announced: { word: "announced", hasTypes: true, optional: true, args: () => ({ order: "popularity", status: "anons" }) },
  loved: { word: "loved", hasTypes: true, optional: true, args: () => ({ order: "ranked_shiki" }) },
  oneShots: { word: "oneShots", optional: true, args: () => ({ order: "popularity", kind: "one_shot" }) },
};
const RANKED = ["newcomers", "popular", "manga", "manhwa", "manhua", "loved", "oneShots"];

/** The links at the top of the home page. */
const TYPE_LINKS: [TextKey, list: string][] = [["kind_manga", "manga"], ["kind_manhwa", "manhwa"], ["kind_manhua", "manhua"], ["kind_one_shot", "oneShots"]];
/** The number of series in the ranking on the home page. */
const HOME_RANKING_SIZE = 5;

const periodSelector = (ctx: V.Context): V.Selector => ({
  id: "span", options: ["2", "1", "5"].map((n) => ({ id: n, title: translator(ctx)(`years${n}` as TextKey) })),
});

function listSection(id: string, ctx: V.Context): V.Section {
  const list = LISTS[id]!;
  const title = translator(ctx)(list.word);
  return {
    id, title, optional: list.optional, placeholder: id === "rated" ? "ranking" : "rail", selectors: list.hasPeriods ? [periodSelector(ctx)] : undefined,
    seeAll: openList(id, ctx),
  };
}
const openList = (id: string, ctx: V.Context): V.Action => ({
  type: "openPage", page: { id: "list", title: translator(ctx)(LISTS[id]!.word), params: { list: id } },
});

export function page(ref: V.PageRef, ctx: V.Context): V.Page {
  const translate = translator(ctx);
  switch (ref.id) {
    case "home":
      return {
        title: translate("title"),
        sections: [
          { id: "history", title: translate("history"), component: { type: "series", library: "history" } },
          {
            id: "types",
            component: { type: "chips", layout: "row", items: TYPE_LINKS.map(([title, list]) => ({ text: translate(title), action: openList(list, ctx) })) },
          },
          ...["ongoing", "rated", "popular"].map((id) => listSection(id, ctx)),
          { id: "news", title: translate("news"), accent: "news", placeholder: { type: "links", layout: "articles" } },
          { id: "genres", title: translate("genreList"), placeholder: { type: "chips", layout: "row" }, optional: true },
          ...["newcomers", "manga", "manhwa", "manhua", "oneShots", "added", "announced", "loved"].map((id) => listSection(id, ctx)),
          { id: "random", title: translate("random"), placeholder: "grid", optional: true, endless: true },
        ],
      };
    case "list": {
      const list = LISTS[ref.params?.list ?? ""];
      if (!list) break;
      return {
        title: translate(list.word),
        sections: [{
          id: "list", placeholder: "grid", endless: true,
          selectors: [
            ...(list.hasPeriods ? [periodSelector(ctx)] : []),
            ...(list.hasTypes ? [{
              id: "type", style: "menu" as const,
              options: [{ id: "", title: translate("allTypes") }, ...TYPES.map((k) => ({ id: k, title: translate(`kind_${k}`) }))],
            }] : []),
          ],
        }],
      };
    }
    case "person":
      return { title: ref.title, sections: [{ id: "person", placeholder: "grid", endless: true }], follow: "person" };
    case "character":
      return {
        title: ref.title,
        sections: [
          { id: "character", placeholder: { type: "text", layout: "intro" } },
          { id: "appearances", title: translate("appearsIn"), placeholder: "grid" },
        ],
      };
    case "franchise":
      return { title: ref.title, sections: [{ id: "franchise", placeholder: "grid", endless: true }] };
  }
  throw new Error(`Shikimori has no page called ${ref.id}`);
}

/** Fetches all lists of the home page in one request. */
const fetchHomeLists = (ctx: V.Context) =>
  runCachedQuery(
    `{${Object.entries(LISTS).filter(([, l]) => !l.optional).map(([id, l]) => `${id}:${mangasQuery({ ...l.args("2"), limit: 20 }, ctx)}`).join(" ")}}`,
    HOUR, ctx,
  );

export const fetchGenres = async (ctx: V.Context): Promise<any[]> =>
  (await runCachedQuery("{genres(entryType:Manga){id name russian kind}}", 7 * DAY, ctx)).genres.filter((g: any) => allowsMature(ctx) || !["Hentai", "Yaoi", "Yuri", "Erotica"].includes(g.name));

const fetchCharacter = (ref: V.PageRef, ctx: V.Context): Promise<any> => fetchRest(`characters/${Number(ref.params!.id)}`, {}, DAY, ctx);

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const translate = translator(ctx);
  const page = Number(cursor ?? 1);
  const canShow = isAllowed(ctx);
  const [name, argument = ""] = id.split(":");
  const fetchGrid = async (args: Record<string, string>, seconds = HOUR): Promise<V.SectionContent> => {
    const found = (await runCachedQuery(`{${mangasQuery({ ...args, limit: 30, page }, ctx)}}`, seconds, ctx)).mangas;
    return {
      component: { type: "series", layout: "grid", items: found.filter(canShow).map((m: any) => toSeriesItem(m, ctx)) },
      cursor: found.length === 30 ? String(page + 1) : null,
    };
  };
  if (id in LISTS) {
    const list = LISTS[id]!;
    const span = selected.span ?? "2";
    const found = list.optional || span !== "2"
      ? (await runCachedQuery(`{${mangasQuery({ ...list.args(span), limit: 20 }, ctx)}}`, HOUR, ctx)).mangas
      : (await fetchHomeLists(ctx))[id];
    const items = found.filter(canShow).map((m: any) => toSeriesItem(m, ctx));
    if (id === "rated") return { component: { type: "series", layout: "ranking", items: items.slice(0, HOME_RANKING_SIZE) } };
    return { component: { type: "series", items, ranked: RANKED.includes(id) } };
  }
  const toWorksGrid = async (mangas: any[]): Promise<V.SectionContent> => {
    const ids = unique<string>(mangas.map((m) => isComic(m) && String(m.id)));
    const items = await fetchSeriesByIds(ids.slice((page - 1) * 50, page * 50), ctx);
    return {
      component: { type: "series", layout: "grid", items: items.map((m) => toSeriesItem(m, ctx)) },
      cursor: ids.length > page * 50 ? String(page + 1) : null,
    };
  };
  switch (name) {
    case "list": {
      const list = LISTS[ref.params?.list ?? ""];
      if (!list) break;
      return fetchGrid({ ...list.args(selected.span ?? "2"), ...(selected.type ? { kind: selected.type } : {}) });
    }
    case "random": {
      const found = (await runQuery(`{${mangasQuery({ order: "random", limit: 30 }, ctx)}}`, ctx)).mangas;
      return {
        component: { type: "series", layout: "grid", items: found.filter(canShow).map((m: any) => toSeriesItem(m, ctx)) },
        cursor: page < 10 ? String(page + 1) : null,
      };
    }
    case "franchise":
      return fetchGrid({ franchise: ref.params!.name!, order: "aired_on" }, DAY);
    case "genres":
      return { component: {
        type: "chips", layout: "row",
        items: (await fetchGenres(ctx)).filter((g) => g.kind !== "theme").map((g) => ({ text: localName(g, ctx), action: openGenreSearch(g) })),
      } };
    case "person":
      return toWorksGrid((await fetchRest(`people/${Number(ref.params!.id)}`, {}, DAY, ctx)).works.map((w: any) => w.manga));
    case "character": {
      const character = await fetchCharacter(ref, ctx);
      const displayedName = localName(character, ctx);
      const image: string | undefined = character.image?.original;
      return { component: {
        type: "text", layout: "intro", title: displayedName, text: bbcodeToMarkdown(character.description ?? "") || undefined, image: image && !image.includes("missing") ? `${SITE}${image}` : undefined,
        note: unique<string>([
          character.name, character.russian, character.japanese, character.altname,
        ]).filter((n) => n !== displayedName).join(" · ") || undefined,
        buttons: [{ title: translate("openPage"), icon: "globe", action: { type: "openUrl", url: `${SITE}${character.url}` } }],
      } };
    }
    case "appearances":
      return toWorksGrid((await fetchCharacter(ref, ctx)).mangas ?? []);
    case "related": {
      const m = await fetchSeries(Number(argument), ctx);
      const sorted = [...shownRelations(m, ctx)].sort((a, b) =>
        (selected.sort === "year" ? 0 : RELATION_ORDER.indexOf(a.relationKind) - RELATION_ORDER.indexOf(b.relationKind)) || (a.manga.airedOn?.year ?? 9999) - (b.manga.airedOn?.year ?? 9999));
      return { component: { type: "series", layout: "rows", items: sorted.map((r) => toRelatedItem(r, ctx)) } };
    }
    case "similar": {
      const items = await fetchSeriesByIds(argument.split(",").slice(0, 50), ctx);
      return { component: items.length
        ? { type: "series", items: items.map((m) => toSeriesItem(m, ctx)) }
        : { type: "text", layout: "page", title: translate("noSimilar"), icon: "book" } };
    }
    case "news": {
      const found: any[] = await fetchRest("topics", { forum: "news", linked_type: "Manga", limit: 30 }, HOUR, ctx);
      // Most of the news about manga are about anime adaptations, which are left out.
      const items = found.filter((n) => isComic(n.linked) && !/аниме|экраниз|адаптаци|фильм|сериал|дорам|ранобэ|новелл/i.test(n.topic_title)).slice(0, 10);
      if (!items.length) return { component: { type: "text", layout: "page", title: translate("noNews"), icon: "news" } };
      return { component: { type: "links", layout: "articles", items: items.map((n): V.Link => ({
        title: n.topic_title.trim(), text: toExcerpt(bbcodeToMarkdown(n.body ?? ""), 200), source: displayTitle(n.linked, ctx), createdAt: toIsoTime(n.created_at), action: { type: "openUrl", url: `${SITE}/forum/news/${n.id}` },
      })) } };
    }
  }
  throw new Error(`Shikimori has no section called ${id}`);
}
