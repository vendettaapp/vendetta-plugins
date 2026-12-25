import type * as V from "../../sdk/vendetta";
import { API, SITE } from "../../shared/comick";
import { optional } from "../../shared/missing";
import { compact } from "../../shared/numbers";
import { HOUR } from "../../shared/time";
import { DEMOGRAPHICS, MATURE_GENRES, allowed, isMature, mature } from "./api";
import { genreList, image, item } from "./mapping";

// Lists of series that people made. Not in Comick's documentation, but the public ones are open to everyone like the rest.

const count = (n: number, one: string, more = `${one}s`) => `${compact(n)} ${n === 1 ? one : more}`;
const facts = (l: any) => [count(l.follows_count ?? 0, "series", "series"), l.follow_count && count(l.follow_count, "follower")].filter(Boolean).join(" · ");
const open = (l: any): V.Action => ({ type: "openPage", page: { id: "list", title: l.title, params: { user: l.user_id, slug: l.slug } } });
export const listCard = (l: any): V.Link => ({
  title: l.title, subtitle: l.follows_count ? count(l.follows_count, "series", "series") : undefined, image: l.cover ? image(l.cover) : undefined, mature: isMature(l), action: open(l),
});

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
  const links = found.filter(allowed(ctx)).filter((l) => l.follows_count).map((l): V.Link => ({ ...listCard(l), subtitle: undefined, source: facts(l), createdAt: l.updated_at }));
  if (!links.length && page === 1) return { component: { type: "text", layout: "page", title: "No Lists Found", text: "Try another search or fewer filters.", icon: "list" } };
  return { component: { type: "links", layout: "articles", items: links }, cursor: found.length === 60 ? String(page + 1) : null };
}

const ofUser = (user: string, ctx: V.Context): Promise<any[]> =>
  ctx.http.json(`${API}/list/list`, { query: { user_id: user, limit: 100, media_type: "manga", ...accepted(ctx) }, cacheSeconds: HOUR });

export async function listSection(id: string, { user, slug }: Record<string, string>, ctx: V.Context): Promise<V.SectionContent> {
  if (id === "listSeries") {
    const found: any[] = await ctx.http.json(`${API}/user/${encodeURIComponent(user!)}/follows`, { query: { custom_list: slug, media_type: "manga", ...accepted(ctx) }, cacheSeconds: 300 });
    const comics = found.map((f) => f.md_comics).filter(Boolean);
    const items = comics.filter(allowed(ctx)).map((c) => item(c));
    if (items.length) return { component: { type: "series", layout: "grid", items } };
    if (comics.length) return { component: { type: "text", layout: "page", title: "Nothing to Show", text: "Your settings hide everything in this list.", icon: "list" } };
    // Such as those with an erotic cover.
    return {
      component: {
        type: "text", layout: "page", title: "Only on the Website", text: "Comick shows this list only to people who are signed in there.", icon: "list",
        button: { title: "Open Comick", icon: "globe", action: { type: "openUrl", url: `${SITE}/user/${user}/list/${slug}` } },
      },
    };
  }
  const all = await optional(ofUser(user!, ctx), []);
  if (id === "listAbout") {
    const list = all.find((l) => l.slug === slug);
    const maker = await optional(ctx.http.json(`${API}/user/${encodeURIComponent(user!)}`, { cacheSeconds: HOUR }), null);
    const name = maker?.traits?.username;
    const text = [list?.description?.trim(), [name && `By ${name}`, list && facts(list)].filter(Boolean).join(" · ")].filter(Boolean).join("\n\n");
    return { component: { type: "text", text: text || "A custom list on Comick" } };
  }
  const links = all.filter((l) => l.slug !== slug && l.follows_count).filter(allowed(ctx)).map((l) => listCard({ ...l, user_id: user }));
  return { component: { type: "links", layout: "cards", groups: links.length ? [{ title: "More Lists by the Same Person", links }] : [] } };
}
