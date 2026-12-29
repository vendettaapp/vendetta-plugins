// The contract between Vendetta and a tracker plugin.
// It mirrors core/crates/vendetta-core/src/model. Fields are never renamed or removed.

declare global {
  /** Writes to the app's log. */
  const console: Record<"log" | "warn" | "error", (...values: unknown[]) => void>;
}

export interface Plugin {
  /** Returns the layout of a page. It should return quickly and leave slow content to `section`. */
  page(ref: PageRef, ctx: Context): Awaitable<Page>;
  /** Loads the content of a section without a `component`. The app passes the returned `cursor` to load more. */
  section(page: PageRef, section: string, selected: Record<string, string>, cursor: string | null, ctx: Context): Awaitable<SectionContent>;
  /** Returns the data of a series, from which the app builds the page. A `SeriesPage` is only for pages that need a completely different layout. */
  series(id: string, ctx: Context): Awaitable<SeriesForm | SeriesPage>;
  /** Returns the uploads for `chapters` components. */
  chapters?(series: string, language: string, ctx: Context): Awaitable<ChapterUploads>;
  /** Returns all covers of a series in the order in which the cover viewer shows them. */
  covers?(series: string, ctx: Context): Awaitable<Cover[]>;
  /** Returns the entries of the people whom the user follows for a series, without the user's own. Only called with `friends` in the manifest's `tracking`. */
  friends?(series: string, ctx: Context): Awaitable<Friend[]>;
  search: {
    filters(ctx: Context): Awaitable<Filter[]>;
    query(query: string, filters: Record<string, FilterValue>, cursor: string | null, ctx: Context): Awaitable<SearchResults>;
  };
  /** Returns the signed-in user. Required if the manifest has `auth`. */
  account?(ctx: Context): Awaitable<Account>;
  /** Required if the manifest has `tracking`. The app stores a local copy, queues edits and merges conflicts. */
  library?: {
    list(cursor: string | null, ctx: Context): Awaitable<{ entries: LibraryEntry[]; cursor?: string | null }>;
    /** Returns null if the series isn't in the library. */
    get(id: string, ctx: Context): Awaitable<Tracking | null>;
    /** `current` is the entry that `get` returned immediately before. */
    save(id: string, tracking: Tracking, current: Tracking | null, ctx: Context): Awaitable<unknown>;
    remove(id: string, ctx: Context): Awaitable<unknown>;
    /** Returns the names of the user's custom lists. For trackers that have `lists` in `keeps`. */
    lists?(ctx: Context): Awaitable<string[]>;
  };
}

/**
 * The default export of a plugin with `"kind": "comments"` in its manifest. It provides comments for every tracker.
 * `series` is the id that `search` returned, or the id of a tracker that is listed in `seriesOf` in the manifest.
 */
export interface CommentsPlugin {
  /** Returns the best matches first. The app compares all titles to find the right series, so `otherTitles` should be filled in. */
  search(query: string, ctx: Context): Awaitable<SeriesItem[]>;
  /** Returns addresses of the series on other sites. The app uses them to tell series with the same title apart. */
  links?(series: string, ctx: Context): Awaitable<string[]>;
  /** Returns the thread of a chapter, or of the series if `chapter` is null. Returns null if there is no thread. */
  thread(series: string, chapter: ChapterRef | null, ctx: Context): Awaitable<CommentThread | null>;
  comments(thread: string, cursor: string | null, ctx: Context): Awaitable<CommentsPage>;
}
export interface ChapterRef {
  number: string | null;
  /** Only set if chapter numbers restart in every volume or the chapter has no number. */
  volume: string | null;
  /** Only set if the chapter has no number. */
  title: string | null;
  /** The language of the chapter, such as "en", if the tracker returns it. */
  language: string | null;
}
export interface CommentThread {
  /** The id that is passed to `comments`. It should sort by likes if the site supports that. */
  id: string;
  /** The id of the same thread sorted by newest. Only used if the manifest has `"sortsComments": true`. */
  newest?: string;
  /** The address where the user can write a comment. */
  url?: string;
  count?: number;
}
/** Comments in reading order: every comment is followed by its replies. */
export interface CommentsPage { comments: Comment[]; cursor?: string | null }

type Awaitable<T> = T | Promise<T>;

// ---- Context ----

export interface Context {
  readonly appVersion: string;
  readonly locale: string;
  /** `own` contains the values of the plugin's settings by id. If `hidesGroups` is true, the groups that released chapters must not be shown. */
  readonly settings: { readonly matureContent: boolean; readonly hidesGroups?: boolean; readonly own: Readonly<Record<string, boolean | string>> };
  readonly http: {
    /**
     * Sends a request over HTTPS. Only hosts from the manifest are allowed, and the app adds the login.
     * Statuses outside 200–299 throw an error that has the property `status`.
     */
    request(url: string, options?: RequestOptions): Promise<{ status: number; headers: Record<string, string>; body: string }>;
    json<T = any>(url: string, options?: RequestOptions): Promise<T>;
  };
  /** Caches a computed value in memory. Simultaneous calls with the same key share one computation. */
  memo<T>(key: string, seconds: number, compute: () => Awaitable<T>): Promise<T>;
  /** The content of the tracker. Only available in the code of a custom section. */
  readonly tracker?: {
    section(page: string | PageRef, section: string, selected?: Record<string, string>, cursor?: string | null): Promise<SectionContent>;
    search(query: string, filters?: Record<string, FilterValue>, cursor?: string | null): Promise<SearchResults>;
  };
}

export interface RequestOptions {
  method?: string;
  /** An array repeats the key. Undefined and null values are left out. */
  query?: Record<string, string | number | boolean | undefined | null | readonly (string | number)[]>;
  headers?: Record<string, string>;
  body?: string;
  /** How long a successful GET request is cached on the device. */
  cacheSeconds?: number;
  /** For low-priority requests, such as one per row of a list. They leave a third of `rateLimits` free for pages that the user opens meanwhile. */
  canWait?: boolean;
}

// ---- Tracking ----

export interface Account { id: string; name: string; avatar?: string }
export type TrackingStatus = "reading" | "rereading" | "completed" | "onHold" | "dropped" | "planned";
export type Priority = "low" | "medium" | "high";
export interface Tracking {
  status: TrackingStatus;
  /** The label of the last read chapter, such as "12.5". */
  chapter?: string | null;
  volume?: string | null;
  score?: number | null;
  // The following fields are only used if they are listed in `keeps` in the manifest. In `save`, null and empty values mean that the user
  // cleared the field. Undefined comes from older versions of the app and must not change the value on the site.
  /** "2026-03-18", or "2026-03" and "2026" for partial dates. */
  startedAt?: string | null;
  finishedAt?: string | null;
  /** The number of times the user has reread the series. */
  rereads?: number | null;
  note?: string | null;
  /** Whether the entry is hidden from other users of the site. */
  private?: boolean;
  /** The names of the custom lists that contain the series. `save` creates lists that don't exist yet. */
  lists?: string[];
  priority?: Priority | null;
}
/** The type of `tracking` in the manifest. */
export interface TrackingOptions {
  statuses: TrackingStatus[];
  score?: { min: number; max: number; step: number };
  volumes?: boolean;
  /** The additional fields that the site supports. The app only offers these. */
  keeps?: ("startedAt" | "finishedAt" | "rereads" | "note" | "private" | "lists" | "priority")[];
  /** Whether a series can be on one custom list at most. */
  oneList?: boolean;
  /** Whether other users of the site can read notes. The app shows a warning. */
  openNotes?: boolean;
  /** Whether the plugin has `friends`. The page of a series then shows how far the people are whom the user follows. */
  friends?: boolean;
}
/** The entry of someone whom the user follows. The score has the same scale as the user's own. */
export interface Friend {
  name: string;
  avatar?: string;
  /** The address of the person's page on the site. */
  address?: string;
  tracking: Pick<Tracking, "status" | "chapter" | "score">;
}
export interface LibraryEntry {
  /** The series. `chapter` and `updatedAt` are about its latest release. */
  item: SeriesItem;
  tracking: Tracking;
  /** ISO 8601 */
  updatedAt?: string;
  /** When the progress was last changed (ISO 8601). */
  readAt?: string;
  /** When the user added the series (ISO 8601). */
  addedAt?: string;
}

// ---- Pages ----

export interface PageRef { id: string; title?: string; params?: Record<string, string> }
export interface Page {
  title?: string; tabs?: Choice[]; sections: Section[];
  /** On the page of an author: the id of the section with all works. The user can then follow the author and is notified about new works. */
  follow?: string;
}
export interface Choice { id: string; title: string }

export interface Section {
  id: string;
  title?: string;
  /** The number of items, shown after the title. */
  count?: string;
  /** The color of the heading in styles that draw headings as strips. Use it for one or two sections per page. */
  accent?: Color;
  subtitle?: string;
  selectors?: Selector[];
  seeAll?: Action;
  /** The id of the tab that contains the section. Sections without a tab are above the tabs. */
  tab?: string;
  /** The shape of the content, shown while the section loads. The default is `rail`. */
  placeholder?: Shape;
  /** The content, if it is already available. Otherwise the app calls `section`. */
  component?: Component;
  /** Draws the section in a different style than the rest of the page. */
  style?: Style;
  /** Whether the section is hidden until the user adds it on the page's edit screen. */
  optional?: boolean;
  /** Whether the section loads more items while the user scrolls. It is always shown last, so a page should have one at most. Other sections get a button to load more. */
  endless?: boolean;
}
/**
 * How the app draws components. `theme.style` in the manifest sets the style of all pages. Every component works in every style, and the user can choose another one.
 * - `round`: covers with titles below, capsules, filled boxes. Like Comick.
 * - `square`: series in bordered boxes, with type, status and score on the cover; square buttons, underlined tabs. Like MangaBaka.
 * - `poster`: titles on the covers, large numbers in rankings, series pages with a wide image. Like Webtoon and Manta.
 * - `soft`: filled boxes with large corner radius, centered headers. Like Kakao and Tappytoon.
 * - `banner`: a wide image with the title, overlapped by the cover; tabs in a strip. Like AniList and Kitsu. Headers should have `art`.
 * - `index`: dense, headings as strips, striped lists, scores on covers. Like MangaUpdates and Shikimori.
 * - `outline`: thin lines, tinted selections, a soft glow at the top. Like Hikka.
 */
export type Style = "round" | "square" | "poster" | "soft" | "banner" | "index" | "outline" | (string & {});
export interface Selector {
  id: string;
  options: Choice[];
  selected?: string;
  /**
   * `chips` don't show the first option, which should mean "All". Tapping the selected chip returns to it.
   * `heading` replaces the section's title with the options, such as "Trending" and "New" next to each other.
   * `search` is a text field, whose text is passed in `selected`. Its only option is the placeholder, such as `{ id: "", title: "Search the forum" }`.
   */
  style?: "tabs" | "menu" | "chips" | "heading" | "search";
}
export interface SectionContent { component: Component; cursor?: string | null }

/**
 * The data of a series. The app builds the page from it: it chooses the components, the headings in the user's language, the tabs and
 * the order. Nearly all fields are optional, and missing ones are left out of the page.
 */
export interface SeriesForm extends SeriesInfo {
  /** The language of the headings, such as "uk", for trackers that show everything in the language of their site. The default is the app's language. */
  language?: string;
  // Header
  /** The original title or another title. */
  otherTitle?: string;
  /** The country code of `otherTitle`. */
  flag?: string;
  /** All titles, grouped by language. */
  names?: ChipGroup[];
  /** A wide image, for styles that show one at the top of the page. */
  art?: string;
  /** The type of the series, such as "Manhwa". */
  kind?: Chip;
  /** The demographic, such as "Seinen". */
  audience?: Chip[];
  status?: Publication;
  /** The site's own name for the status, if the app's name isn't precise enough. */
  statusText?: string;
  /** The content rating, such as "erotica". */
  warning?: string;
  licensed?: boolean;
  /** The first and the last year of publication. */
  started?: string;
  ended?: string;
  /** Replaces the years, for example with full dates. */
  published?: string;
  /** Additional facts in the header. Only some styles show them. */
  highlights?: Chip[];
  /** If they have images, writers and artists are shown in a separate section. */
  writers?: Person[];
  artists?: Person[];
  /** Additional buttons. The app creates the buttons for the website and for sharing from `url`. */
  buttons?: ActionButton[];

  // Numbers
  score?: { value: string; /** The score with more digits, for the score details. */ exact?: string; votes?: number; /** The unweighted average, if it differs from the score. */ average?: string; /** The number of votes per score, in display order. */ counts?: { label: string; count: number }[]; note?: string };
  /** The scores on several sites. */
  ratings?: Stat[];
  rank?: number;
  readers?: number;
  /** The total number, if it is known. */
  chapterCount?: number;
  volumeCount?: number;
  /** The label of the last chapter and volume if it differs from the count, such as "12.5". */
  finalChapter?: string;
  finalVolume?: string;
  numbers?: Stat[];
  /** The number of users per list. `title` replaces the app's name of the status, and is required for a list without a `status`. */
  lists?: { status?: TrackingStatus; title?: string; count: number }[];

  // Content
  /** The description. Text between `||` is a spoiler. */
  description?: string;
  genreLinks?: Chip[];
  /** Facts that don't fit any other field. Rows without a value are left out. */
  details?: MetadataRow[];
  tags?: Chip[];
  /** Tags that are spoilers. They are hidden until the user taps them. */
  spoilerTags?: Chip[];
  /** Replaces `tags`, if tags have groups. */
  tagGroups?: ChipGroup[];
  /** A few pages as a preview. They should have `full` and contain no spoilers. */
  samples?: Picture[];
  characters?: Person[];
  links?: MetadataRow[];
  /** Replaces `links`, shown in columns. */
  linkGroups?: ChipGroup[];
  related?: SeriesItem[];
  recommended?: SeriesItem[];
  alike?: SeriesItem[];
  reviews?: Comment[];
  /** The languages for which the tracker lists chapters. The app then calls `chapters`. */
  chapters?: string[];

  /** Options that change individual parts. */
  parts?: Partial<Record<SeriesPart, SeriesPartOptions>>;
  /** Additional sections that the app doesn't provide. */
  extras?: Section[];
  /** The parts above the tabs. The default is `numbers` and `ratings`. */
  above?: (SeriesPart | (string & {}))[];
  /** Replaces the default tabs, to change the order or to include `scores`, which isn't shown by default. Can contain ids of `extras`. */
  tabs?: { id: string; title?: string; parts: (SeriesPart | (string & {}))[] }[];
}
export type SeriesPart =
  | "numbers" | "ratings" | "description" | "samples" | "characters" | "authors" | "details" | "tags" | "scores" | "lists" | "links"
  | "chapters" | "releases" | "covers" | "related" | "recommended" | "alike" | "reviews" | "comments";
export interface SeriesPartOptions {
  /** For parts that need another request: the id with which the app calls `section`. */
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
  /** The default reading mode. `vertical` is long strip. The user can change it. */
  reading?: "rightToLeft" | "leftToRight" | "vertical";
  mature?: boolean;
  /** The same as in `SeriesItem`. */
  genres?: string[];
  country?: string;
  titles?: Titles;
}

export interface Cover {
  /** The largest available size. */
  image: string;
  /** A smaller copy, about 500 pixels wide. */
  thumbnail?: string;
  /** The label, such as "Volume 4 · Korean". */
  label?: string;
}

/** All uploads in one language, newest chapter first. The app merges uploads of the same chapter. */
export interface ChapterUploads {
  uploads: Upload[];
  /** Whether chapter numbers restart at 1 in every volume. */
  volumesRestart?: boolean;
}
export interface Upload {
  id: string;
  /** The label, such as "12.5". */
  number?: string;
  volume?: string;
  title?: string;
  /** The groups that released the chapter. The app links to the `page` of a group, if it has one. */
  groups?: (string | ReleaseGroup)[];
  /** Whether the chapter was released by the publisher. */
  official?: boolean;
  /** The release date in ISO 8601 (UTC), as returned by `Date.toISOString()`. */
  releasedAt?: string;
  url?: string;
  stats?: Stat[];
}

/** The group that released a chapter. */
export interface ReleaseGroup { name: string; page?: PageRef }

// ---- Components ----

/**
 * The type says what a component contains, `layout` how its content is arranged, and the style how it looks. Missing fields aren't drawn.
 * A `fallback` allows using components that older versions of the app don't support.
 */
export type Component = {
  /** The component that versions of the app draw which don't support this one. */
  fallback?: Component;
} & (
  /** A list of series, either as `items` or as `groups` with a heading each, such as days. */
  | {
      type: "series"; items?: SeriesItem[]; groups?: SeriesGroup[];
      /** The default is `rail`. */
      layout?: SeriesLayout;
      /** For `rail`: the size of the covers, and whether they are numbered. */
      size?: "small" | "medium" | "large"; ranked?: boolean;
      /** For `columns`: the number of rows per column. The default is 3. */
      rows?: number;
      /** For `updates`: whether each day has a heading. */
      days?: boolean;
      /** Replaces `items` with series from the user's library. The section is hidden while it is empty. `leftAlone` contains series that weren't read for some months. */
      library?: "newChapters" | "history" | "leftAlone";
    }
  /** Collections of series, each with a few covers. `list` also shows the author and the text. `tiles` are wide, for a small number of categories. */
  | { type: "collections"; items: Collection[]; layout?: "rail" | "grid" | "list" | "tiles" }
  /** Links. `cards` are images with the title on them, `slim` ones are low and as wide as the screen, and `articles` also show a text. `items` is short for a single group. */
  | { type: "links"; items?: Link[]; groups?: LinkGroup[]; layout?: "list" | "cards" | "slim" | "articles" }
  /** Chips. `row` scrolls horizontally, `columns` shows two groups next to each other. Each group shows up to `limit` chips and "+N". `items` is short for a single group. */
  | { type: "chips"; items?: Chip[]; groups?: ChipGroup[]; layout?: "wrap" | "row" | "columns"; limit?: number }
  /** The header of a series. Some styles show `facts` and `people`, others `badges` and `details`, so all of them should be filled in. */
  | {
      type: "header"; title: string; subtitle?: string; cover?: string; badges?: Badge[]; details?: string[];
      facts?: Chip[]; people?: Chip[];
      /** The country code of the subtitle. */
      flag?: string;
      /** All titles, grouped by language. */
      titles?: ChipGroup[];
      /** A wide image, for styles that show one at the top of the page. */
      art?: string;
    }
  /** Characters or authors with images. */
  | { type: "people"; items: Person[]; layout?: "rail" | "grid" }
  /**
   * Statistics. `strip` is for up to four values, `sites` for scores on several sites with their icons, and `boxes` for large values with `growth`.
   * The other layouts are charts of `amount`: `bars`, `columns` for up to twelve ordered values such as scores, and `stack` for shares of a total.
   */
  | { type: "numbers"; items: Stat[]; layout?: "strip" | "sites" | "boxes" | "bars" | "columns" | "stack" }
  /** Rows with a label and a value. */
  | { type: "facts"; rows: MetadataRow[] }
  /** A text. `box` is for notices. `page` fills an empty page and explains why there is no content. */
  | { type: "text"; text?: string; title?: string; icon?: Icon; button?: ActionButton; tone?: "plain" | "info" | "good" | "warning"; layout?: "plain" | "box" | "page" }
  /** The introduction at the top of a page, for example of a user's list. `note` is a short summary such as "16 series · 4 followers". */
  | { type: "text"; layout: "intro"; title: string; text?: string; image?: string; /** Whether the image is from a series for adults. */ mature?: boolean; /** The author. */ by?: Chip[]; note?: string; /** ISO 8601 */ updatedAt?: string; buttons?: ActionButton[] }
  /**
   * Comments. `thread` is in reading order: every comment is followed by its replies. `votes` is for short opinions with their `likes` in front.
   * `reviews` shows a box for each comment. `cards` scroll horizontally and link to their `series`.
   */
  | { type: "comments"; items: Comment[]; layout?: "thread" | "votes" | "reviews" | "cards" }
  /** Covers and other images of a series. */
  | { type: "pictures"; items: Picture[]; layout?: "rail" | "grid" }
  | { type: "buttons"; buttons: ActionButton[] }
  /** The chapter list. The app calls `chapters` with the user's language if it is one of `languages`. */
  | { type: "chapters"; series: string; languages: string[] }
);

/**
 * Horizontal: `rail` for covers, `large` for one card at a time, `full` from edge to edge with a counter, `focus` with the middle cover
 * larger than the others, and `columns` of a few numbered rows. Vertical: `grid` for covers, `compact` rows, `rows` with
 * a large cover and more details, `ranking` with a number in front, and `updates` with the chapter and its age.
 */
export type SeriesLayout = "rail" | "large" | "full" | "focus" | "columns" | "grid" | "compact" | "rows" | "ranking" | "updates";
/** The placeholder while a section loads: a `layout` of series, or any other component without its content. The app draws it as gray bars. */
export type Shape = SeriesLayout | "none" | (Component extends infer C ? (C extends { type: string } ? Partial<Omit<C, "type">> & Pick<C, "type"> : never) : never);
export interface SeriesGroup { title: string; subtitle?: string; items: SeriesItem[] }

export interface SeriesItem {
  id: string;
  title: string;
  /** The original title, shown below the title in lists. */
  originalTitle?: string;
  /** Other titles for searching the library. They aren't shown. */
  otherTitles?: string[];
  /** The writers and artists, if the site includes them in lists. They aren't shown, but the user can hide series by them. */
  authors?: string[];
  cover?: string;
  subtitle?: string;
  description?: string;
  badges?: Badge[];
  stats?: Stat[];
  tags?: string[];
  /** All genres, spelled like the options of the search filter `genres`. The user can assign colors to genres and hide them. */
  genres?: string[];
  chapter?: string;
  /** The groups that released `chapter`. Only shown in the layout `updates`. */
  by?: Chip[];
  /** ISO 8601 */
  updatedAt?: string;
  /** Whether the series is for adults. The user can choose to blur such covers in lists. */
  mature?: boolean;
  /** The type, such as "Manhwa". Some styles show it on the cover together with `status` and `score`. */
  kind?: string;
  status?: Publication;
  score?: string;
  /** The reason why the series is in this list, such as "976 readers". */
  note?: string;
  /** The number of ranks gained, or lost if negative. */
  change?: number;
  /** The rank on the site. Without it, `ranked` lists are numbered from 1. */
  rank?: number;
  /** The relation to the series on whose page it is shown, such as "Sequel". */
  relation?: string;
  /** The relation as a fixed value. The app uses it to suggest sequels of completed series. */
  relationKind?: RelationKind;
  /** In `recommended`: the number of users who recommend the series. The app uses it for its own suggestions. */
  votes?: number;
  /** The country of origin as a country code, such as "KR". The user can choose the language of titles for each country. */
  country?: string;
  titles?: Titles;
  /** In a user's list: the progress of that user. `chapter` and `total` are shown as "12 / 40". */
  progress?: { status?: TrackingStatus; chapter?: string; /** The latest chapter of the series. */ total?: string; score?: string; /** When the latest chapter was released or read, depending on the site (ISO 8601). */ updatedAt?: string };
  /** In library entries: properties to filter by, such as `{ Type: "Manhwa" }`. The app shows a menu for each of them. */
  facets?: Record<string, string>;
}
/** The versions of the title from which the user can choose. Uncertain ones should be left out, so that `title` is shown instead. */
export interface Titles {
  english?: string;
  /** The title in Latin letters, such as "Sousou no Frieren". */
  romanized?: string;
  /** The title in the original script. */
  original?: string;
}
export type RelationKind = "sequel" | "prequel" | "sideStory" | "spinOff" | "parent" | "alternative" | "adaptation" | "other";
export type Publication = "releasing" | "completed" | "hiatus" | "cancelled" | "upcoming";
export interface Badge { text: string; accent?: Color }
export interface Stat {
  /** The formatted value. Only optional if there is an `amount`. */
  value?: string;
  /** The name of the statistic, or of the site in the layout `sites`. */
  label?: string;
  icon?: Icon;
  /** The address of a small square image, such as a site's icon. */
  image?: string;
  note?: string;
  /** The score details that open when the value is tapped. */
  scores?: Scores;
  /** The number of ranks gained, or lost if negative. */
  change?: number;
  /** The formatted change with a sign, such as "+8.4%". */
  growth?: string;
  /** The numeric value for charts. */
  amount?: number;
  accent?: Color;
  action?: Action;
}
/** The details of a score. */
export interface Scores {
  main: string;
  /** The unweighted average, if it differs from the score. */
  average?: string;
  /** The number of votes per score, highest score first. */
  counts: { label: string; count: number }[];
  note?: string;
}
export interface Chip {
  text: string;
  icon?: Icon;
  /** The address of a small square image, such as a site's icon (PNG, JPEG, WebP or ICO). A row with several of them only shows the images. */
  image?: string;
  /** The country code of a flag, such as "KR". */
  flag?: string;
  accent?: Color;
  /** Small text before the main text, such as the category of a tag. */
  detail?: string;
  /** The importance from 1 to 3. */
  weight?: number;
  /** Shown after the text, such as the number of votes for a tag. */
  count?: string;
  action?: Action;
}
export interface ChipGroup { title?: string; chips: Chip[] }
export interface Collection {
  title: string;
  subtitle?: string;
  /** A short summary such as "16 series". */
  note?: string;
  /** The addresses of 3 covers, or 5 to 7 for `tiles`. */
  covers?: string[];
  /** Whether one of the covers is from a series for adults. */
  mature?: boolean;
  /** The author and the description. Only shown in the layout `list`. */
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
  /** The role, such as "Main" or "Story & Art". */
  detail?: string;
  note?: string;
  action?: Action;
}
export interface Link {
  title: string;
  subtitle?: string;
  icon?: Icon;
  image?: string;
  /** Shown on the right, such as a count. */
  note?: string;
  /** The beginning of an article. */
  text?: string;
  /** The publisher of an article. */
  source?: string;
  /** ISO 8601 */
  createdAt?: string;
  /** Whether the image is from a series for adults. The user can choose to blur it. */
  mature?: boolean;
  action: Action;
}
export interface LinkGroup { title?: string; links: Link[] }
export interface Picture {
  image: string;
  caption?: string;
  flag?: string;
  /** The largest version of the image. Tapping opens a viewer with all images that have one. Without it, tapping opens the covers of the series. */
  full?: string;
}
export interface ActionButton { title: string; icon?: Icon; prominent?: boolean; action: Action }
export interface MetadataRow { label: string; value?: string; chips?: Chip[] }
/** A comment, a reply or a review. */
export interface Comment {
  author: string;
  avatar?: string;
  title?: string;
  /** The text, which can contain simple Markdown. Text between `||` is hidden until the user taps it, like in descriptions. */
  text?: string;
  /** The formatted score, such as "8/10". */
  score?: string;
  /** The scores of individual aspects, such as "Drawing" and "9". */
  parts?: { label: string; value: string }[];
  opinion?: "positive" | "neutral" | "negative";
  /** The site's own name for the opinion. */
  opinionText?: string;
  /** The reading status of the author, such as "Completed". */
  status?: string;
  createdAt?: string;
  likes?: number;
  /** Replaces `likes` on sites that count both. */
  upvotes?: number;
  downvotes?: number;
  /** The number of replies. */
  replies?: number;
  /** The images. `aspect` is width divided by height. */
  images?: { url: string; aspect?: number }[];
  /** The nesting level of a reply. Top-level comments have 0. */
  depth?: number;
  /** The series that the comment is about, in lists about several series. */
  series?: SeriesItem;
}

export type Action =
  | { type: "openSeries"; id: string }
  | { type: "openPage"; page: PageRef }
  | { type: "openSearch"; query?: string; filters?: Record<string, FilterValue> }
  | { type: "openUrl"; url: string }
  | { type: "share"; url: string };

/** Icons that a version of the app doesn't know aren't drawn. */
export type Icon =
  | "home" | "clock" | "star" | "heart" | "bookmark" | "trophy" | "book" | "link" | "share" | "globe" | "flame"
  | "sparkles" | "calendar" | "person" | "chat" | "list" | "play" | "check" | "warning" | "search" | "chart" | "thumbsUp"
  | "compass" | "crown" | "pause" | "seal" | "pencil" | "shuffle" | "info" | "stack" | "news" | "up" | "down" | "grid" | "scale";

/** A color from the manifest's theme, including additional ones that the theme defines. */
export type Color =
  | "background" | "card" | "fill" | "border" | "text" | "mutedText" | "primary" | "onPrimary" | "link"
  | "destructive" | "positive"
  /** The background of the top bar on the first page of a tab, and the text on it. */
  | "bar" | "onBar"
  /** The colors of the reading statuses. By default they are derived from the other colors. */
  | "reading" | "planned" | "completed" | "onHold" | "dropped" | (string & {});

// ---- Search ----

export interface SearchResults { items: SeriesItem[]; cursor?: string | null; /** A notice about the results, for example that the site only returns the first hundred. */ note?: string }
export interface FilterOption { id: string; title: string; group?: string }
export type Filter =
  | { type: "text"; id: string; title: string }
  /** The first option is the default and isn't passed to `query`. */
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
