// The contract between Vendetta and a tracker plugin.
// It mirrors core/crates/vendetta-core/src/model. Fields are only ever added.

declare global {
  /** Goes to the app's log. */
  const console: Record<"log" | "warn" | "error", (...values: unknown[]) => void>;
}

export interface Plugin {
  /** Describes a page. Return quickly and leave slow content to `section`. */
  page(ref: PageRef, ctx: Context): Awaitable<Page>;
  /** Fills one section that had no `component`. Called again with the returned `cursor` for more. */
  section(page: PageRef, section: string, selected: Record<string, string>, cursor: string | null, ctx: Context): Awaitable<SectionContent>;
  /** Fill in what the site knows. A `SeriesPage` is for pages that are nothing like others. */
  series(id: string, ctx: Context): Awaitable<SeriesForm | SeriesPage>;
  /** Fills `chapterList` components. */
  chapters?(series: string, language: string, ctx: Context): Awaitable<ChapterUploads>;
  /** Every cover of a series, for the viewer that opens from its cover. In the order you want them. */
  covers?(series: string, ctx: Context): Awaitable<Cover[]>;
  search: {
    filters(ctx: Context): Awaitable<Filter[]>;
    query(query: string, filters: Record<string, FilterValue>, cursor: string | null, ctx: Context): Awaitable<SearchResults>;
  };
  /** Who is signed in. Needed with `auth` in the manifest. */
  account?(ctx: Context): Awaitable<Account>;
  /** Needed with `tracking` in the manifest. The app keeps the device's copy, queues edits and merges conflicts. */
  library?: {
    list(cursor: string | null, ctx: Context): Awaitable<{ entries: LibraryEntry[]; cursor?: string | null }>;
    /** Null when the series isn't in the library. */
    get(id: string, ctx: Context): Awaitable<Tracking | null>;
    /** `current` is what `get` returned just before. */
    save(id: string, tracking: Tracking, current: Tracking | null, ctx: Context): Awaitable<unknown>;
    remove(id: string, ctx: Context): Awaitable<unknown>;
    /** The names of all lists that the reader made on the site. For trackers that keep `lists`. */
    lists?(ctx: Context): Awaitable<string[]>;
  };
}

/**
 * What a plugin with `"kind": "comments"` in its manifest exports. It gives every tracker comments, whatever site that is for.
 * `series` is always what `search` called it, or the id of a tracker under `seriesOf` in the manifest.
 */
export interface CommentsPlugin {
  /** Best first. Fill in `otherTitles`: the app compares all names to find the right one by itself. */
  search(query: string, ctx: Context): Awaitable<SeriesItem[]>;
  /** Pages about the series on other sites. They settle it when several have the same name. */
  links?(series: string, ctx: Context): Awaitable<string[]>;
  /** Where people talk about a chapter, or about the series without one. Null when there is no such chapter. */
  thread(series: string, chapter: ChapterRef | null, ctx: Context): Awaitable<CommentThread | null>;
  comments(thread: string, cursor: string | null, ctx: Context): Awaitable<CommentsPage>;
}
export interface ChapterRef {
  number: string | null;
  /** Only when numbers start again in every volume, or there is no number. */
  volume: string | null;
  /** Only when there is no number. */
  title: string | null;
  /** The reader's language, such as "en", when the tracker says. */
  language: string | null;
}
export interface CommentThread {
  /** What `comments` is called with. Those that most people like come first, if the site can do that. */
  id: string;
  /** The same thread with the newest first. The app asks for it where the manifest says `"sortsComments": true`. */
  newest?: string;
  /** Where to write one. */
  url?: string;
  count?: number;
}
/** In reading order: every comment, then its answers. */
export interface CommentsPage { comments: Comment[]; cursor?: string | null }

type Awaitable<T> = T | Promise<T>;

// ---- What the app gives you ----

export interface Context {
  readonly appVersion: string;
  readonly locale: string;
  /** `own` has what `settings` in the manifest describes, by id. With `hidesGroups`, whoever released a chapter isn't named anywhere. */
  readonly settings: { readonly matureContent: boolean; readonly hidesGroups?: boolean; readonly own: Readonly<Record<string, boolean | string>> };
  readonly http: {
    /**
     * Only hosts from the manifest are reachable, over HTTPS. The app adds the login itself.
     * Statuses outside 200–299 throw an error with `status`.
     */
    request(url: string, options?: RequestOptions): Promise<{ status: number; headers: Record<string, string>; body: string }>;
    json<T = any>(url: string, options?: RequestOptions): Promise<T>;
  };
  /** Keeps a computed value in memory. Callers that arrive together share one computation. */
  memo<T>(key: string, seconds: number, compute: () => Awaitable<T>): Promise<T>;
  /** Only in the code of a single section: what the tracker itself shows. */
  readonly tracker?: {
    section(page: string | PageRef, section: string, selected?: Record<string, string>, cursor?: string | null): Promise<SectionContent>;
    search(query: string, filters?: Record<string, FilterValue>, cursor?: string | null): Promise<SearchResults>;
  };
}

export interface RequestOptions {
  method?: string;
  /** Arrays repeat the key; undefined values are left out. */
  query?: Record<string, string | number | boolean | undefined | null | readonly (string | number)[]>;
  headers?: Record<string, string>;
  body?: string;
  /** Keep a successful GET on the device for this long. */
  cacheSeconds?: number;
  /** For one of many, such as a lookup for every row of a list: they leave a third of your `rateLimits` to whatever is opened meanwhile. */
  canWait?: boolean;
}

// ---- Tracking ----

export interface Account { id: string; name: string; avatar?: string }
export type TrackingStatus = "reading" | "rereading" | "completed" | "onHold" | "dropped" | "planned";
export type Priority = "low" | "medium" | "high";
export interface Tracking {
  status: TrackingStatus;
  /** Label of the last chapter read, such as "12.5". */
  chapter?: string | null;
  volume?: string | null;
  score?: number | null;
  // Fill in what is under `keeps` in the manifest's `tracking`. In `save`, null and empty stand for something that the reader
  // took away. Undefined comes from older apps, which know nothing about it: leave it as it is.
  /** "2026-03-18", or "2026-03" and "2026" when the site knows no more. */
  startedAt?: string | null;
  finishedAt?: string | null;
  /** How many times the reader read it again. */
  rereads?: number | null;
  note?: string | null;
  /** Others don't see it in the reader's library. */
  private?: boolean;
  /** The names of the reader's own lists that it is in. A name that the site doesn't know yet is a new list. */
  lists?: string[];
  priority?: Priority | null;
}
/** `tracking` in the manifest. */
export interface TrackingOptions {
  statuses: TrackingStatus[];
  score?: { min: number; max: number; step: number };
  volumes?: boolean;
  /** What else the site has a place for. The app doesn't ask for anything that isn't here. */
  keeps?: ("startedAt" | "finishedAt" | "rereads" | "note" | "private" | "lists" | "priority")[];
  /** A series can be in one of the reader's lists at most. */
  oneList?: boolean;
  /** Others can read notes, which the app then says. */
  openNotes?: boolean;
}
export interface LibraryEntry {
  /** `chapter` and `updatedAt` describe the newest release. */
  item: SeriesItem;
  tracking: Tracking;
  /** ISO 8601 */
  updatedAt?: string;
  /** ISO 8601. When the progress last changed. */
  readAt?: string;
  /** ISO 8601. When the reader added it. */
  addedAt?: string;
}

// ---- Pages ----

export interface PageRef { id: string; title?: string; params?: Record<string, string> }
export interface Page {
  title?: string; tabs?: Choice[]; sections: Section[];
  /** On the page of an author: the id of the section with all their works. Readers can follow them then, and the app says when there is a new one. */
  follow?: string;
}
export interface Choice { id: string; title: string }

export interface Section {
  id: string;
  title?: string;
  /** How many there are, after the title. */
  count?: string;
  /** Marks a heading in styles where those are strips. For one or two on a page. */
  accent?: Color;
  subtitle?: string;
  selectors?: Selector[];
  seeAll?: Action;
  /** One of the page's tabs. Without it, the section sits above the tabs. */
  tab?: string;
  /** The shape that its content will have. Otherwise `rail`. */
  placeholder?: Shape;
  /** Content you already have. Without it, the app calls `section`. */
  component?: Component;
  /** Draws it in another of the app's styles than the rest of the page. */
  style?: Style;
  /** Left out until a reader adds it on the page's edit screen. */
  optional?: boolean;
  /** It has a `cursor` for as long as someone scrolls. It always goes last, and there should be one at most. Lists elsewhere get a button for more. */
  endless?: boolean;
}
/**
 * How the app draws components. `theme.style` in the manifest is for all pages. Every component works in every style, and readers can pick another.
 * - `round`: covers with titles below, capsules, filled boxes. Like Comick.
 * - `square`: series in bordered boxes, with type, status and score on the cover; square buttons, underlined tabs. Like MangaBaka.
 * - `poster`: titles on the covers, large numbers in rankings, series pages with a wide picture. Like Webtoon and Manta.
 * - `soft`: filled boxes with large corners, headers in the middle. Like Kakao and Tappytoon.
 * - `banner`: a wide picture with the title, and the cover standing over its edge; tabs in a strip. Like AniList and Kitsu. Give the header `art`.
 * - `index`: dense, headings as strips, striped lists, scores on covers. Like MangaUpdates and Shikimori.
 * - `outline`: thin lines, choices with a tint, a soft glow at the top. Like Hikka.
 */
export type Style = "round" | "square" | "poster" | "soft" | "banner" | "index" | "outline" | (string & {});
export interface Selector {
  id: string;
  options: Choice[];
  selected?: string;
  /**
   * `chips` are loose, and tapping the chosen one goes back to the first option, which isn't shown: make that one "All".
   * `heading` replaces the section's title, such as "Trending" and "New" next to each other.
   * `search` is a field to type in: `selected` has the text. Its only option is `{ id: "", title: "Search the forum" }`, for the empty field.
   */
  style?: "tabs" | "menu" | "chips" | "heading" | "search";
}
export interface SectionContent { component: Component; cursor?: string | null }

/**
 * What a tracker knows about a series. The app makes the page: it picks the components, the headings in the reader's language, the tabs and
 * the order. Nearly everything is optional, and what is missing takes no room.
 */
export interface SeriesForm extends SeriesInfo {
  /** For the headings, such as "uk". Only for trackers that show everything in the language of their site; otherwise it is the app's. */
  language?: string;
  // The header
  /** In the language it was made in, or another name. */
  otherTitle?: string;
  /** Country of `otherTitle`: two letters. */
  flag?: string;
  /** All names, by language. */
  names?: ChipGroup[];
  /** A wide picture, for styles with one across the page. */
  art?: string;
  /** Such as "Manhwa". */
  kind?: Chip;
  /** Whom it is for, such as "Seinen". */
  audience?: Chip[];
  status?: Publication;
  /** The site's own word for it, when the app's isn't good enough. */
  statusText?: string;
  /** What it is rated, such as "erotica". */
  warning?: string;
  licensed?: boolean;
  /** Years. */
  started?: string;
  ended?: string;
  /** Instead of the years, such as whole dates. */
  published?: string;
  /** More to know at first sight. Only some styles show them. */
  highlights?: Chip[];
  /** With pictures, they get a section of their own. */
  writers?: Person[];
  artists?: Person[];
  /** The ones for the website and for sharing come from `url`. */
  buttons?: ActionButton[];

  // Numbers
  score?: { value: string; /** With more digits, for where it says how it came about. */ exact?: string; votes?: number; /** Without weighting, if that is something else. */ average?: string; /** In the order to show them in. */ counts?: { label: string; count: number }[]; note?: string };
  /** What several sites think of it. */
  ratings?: Stat[];
  rank?: number;
  readers?: number;
  /** All there will be. */
  chapterCount?: number;
  volumeCount?: number;
  /** When they aren't just the numbers of them, such as "12.5". */
  finalChapter?: string;
  finalVolume?: string;
  numbers?: Stat[];
  /** How many have it on which of their lists. `title` instead of the app's word, or for a list without a `status`. */
  lists?: { status?: TrackingStatus; title?: string; count: number }[];

  // The rest
  /** `||` hides what gives something away. */
  description?: string;
  genreLinks?: Chip[];
  /** Facts that nothing else here is for. Rows without a value are left out. */
  details?: MetadataRow[];
  tags?: Chip[];
  /** Tags that give something of the story away. They only show after a tap. */
  spoilerTags?: Chip[];
  /** Instead of `tags`. */
  tagGroups?: ChipGroup[];
  /** A few pages, to see what it looks like. Give `full`, and leave out what gives something away. */
  samples?: Picture[];
  characters?: Person[];
  links?: MetadataRow[];
  /** Instead of `links`, in columns. */
  linkGroups?: ChipGroup[];
  related?: SeriesItem[];
  recommended?: SeriesItem[];
  alike?: SeriesItem[];
  reviews?: Comment[];
  /** Languages that the tracker has chapters in. The app calls `chapters`. */
  chapters?: string[];

  /** What is different about some of the parts. */
  parts?: Partial<Record<SeriesPart, SeriesPartOptions>>;
  /** What only this tracker has. */
  extras?: Section[];
  /** Parts above the tabs. Otherwise `numbers` and `ratings`. */
  above?: (SeriesPart | (string & {}))[];
  /** Only to have another order than usual, or parts that don't show by themselves: `scores`. Ids of `extras` can be in it. */
  tabs?: { id: string; title?: string; parts: (SeriesPart | (string & {}))[] }[];
}
export type SeriesPart =
  | "numbers" | "ratings" | "description" | "samples" | "characters" | "authors" | "details" | "tags" | "scores" | "lists" | "links"
  | "chapters" | "releases" | "covers" | "related" | "recommended" | "alike" | "reviews" | "comments";
export interface SeriesPartOptions {
  /** The app asks `section` for this id later. For what takes another request. */
  load?: string;
  title?: string;
  count?: string;
  subtitle?: string;
  accent?: Color;
  selectors?: Selector[];
  seeAll?: Action;
  shows?: "rail" | "grid" | "list";
}

export interface SeriesPage { info: SeriesInfo; page: Page }
export interface SeriesInfo {
  id: string;
  title: string;
  altTitles?: string[];
  authors?: string[];
  cover?: string;
  url?: string;
  latestChapter?: string;
  /** How its pages are meant to be read; `vertical` is one long strip. Readers can change it. */
  reading?: "rightToLeft" | "leftToRight" | "vertical";
  mature?: boolean;
  /** Like in `SeriesItem`. */
  genres?: string[];
  country?: string;
  titles?: Titles;
}

export interface Cover {
  /** As large as you have it. */
  image: string;
  /** A smaller copy, about 500 pixels wide. */
  thumbnail?: string;
  /** Which one it is, such as "Volume 4 · Korean". */
  label?: string;
}

/** Every upload in one language, newest chapter first. The app merges uploads of the same chapter. */
export interface ChapterUploads {
  uploads: Upload[];
  /** Numbers start again at 1 in every volume. */
  volumesRestart?: boolean;
}
export interface Upload {
  id: string;
  /** A label such as "12.5" */
  number?: string;
  volume?: string;
  title?: string;
  /** With a `page`, the app offers what else is from them. */
  groups?: (string | ReleaseGroup)[];
  /** From the publisher rather than from fans. */
  official?: boolean;
  /** ISO 8601 in UTC, as `Date.toISOString()` writes it. */
  releasedAt?: string;
  url?: string;
  stats?: Stat[];
}

/** Whoever made a release. */
export interface ReleaseGroup { name: string; page?: PageRef }

// ---- Components ----

/**
 * Each says what is in it. `layout` is how it is laid out, and the style how it looks. Leave out what you don't have: it isn't drawn then.
 * With a `fallback`, a component can be one that older versions of the app don't know.
 */
export type Component = {
  /** What versions of the app draw that don't know this one. */
  fallback?: Component;
} & (
  /** Series, in any way there is to list them. `items`, or `groups` with a heading each, such as days. */
  | {
      type: "series"; items?: SeriesItem[]; groups?: SeriesGroup[];
      /** Otherwise `rail`. */
      layout?: SeriesLayout;
      /** For `rail`: how large the covers are, and whether they are numbered. */
      size?: "small" | "medium" | "large"; ranked?: boolean;
      /** For `columns`: how many are in one. Otherwise 3. */
      rows?: number;
      /** For `updates`: a heading for each day. */
      days?: boolean;
      /** Instead of `items`: the app fills it in from the reader's library, and hides the section while there is nothing to show. */
      library?: "newChapters" | "history" | "leftAlone";
    }
  /** Things made of several series, each with a few covers. `list` has room for who made it and what they say. `tiles` are wide, for a handful of things to browse by. */
  | { type: "collections"; items: Collection[]; layout?: "rail" | "grid" | "list" | "tiles" }
  /** Places to go to. `cards` are pictures with the title on them, `slim` ones are low and as wide as the screen, and `articles` have room for a text. `items` is short for one group. */
  | { type: "links"; items?: Link[]; groups?: LinkGroup[]; layout?: "list" | "cards" | "slim" | "articles" }
  /** `row` goes sideways, `columns` puts two next to each other. Shows `limit` of each group before "+N". `items` is short for one group. */
  | { type: "chips"; items?: Chip[]; groups?: ChipGroup[]; layout?: "wrap" | "row" | "columns"; limit?: number }
  /** Some styles show `facts` and `people`, others `badges` and `details`: give both. */
  | {
      type: "header"; title: string; subtitle?: string; cover?: string; badges?: Badge[]; details?: string[];
      facts?: Chip[]; people?: Chip[];
      /** Country of the subtitle: two letters. */
      flag?: string;
      /** All names, by language. */
      titles?: ChipGroup[];
      /** A wide picture, for styles with one across the page. */
      art?: string;
    }
  /** Characters or authors, with pictures. */
  | { type: "people"; items: Person[]; layout?: "rail" | "grid" }
  /**
   * `strip` is for up to four, `sites` for what several sites think, with their icons, and `boxes` for large ones with their `growth`.
   * The others draw each `amount`: `bars`, `columns` for up to twelve in an order, such as scores, and `stack` for parts of a whole.
   */
  | { type: "numbers"; items: Stat[]; layout?: "strip" | "sites" | "boxes" | "bars" | "columns" | "stack" }
  /** Names and what belongs to them. */
  | { type: "facts"; rows: MetadataRow[] }
  /** `box` is something to know, next to what the page is about. `page` says why there is nothing else. */
  | { type: "text"; text?: string; title?: string; icon?: Icon; button?: ActionButton; tone?: "plain" | "info" | "good" | "warning"; layout?: "plain" | "box" | "page" }
  /** Stands at the top of a page and says what it is about, such as a list that someone made. `note` is such as "16 series · 4 followers". */
  | { type: "text"; layout: "intro"; title: string; text?: string; image?: string; /** The image is of something for adults only. */ mature?: boolean; /** Who made it. */ by?: Chip[]; note?: string; /** ISO 8601 */ updatedAt?: string; buttons?: ActionButton[] }
  /**
   * `thread` is in reading order: every comment, then its answers. `votes` is for opinions of a sentence, with their `likes` in front.
   * `reviews` has a box for each, and `cards` go sideways and lead to their `series`.
   */
  | { type: "comments"; items: Comment[]; layout?: "thread" | "votes" | "reviews" | "cards" }
  /** Covers and other pictures of one series. */
  | { type: "pictures"; items: Picture[]; layout?: "rail" | "grid" }
  | { type: "buttons"; buttons: ActionButton[] }
  /** The app calls `chapters` for the reader's language, which must be one of `languages`. */
  | { type: "chapters"; series: string; languages: string[] }
);

/**
 * Sideways: `rail` for covers, `large` for one card at a time, `full` from edge to edge with a counter, `focus` with the cover in the middle
 * larger than its neighbours, and `columns` of a few numbered rows. Down the page: `grid` for covers, and rows that are `compact`, `rows` with
 * a large cover and more about each, `ranking` with a number in front, or `updates` with the chapter and its age.
 */
export type SeriesLayout = "rail" | "large" | "full" | "focus" | "columns" | "grid" | "compact" | "rows" | "ranking" | "updates";
/** What stands there while a section loads: the `layout` of series, or any other component without its content. The app fills it with grey bars. */
export type Shape = SeriesLayout | "none" | (Component extends infer C ? (C extends { type: string } ? Partial<Omit<C, "type">> & Pick<C, "type"> : never) : never);
export interface SeriesGroup { title: string; subtitle?: string; items: SeriesItem[] }

export interface SeriesItem {
  id: string;
  title: string;
  /** In the language it was made in. Shows below the title in lists. */
  originalTitle?: string;
  /** To find library entries by. Not shown. */
  otherTitles?: string[];
  cover?: string;
  subtitle?: string;
  description?: string;
  badges?: Badge[];
  stats?: Stat[];
  tags?: string[];
  /** All of them, by their titles in the search filter called `genres`. Readers can give each a colour. */
  genres?: string[];
  chapter?: string;
  /** Who released `chapter`. Only `updates` shows them. */
  by?: Chip[];
  /** ISO 8601 */
  updatedAt?: string;
  /** For adults only. Readers can have its cover blurred in lists. */
  mature?: boolean;
  /** Such as "Manhwa". Styles with facts on covers show this, `status` and `score`. */
  kind?: string;
  status?: Publication;
  score?: string;
  /** Why it is in this list, such as "976 readers". */
  note?: string;
  /** Places it moved up in a ranking, or down when below 0. */
  change?: number;
  /** Its place in the site's own ranking. `ranked` lists count by themselves without it. */
  rank?: number;
  /** What it is to the series whose page it is on, such as "Sequel". */
  relation?: string;
  /** The same for the app itself, which collects the sequels of what someone has finished. */
  relationKind?: RelationKind;
  /** Among `recommended`: how many readers stand behind it. The app adds them up for its own suggestions. */
  votes?: number;
  /** Where it was made: two letters, such as "KR". Readers choose the language of titles for each. */
  country?: string;
  titles?: Titles;
  /** In a list that someone made: how far they are with it. Rows show it, with `chapter` and `total` as "12 / 40". */
  progress?: { status?: TrackingStatus; chapter?: string; /** The latest chapter there is. */ total?: string; score?: string; /** When its latest chapter came out or when they last read it, as on the site. ISO 8601 */ updatedAt?: string };
  /** In library entries: facts to filter by, such as `{ Type: "Manhwa" }`. The app makes a menu for each name. */
  facets?: Record<string, string>;
}
/** The same title in the ways that readers can choose between. Leave out what you aren't sure of: `title` stands there then. */
export interface Titles {
  english?: string;
  /** Such as "Sousou no Frieren". */
  romanized?: string;
  /** In the letters of where it was made. */
  original?: string;
}
export type RelationKind = "sequel" | "prequel" | "sideStory" | "spinOff" | "parent" | "alternative" | "adaptation" | "other";
export type Publication = "releasing" | "completed" | "hiatus" | "cancelled" | "upcoming";
export interface Badge { text: string; accent?: Color }
export interface Stat {
  /** As it is written. Only `amount` can do without. */
  value?: string;
  /** What it counts, or the name of the site it is from. */
  label?: string;
  icon?: Icon;
  /** Address of a small square picture, such as a site's icon. */
  image?: string;
  note?: string;
  /** Opens when the number is tapped. */
  scores?: Scores;
  /** Places a rank moved up, or down when below 0. */
  change?: number;
  /** How it moved, with a sign, such as "+8.4%". */
  growth?: string;
  /** For bars. */
  amount?: number;
  accent?: Color;
  action?: Action;
}
/** How a rating came about. */
export interface Scores {
  main: string;
  /** Without weighting, if that is something else. */
  average?: string;
  /** Highest first. */
  counts: { label: string; count: number }[];
  note?: string;
}
export interface Chip {
  text: string;
  icon?: Icon;
  /** Address of a small square picture, such as a site's icon. PNG, JPEG, WebP or ICO. A metadata row with several of these shows only the pictures. */
  image?: string;
  /** Country whose flag goes with it: two letters, such as "KR". */
  flag?: string;
  accent?: Color;
  /** Smaller, before the text, such as what a tag belongs to. */
  detail?: string;
  /** How much it matters: 1 to 3. */
  weight?: number;
  /** After the text, such as how many people chose a tag. */
  count?: string;
  action?: Action;
}
export interface ChipGroup { title?: string; chips: Chip[] }
export interface Collection {
  title: string;
  subtitle?: string;
  /** Such as "16 series". */
  note?: string;
  /** Addresses of a few covers: 3, or 5 to 7 for `tiles`. */
  covers?: string[];
  /** Whether one of them is of a series for adults only. */
  mature?: boolean;
  /** Who made it and what they say. Only `list` shows them. */
  author?: string;
  avatar?: string;
  text?: string;
  createdAt?: string;
  stats?: Stat[];
  accent?: Color;
  action: Action;
}
export interface Person {
  name: string;
  image?: string;
  /** Such as "Main" or "Story & Art". */
  detail?: string;
  note?: string;
  action?: Action;
}
export interface Link {
  title: string;
  subtitle?: string;
  icon?: Icon;
  image?: string;
  /** On the right, such as a count. */
  note?: string;
  /** How an article begins. */
  text?: string;
  /** Who published it. */
  source?: string;
  /** ISO 8601 */
  createdAt?: string;
  /** The image is of something for adults only. Readers can have it blurred. */
  mature?: boolean;
  action: Action;
}
export interface LinkGroup { title?: string; links: Link[] }
export interface Picture {
  image: string;
  caption?: string;
  flag?: string;
  /** The same as large as there is. Tapping one with this opens it and its neighbours; otherwise the covers of the series open. */
  full?: string;
}
export interface ActionButton { title: string; icon?: Icon; prominent?: boolean; action: Action }
export interface MetadataRow { label: string; value?: string; chips?: Chip[] }
/** What someone wrote: a comment, an answer to one, or a review. */
export interface Comment {
  author: string;
  avatar?: string;
  title?: string;
  /** May have simple Markdown. What is between `||` stays hidden until it is tapped, here as in descriptions. */
  text?: string;
  /** Already formatted, such as "8/10". */
  score?: string;
  /** Scores for parts of it, such as "Drawing" and "9". */
  parts?: { label: string; value: string }[];
  opinion?: "positive" | "neutral" | "negative";
  /** The site's own word for it. */
  opinionText?: string;
  /** How far the writer is, such as "Completed". */
  status?: string;
  createdAt?: string;
  likes?: number;
  /** Instead of `likes`, for sites that count both. */
  upvotes?: number;
  downvotes?: number;
  /** How many answered. */
  replies?: number;
  /** `aspect` is width divided by height. */
  images?: { url: string; aspect?: number }[];
  /** 0, or how far down it answers another one. */
  depth?: number;
  /** What it is about, when the list mixes several. */
  series?: SeriesItem;
}

export type Action =
  | { type: "openSeries"; id: string }
  | { type: "openPage"; page: PageRef }
  | { type: "openSearch"; query?: string; filters?: Record<string, FilterValue> }
  | { type: "openUrl"; url: string }
  | { type: "share"; url: string };

/** Unknown icons are simply not drawn. */
export type Icon =
  | "home" | "clock" | "star" | "heart" | "bookmark" | "trophy" | "book" | "link" | "share" | "globe" | "flame"
  | "sparkles" | "calendar" | "person" | "chat" | "list" | "play" | "check" | "warning" | "search" | "chart" | "thumbsUp"
  | "compass" | "crown" | "pause" | "seal" | "pencil" | "shuffle" | "info" | "stack" | "news" | "up" | "down" | "grid" | "scale";

/** A colour token from the manifest's theme, including your own. */
export type Color =
  | "background" | "card" | "fill" | "border" | "text" | "mutedText" | "primary" | "onPrimary" | "link"
  | "destructive" | "positive"
  /** Behind the top of the first page of a tab, and the text on it. */
  | "bar" | "onBar"
  /** For marks of a status in the library. Usually made from the others. */
  | "reading" | "planned" | "completed" | "onHold" | "dropped" | (string & {});

// ---- Search ----

export interface SearchResults { items: SeriesItem[]; cursor?: string | null; /** What to know about these, such as that the site only gives the first hundred. */ note?: string }
export interface FilterOption { id: string; title: string; group?: string }
export type Filter =
  | { type: "text"; id: string; title: string }
  /** The first option is the default and is never sent. */
  | { type: "select"; id: string; title: string; options: FilterOption[] }
  | { type: "multiSelect"; id: string; title: string; options: FilterOption[]; canExclude?: boolean }
  | { type: "toggle"; id: string; title: string }
  | { type: "range"; id: string; title: string; min: number; max: number; step?: number }
  | { type: "note"; text: string };
export type FilterValue =
  | { type: "text"; value: string }
  | { type: "select"; value: string }
  | { type: "multiSelect"; include?: string[]; exclude?: string[] }
  | { type: "toggle"; value: boolean }
  | { type: "range"; min?: number | null; max?: number | null };
