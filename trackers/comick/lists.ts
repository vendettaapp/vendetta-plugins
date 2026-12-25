import type * as V from "../../sdk/vendetta";
import { API, SITE } from "../../shared/comick";
import { optional } from "../../shared/missing";
import { compact } from "../../shared/numbers";
import { HOUR } from "../../shared/time";
import { DEMOGRAPHICS, MATURE_GENRES, allowed, isMature, mature } from "./api";
import { TRACKING } from "./library";
import { genreList, image, item, title } from "./mapping";

// Lists of series that people made. Not in Comick's documentation, but the public ones are open to everyone like the rest.

const count = (n: number, one: string, more = `${one}s`) => `${compact(n)} ${n === 1 ? one : more}`;
const facts = (l: any) => [count(l.follows_count ?? 0, "series", "series"), l.follow_count && count(l.follow_count, "follower")].filter(Boolean).join(" · ");
const open = (l: any): V.Action => ({ type: "openPage", page: { id: "list", title: l.title, params: { user: l.user_id, slug: l.slug } } });
export const listCard = (l: any): V.Link => ({
  title: l.title, subtitle: l.follows_count ? count(l.follows_count, "series", "series") : undefined, image: l.cover ? image(l.cover) : undefined, mature: isMature(l), action: open(l),
});

const listRow = (l: any): V.Link => ({ ...listCard(l), subtitle: undefined, text: l.description?.trim() || undefined, source: facts(l), createdAt: l.updated_at });

/** Without these, Comick leaves out lists with something for adults, or says that they are empty. */
const accepted = (ctx: V.Context) => (mature(ctx) ? { accept_mature_content: true, accept_erotic_content: true, accept_pornographic_content: true } : {});

/** What the website has above its lists. */
export async function listChoices(ctx: V.Context): Promise<V.Selector[]> {
  const genres = await optional(genreList(ctx), []);
  const menu = (id: string, any: string, options: V.Choice[]): V.Selector => ({ id, style: "menu", options: [{ id: "", title: any }, ...options] });
  const choices: V.Selector[] = [
    { id: "q", style: "search", options: [{ id: "", title: "Search lists" }] },
    menu("sort", "Sort by", [{ id: "updated_at", title: "Recently updated" }, { id: "best_match", title: "Best match" }, { id: "follow_count", title: "Most followed" }, { id: "created_at", title: "Newest" }]),
    menu("type", "All types", [{ id: "manga", title: "Manga" }, { id: "manhwa", title: "Manhwa" }, { id: "manhua", title: "Manhua" }, { id: "other", title: "Others" }]),
  ];
  const shown = genres.filter((g) => mature(ctx) || !MATURE_GENRES.includes(g.slug));
  if (shown.length) choices.push(menu("genre", "All genres", shown.map((g) => ({ id: g.slug, title: g.name }))));
  choices.push(menu("demographic", "Everyone", DEMOGRAPHICS.slice(1).map((title, i) => ({ id: String(i + 1), title }))));
  if (mature(ctx)) choices.push(menu("rating", "All ratings", [{ id: "safe", title: "Safe" }, { id: "suggestive", title: "Suggestive" }, { id: "erotica", title: "Erotica" }, { id: "pornographic", title: "Pornographic" }]));
  return choices;
}

export async function lists(selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const page = Number(cursor ?? 1);
  const text = selected.q?.trim() || undefined;
  const found: any[] = await ctx.http.json(`${API}/list/recent`, {
    query: {
      limit: 60, page, media_type: "manga", q: text, sort: selected.sort || (text ? "best_match" : "updated_at"),
      types: selected.type || undefined, genres_in: selected.genre || undefined, demographics: selected.demographic || undefined, content_rating: selected.rating || undefined,
      ...accepted(ctx),
    },
    cacheSeconds: 300,
  });
  const links = found.filter(allowed(ctx)).filter((l) => l.follows_count).map(listRow);
  if (!links.length && page === 1) return { component: { type: "text", layout: "page", title: "No Lists Found", text: "Try another search or fewer filters.", icon: "list" } };
  return { component: { type: "links", layout: "articles", items: links }, cursor: found.length === 60 ? String(page + 1) : null };
}

const ofUser = async (user: string, ctx: V.Context): Promise<any[]> =>
  (await optional(ctx.http.json<any[]>(`${API}/list/list`, { query: { user_id: user, limit: 100, media_type: "manga", ...accepted(ctx) }, cacheSeconds: HOUR }), [])).filter(allowed(ctx));

export const listPage: V.Section[] = [
  { id: "listAbout", placeholder: { type: "text", layout: "intro" } },
  {
    id: "listSeries",
    selectors: [
      { id: "status", style: "menu", options: [{ id: "", title: "Any status" }, ...["Reading", "Completed", "On hold", "Dropped", "Plan to read"].map((title, i) => ({ id: String(i + 1), title }))] },
      { id: "sort", style: "menu", options: [{ id: "", title: "By status" }, { id: "read", title: "Last read" }, { id: "score", title: "Highest rated" }, { id: "chapter", title: "Newest chapter" }, { id: "title", title: "Title" }] },
    ],
    placeholder: "compact",
    endless: true,
  },
];

/** What a list is, and who made it. */
export async function listAbout({ user, slug }: Record<string, string>, name: string | undefined, ctx: V.Context): Promise<V.SectionContent> {
  const [all, maker] = await Promise.all([ofUser(user!, ctx), optional(ctx.http.json(`${API}/user/${encodeURIComponent(user!)}`, { cacheSeconds: HOUR }), null)]);
  const list = all.find((l) => l.slug === slug);
  const title = list?.title ?? name ?? "Custom List";
  const url = `${SITE}/user/${user}/list/${slug}`;
  const by = maker?.traits?.username;
  return {
    component: {
      type: "text", layout: "intro", title, text: list?.description?.trim() || undefined, image: list?.cover ? image(list.cover) : undefined, mature: !!list && isMature(list),
      by: by ? [{ text: by, action: { type: "openPage", page: { id: "listsOf", title: `Lists by ${by}`, params: { user: user! } } } }] : [],
      note: list && facts(list), updatedAt: list?.updated_at,
      // Comick gives comments on lists only to its own website.
      buttons: [
        { title: list?.comment_count ? `Comments (${compact(list.comment_count)})` : "Comments", icon: "chat", action: { type: "openUrl", url } },
        { title: "Share", icon: "share", action: { type: "share", url } },
      ],
    },
  };
}

export async function listsOf(user: string, ctx: V.Context): Promise<V.SectionContent> {
  const items = (await ofUser(user, ctx)).filter((l) => l.follows_count).map((l) => listRow({ ...l, user_id: user }));
  if (!items.length) return { component: { type: "text", layout: "page", title: "No Lists Found", icon: "list" } };
  return { component: { type: "links", layout: "articles", items } };
}

const AT_ONCE = 60;
const newest = (a?: string | null, b?: string | null) => (b ?? "").localeCompare(a ?? "");
/** As on the website, unless something else is chosen: by status, and what has the newest chapter comes first. */
const ORDERS: Record<string, (a: any, b: any) => number> = {
  read: (a, b) => newest(a.read_at ?? a.created_at, b.read_at ?? b.created_at),
  score: (a, b) => Number(b.reviews?.rating ?? b.score ?? 0) - Number(a.reviews?.rating ?? a.score ?? 0),
  chapter: (a, b) => newest(a.md_comics.uploaded_at, b.md_comics.uploaded_at),
  title: (a, b) => title(a.md_comics).localeCompare(title(b.md_comics)),
};

function kept(f: any, byRead: boolean): V.SeriesItem {
  const status = TRACKING[f.type - 1];
  const read = f.md_chapters2?.chap ?? f.md_chapters?.chap ?? f.chap;
  const [score, latest] = [f.reviews?.rating ?? f.score, f.md_comics.last_chapter];
  return item(f.md_comics, {
    progress: {
      status, updatedAt: (byRead ? f.read_at ?? f.created_at : f.md_comics.uploaded_at) ?? undefined, score: score ? String(Number(score)) : undefined,
      chapter: read && status !== "planned" ? String(read) : undefined, total: latest ? String(latest) : undefined,
    },
  });
}

export async function listSeries({ user, slug }: Record<string, string>, selected: Record<string, string>, cursor: string | null, ctx: V.Context): Promise<V.SectionContent> {
  const found: any[] = await ctx.http.json(`${API}/user/${encodeURIComponent(user!)}/follows`, { query: { custom_list: slug, media_type: "manga", ...accepted(ctx) }, cacheSeconds: 300 });
  const all = found.filter((f) => f.md_comics);
  const order = ORDERS[selected.sort ?? ""] ?? ((a, b) => (a.type ?? 9) - (b.type ?? 9) || ORDERS.chapter!(a, b));
  const shown = all.filter(allowed(ctx)).filter((f) => !selected.status || String(f.type) === selected.status).sort(order);
  const from = Number(cursor ?? 0);
  if (shown.length) return { component: { type: "series", layout: "compact", items: shown.slice(from, from + AT_ONCE).map((f) => kept(f, selected.sort === "read")) }, cursor: from + AT_ONCE < shown.length ? String(from + AT_ONCE) : null };
  if (all.length) return { component: { type: "text", layout: "page", title: "Nothing to Show", text: selected.status ? "Nothing in this list has that status." : "Your settings hide everything in this list.", icon: "list" } };
  // Such as those with an erotic cover.
  return {
    component: {
      type: "text", layout: "page", title: "Only on the Website", text: "Comick shows this list only to people who are signed in there.", icon: "list",
      button: { title: "Open Comick", icon: "globe", action: { type: "openUrl", url: `${SITE}/user/${user}/list/${slug}` } },
    },
  };
}
