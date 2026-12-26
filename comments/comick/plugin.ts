import type * as V from "../../sdk/vendetta";
import { API, SITE, fetchComments } from "../../shared/comick";
import { TRACKER_SITES } from "../../shared/links";

const HOUR = 3600;
const TYPES: Record<string, string> = { jp: "Manga", kr: "Manhwa", cn: "Manhua", hk: "Manhua", tw: "Manhua" };

const fetchComic = async (id: string, ctx: V.Context) => (await ctx.http.json(`${API}/v1.0/comic/${encodeURIComponent(id)}/`, { cacheSeconds: HOUR })).comic;

/** Compares chapter numbers, so that "07" and "7.0" equal "7". The API also returns the chapters of the volume with that number. */
const isSameNumber = (number: string | null, wanted: string) => number === wanted || (Boolean(number) && Number(number) === Number(wanted));

const plugin: V.CommentsPlugin = {
  async search(query, ctx) {
    const found: any[] = await ctx.http.json(`${API}/v1.0/search/`, { query: { q: query, limit: 10, t: "true" }, cacheSeconds: HOUR });
    // The results also contain people and anime.
    return found.filter((c) => c.hid && (c.media_type ?? "manga") === "manga").map((c) => {
      const names: any[] = c.md_titles ?? [];
      const key: string | undefined = c.md_covers?.[0]?.b2key;
      return {
        id: c.hid,
        title: names.find((t) => t.lang === "en" && t.is_default)?.title ?? c.title,
        otherTitles: [c.title, ...names.map((t) => t.title)],
        // Explicit covers are left out, because the search may show them for unrelated titles.
        cover: key && !["erotica", "pornographic"].includes(c.content_rating) ? `https://meo.comick.pictures/${key.replace(/\.[^.]+$/, "")}-s.jpg` : undefined,
        subtitle: [TYPES[c.country], c.year].filter(Boolean).join(" · "),
      };
    });
  },

  async links(series, ctx) {
    const links = (await fetchComic(series, ctx)).links ?? {};
    const trackers = [
      ["al", "anilist"], ["mal", "my_anime_list"], ["mu", "manga_updates"], ["mb", "mangabaka"], ["ap", "anime_planet"], ["kt", "kitsu"],
    ] as const;
    return trackers.filter(([key]) => links[key]).map(([key, site]) => TRACKER_SITES[site][1](String(links[key])));
  },

  async thread(series, chapter, ctx) {
    if (!chapter) {
      const comic = await fetchComic(series, ctx);
      return { id: `comic/${comic.id}`, newest: `comic/${comic.id}?sort=newest`, url: `${SITE}/comic/${comic.slug}#comments`, count: comic.comment_count };
    }
    const url = `${API}/v1.0/comic/${encodeURIComponent(series)}/chapters`;
    const fetchUploads = async (language?: string) => {
      const { chapters } = await ctx.http.json(
        url, { query: { chap: chapter.number, lang: language, limit: chapter.number ? 100 : 1000, page: 1 }, cacheSeconds: HOUR },
      );
      const matching: any[] = chapters.filter((c: any) => (chapter.number
        ? isSameNumber(c.chap, chapter.number)
        : !c.chap && (chapter.title ? c.title === chapter.title : c.vol === chapter.volume)));
      // The most popular uploads come first.
      matching.sort((a, b) => (b.up_count ?? 0) - (a.up_count ?? 0));
      const volume = chapter.volume ? matching.filter((c) => c.vol === chapter.volume) : [];
      return volume.length ? volume : matching;
    };
    // All uploads in one language share their comments. English has the most comments.
    let uploads = await fetchUploads(chapter.language ?? "en");
    if (!uploads.length) uploads = (await fetchUploads()).sort((a, b) => Number(b.lang === "en") - Number(a.lang === "en"));
    const upload = uploads[0];
    if (!upload) return null;
    const name = upload.chap ? `${upload.hid}-chapter-${upload.chap}-${upload.lang}` : upload.hid;
    return {
      id: `chapter/${upload.id}`, newest: `chapter/${upload.id}?sort=newest`,
      url: `${SITE}/comic/${encodeURIComponent(series)}/${encodeURIComponent(name)}`,
    };
  },

  comments: fetchComments,
};
export default plugin;
