import type * as V from "../../sdk/vendetta";
import { brief, unique } from "../../shared/text";
import { DAY, HOUR, isoTime, thisYear } from "../../shared/time";
import { KINDS, SITE, allowed, ask, byIds, isComic, load, mangas, mature, rest } from "./api";
import { bbcode, item, named, title } from "./mapping";
import { RELATIONS, genreSearch, record, related, relatedItem } from "./series";
import { type Word, say } from "./texts";

const season = (span: string): string => {
  const now = thisYear();
  return span === "1" ? String(now) : `${now - Number(span) + 1}_${now}`;
};

/** Lists with a page of their own. */
const LISTS: Record<string, { word: Word; hasPeriods?: boolean; hasTypes?: boolean; optional?: boolean; args: (span: string) => Record<string, string> }> = {
  ongoing: { word: "ongoing", hasTypes: true, args: () => ({ order: "popularity", status: "ongoing" }) },
  rated: { word: "rated", hasTypes: true, args: () => ({ order: "ranked" }) },
  popular: { word: "popular", hasTypes: true, args: () => ({ order: "popularity" }) },
  newcomers: { word: "newcomers", hasPeriods: true, hasTypes: true, optional: true, args: (span) => ({ order: "popularity", season: season(span) }) },
  manga: { word: "kind_all", optional: true, args: () => ({ order: "popularity", kind: "manga" }) },
  manhwa: { word: "manhwa", optional: true, args: () => ({ order: "popularity", kind: "manhwa" }) },
  manhua: { word: "manhua", optional: true, args: () => ({ order: "popularity", kind: "manhua" }) },
  added: { word: "added", hasTypes: true, optional: true, args: () => ({ order: "created_at_desc" }) },
  announced: { word: "announced", hasTypes: true, optional: true, args: () => ({ order: "popularity", status: "anons" }) },
  loved: { word: "loved", hasTypes: true, optional: true, args: () => ({ order: "ranked_shiki" }) },
  oneShots: { word: "oneShots", optional: true, args: () => ({ order: "popularity", kind: "one_shot" }) },
};
const RANKED = ["newcomers", "popular", "manga", "manhwa", "manhua", "loved", "oneShots"];

/** The ways into the catalogue, at the top of home. */
const DOORS: [Word, list: string][] = [["kind_manga", "manga"], ["kind_manhwa", "manhwa"], ["kind_manhua", "manhua"], ["kind_one_shot", "oneShots"]];
/** How many the ranking on home has. */
const BEST = 5;

const periods = (ctx: V.Context): V.Selector => ({ id: "span", options: ["2", "1", "5"].map((n) => ({ id: n, title: say(ctx)(`years${n}` as Word) })) });

function listSection(id: string, ctx: V.Context): V.Section {
  const list = LISTS[id]!;
  const title = say(ctx)(list.word);
  return {
    id, title, optional: list.optional, placeholder: id === "rated" ? "ranking" : "rail", selectors: list.hasPeriods ? [periods(ctx)] : undefined,
    seeAll: openList(id, ctx),
  };
}
const openList = (id: string, ctx: V.Context): V.Action => ({ type: "openPage", page: { id: "list", title: say(ctx)(LISTS[id]!.word), params: { list: id } } });

export function page(ref: V.PageRef, ctx: V.Context): V.Page {
  const t = say(ctx);
  switch (ref.id) {
    case "home":
      return {
        title: t("title"),
        sections: [
          { id: "history", title: t("history"), component: { type: "series", library: "history" } },
          { id: "types", component: { type: "chips", layout: "row", items: DOORS.map(([word, list]) => ({ text: t(word), action: openList(list, ctx) })) } },
          ...["ongoing", "rated", "popular"].map((id) => listSection(id, ctx)),
          { id: "news", title: t("news"), accent: "news", placeholder: { type: "links", layout: "articles" } },
          { id: "genres", title: t("genreList"), placeholder: { type: "chips", layout: "row" }, optional: true },
          ...["newcomers", "manga", "manhwa", "manhua", "oneShots", "added", "announced", "loved"].map((id) => listSection(id, ctx)),
          { id: "random", title: t("random"), placeholder: "grid", optional: true, endless: true },
        ],
      };
    case "list": {
      const list = LISTS[ref.params?.list ?? ""];
      if (!list) break;
      return {
        title: t(list.word),
        sections: [{
          id: "list", placeholder: "grid", endless: true,
          selectors: [
            ...(list.hasPeriods ? [periods(ctx)] : []),
            ...(list.hasTypes ? [{ id: "type", style: "menu" as const, options: [{ id: "", title: t("allTypes") }, ...KINDS.map((k) => ({ id: k, title: t(`kind_${k}`) }))] }] : []),
          ],
        }],
      };
    }
    case "person":
      return { title: ref.title, sections: [{ id: "person", placeholder: "grid", endless: true }], follow: "person" };
    case "character":
      return { title: ref.title, sections: [{ id: "character", placeholder: { type: "text", layout: "intro" } }, { id: "appearances", title: t("appearsIn"), placeholder: "grid" }] };
    case "franchise":
      return { title: ref.title, sections: [{ id: "franchise", placeholder: "grid", endless: true }] };
  }
  throw new Error(`Shikimori has no page called ${ref.id}`);
}

/** Every list that home starts with, as one request. */
const home = (ctx: V.Context) =>
  ask(`{${Object.entries(LISTS).filter(([, l]) => !l.optional).map(([id, l]) => `${id}:${mangas({ ...l.args("2"), limit: 20 }, ctx)}`).join(" ")}}`, HOUR, ctx);

export const genres = async (ctx: V.Context): Promise<any[]> =>
  (await ask("{genres(entryType:Manga){id name russian kind}}", 7 * DAY, ctx)).genres.filter((g: any) => mature(ctx) || !["Hentai", "Yaoi", "Yuri", "Erotica"].includes(g.name));

const character = (ref: V.PageRef, ctx: V.Context): Promise<any> => rest(`characters/${Number(ref.params!.id)}`, {}, DAY, ctx);

export async function section(ref: V.PageRef, id: string, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const t = say(ctx);
  const page = Number(cursor ?? 1);
  const ok = allowed(ctx);
  const [name, about = ""] = id.split(":");
  const grid = async (args: Record<string, string>, seconds = HOUR): Promise<V.SectionContent> => {
    const found = (await ask(`{${mangas({ ...args, limit: 30, page }, ctx)}}`, seconds, ctx)).mangas;
    return { component: { type: "series", layout: "grid", items: found.filter(ok).map((m: any) => item(m, ctx)) }, cursor: found.length === 30 ? String(page + 1) : null };
  };
  if (id in LISTS) {
    const list = LISTS[id]!;
    const span = selected.span ?? "2";
    const found = list.optional || span !== "2" ? (await ask(`{${mangas({ ...list.args(span), limit: 20 }, ctx)}}`, HOUR, ctx)).mangas : (await home(ctx))[id];
    const items = found.filter(ok).map((m: any) => item(m, ctx));
    if (id === "rated") return { component: { type: "series", layout: "ranking", items: items.slice(0, BEST) } };
    return { component: { type: "series", items, ranked: RANKED.includes(id) } };
  }
  const worksOf = async (mangas: any[]): Promise<V.SectionContent> => {
    const ids = unique<string>(mangas.map((m) => isComic(m) && String(m.id)));
    const items = await byIds(ids.slice((page - 1) * 50, page * 50), ctx);
    return { component: { type: "series", layout: "grid", items: items.map((m) => item(m, ctx)) }, cursor: ids.length > page * 50 ? String(page + 1) : null };
  };
  switch (name) {
    case "list": {
      const list = LISTS[ref.params?.list ?? ""];
      if (!list) break;
      return grid({ ...list.args(selected.span ?? "2"), ...(selected.type ? { kind: selected.type } : {}) });
    }
    case "random": {
      const found = (await load(`{${mangas({ order: "random", limit: 30 }, ctx)}}`, ctx)).mangas;
      return { component: { type: "series", layout: "grid", items: found.filter(ok).map((m: any) => item(m, ctx)) }, cursor: page < 10 ? String(page + 1) : null };
    }
    case "franchise":
      return grid({ franchise: ref.params!.name!, order: "aired_on" }, DAY);
    case "genres":
      return { component: { type: "chips", layout: "row", items: (await genres(ctx)).filter((g) => g.kind !== "theme").map((g) => ({ text: named(g, ctx), action: genreSearch(g) })) } };
    case "person":
      return worksOf((await rest(`people/${Number(ref.params!.id)}`, {}, DAY, ctx)).works.map((w: any) => w.manga));
    case "character": {
      const c = await character(ref, ctx);
      const shown = named(c, ctx);
      const image: string | undefined = c.image?.original;
      return { component: {
        type: "text", layout: "intro", title: shown, text: bbcode(c.description ?? "") || undefined, image: image && !image.includes("missing") ? `${SITE}${image}` : undefined,
        note: unique<string>([c.name, c.russian, c.japanese, c.altname]).filter((n) => n !== shown).join(" · ") || undefined,
        buttons: [{ title: t("openPage"), icon: "globe", action: { type: "openUrl", url: `${SITE}${c.url}` } }],
      } };
    }
    case "appearances":
      return worksOf((await character(ref, ctx)).mangas ?? []);
    case "related": {
      const m = await record(Number(about), ctx);
      const sorted = [...related(m, ctx)].sort((a, b) =>
        (selected.sort === "year" ? 0 : RELATIONS.indexOf(a.relationKind) - RELATIONS.indexOf(b.relationKind)) || (a.manga.airedOn?.year ?? 9999) - (b.manga.airedOn?.year ?? 9999));
      return { component: { type: "series", layout: "rows", items: sorted.map((r) => relatedItem(r, ctx)) } };
    }
    case "similar": {
      const items = await byIds(about.split(",").slice(0, 50), ctx);
      return { component: items.length ? { type: "series", items: items.map((m) => item(m, ctx)) } : { type: "text", layout: "page", title: t("noSimilar"), icon: "book" } };
    }
    case "news": {
      const found: any[] = await rest("topics", { forum: "news", linked_type: "Manga", limit: 30 }, HOUR, ctx);
      // Most of it is about manga that become anime.
      const items = found.filter((n) => isComic(n.linked) && !/аниме|экраниз|адаптаци|фильм|сериал|дорам|ранобэ|новелл/i.test(n.topic_title)).slice(0, 10);
      if (!items.length) return { component: { type: "text", layout: "page", title: t("noNews"), icon: "news" } };
      return { component: { type: "links", layout: "articles", items: items.map((n): V.Link => ({
        title: n.topic_title.trim(), text: brief(bbcode(n.body ?? ""), 200), source: title(n.linked, ctx), createdAt: isoTime(n.created_at), action: { type: "openUrl", url: `${SITE}/forum/news/${n.id}` },
      })) } };
    }
  }
  throw new Error(`Shikimori has no section called ${id}`);
}
