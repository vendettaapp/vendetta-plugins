import type * as V from "../../sdk/vendetta";
import { API, SITE, comments } from "../../shared/comick";
import { TRACKERS } from "../../shared/links";

const HOUR = 3600;
const KINDS: Record<string, string> = { jp: "Manga", kr: "Manhwa", cn: "Manhua", hk: "Manhua", tw: "Manhua" };

const find = async (id: string, ctx: V.Context) => (await ctx.http.json(`${API}/v1.0/comic/${encodeURIComponent(id)}/`, { cacheSeconds: HOUR })).comic;

/** The site also returns the chapters of a volume with that number. "07" and "7.0" are 7. */
const isNumber = (one: string | null, other: string) => one === other || (Boolean(one) && Number(one) === Number(other));

const plugin: V.CommentsPlugin = {
  async search(query, ctx) {
    const found: any[] = await ctx.http.json(`${API}/v1.0/search/`, { query: { q: query, limit: 10, t: "true" }, cacheSeconds: HOUR });
    // Some are people, and some are anime.
    return found.filter((c) => c.hid && (c.media_type ?? "manga") === "manga").map((c) => {
      const names: any[] = c.md_titles ?? [];
      const key: string | undefined = c.md_covers?.[0]?.b2key;
      return {
        id: c.hid,
        title: names.find((t) => t.lang === "en" && t.is_default)?.title ?? c.title,
        otherTitles: [c.title, ...names.map((t) => t.title)],
        // Whoever looks for something else shouldn't come across these.
        cover: key && !["erotica", "pornographic"].includes(c.content_rating) ? `https://meo.comick.pictures/${key.replace(/\.[^.]+$/, "")}-s.jpg` : undefined,
        subtitle: [KINDS[c.country], c.year].filter(Boolean).join(" · "),
      };
    });
  },

  async links(series, ctx) {
    const links = (await find(series, ctx)).links ?? {};
    const known = [["al", "anilist"], ["mal", "my_anime_list"], ["mu", "manga_updates"], ["mb", "mangabaka"], ["ap", "anime_planet"], ["kt", "kitsu"]] as const;
    return known.filter(([key]) => links[key]).map(([key, site]) => TRACKERS[site][1](String(links[key])));
  },

  async thread(series, chapter, ctx) {
    if (!chapter) {
      const c = await find(series, ctx);
      return { id: `comic/${c.id}`, newest: `comic/${c.id}?sort=newest`, url: `${SITE}/comic/${c.slug}#comments`, count: c.comment_count };
    }
    const all = `${API}/v1.0/comic/${encodeURIComponent(series)}/chapters`;
    const load = async (lang?: string) => {
      const { chapters } = await ctx.http.json(all, { query: { chap: chapter.number, lang, limit: chapter.number ? 100 : 1000, page: 1 }, cacheSeconds: HOUR });
      const same: any[] = chapters.filter((c: any) => (chapter.number ? isNumber(c.chap, chapter.number) : !c.chap && (chapter.title ? c.title === chapter.title : c.vol === chapter.volume)));
      // Those that most people read come first.
      same.sort((a, b) => (b.up_count ?? 0) - (a.up_count ?? 0));
      const volume = chapter.volume ? same.filter((c) => c.vol === chapter.volume) : [];
      return volume.length ? volume : same;
    };
    // All uploads in one language share their comments. English is where most people talk.
    let found = await load(chapter.language ?? "en");
    if (!found.length) found = (await load()).sort((a, b) => Number(b.lang === "en") - Number(a.lang === "en"));
    const it = found[0];
    if (!it) return null;
    const name = it.chap ? `${it.hid}-chapter-${it.chap}-${it.lang}` : it.hid;
    return { id: `chapter/${it.id}`, newest: `chapter/${it.id}?sort=newest`, url: `${SITE}/comic/${encodeURIComponent(series)}/${encodeURIComponent(name)}` };
  },

  comments,
};
export default plugin;
