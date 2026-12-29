# Making a tracker

For comments, see [Comments](#comments).

A tracker is a folder in `trackers/` with three files:

| File | What it is |
|---|---|
| `manifest.json` | Name, version, allowed hosts, rate limits, login, tabs and theme |
| `plugin.ts` | The code, or the entry point if it is split into several [files](#files-of-a-plugin). It fetches data and returns it as components |
| `icon.png` | The icon (optional) |

The name of the folder doesn't matter to the app, which identifies a plugin by the `id` in its manifest. The other folders are `comments/` for
[comments](#comments), `shared/` for code that several plugins use, and `sdk/` for the types.

[`sdk/vendetta.d.ts`](../sdk/vendetta.d.ts) describes everything a plugin can return and use, and [`trackers/comick`](../trackers/comick) is a complete example.
[`mangabaka`](../trackers/mangabaka) and [`anilist`](../trackers/anilist) are examples that use more of `shared`.

## Files of a plugin

`build.ts` bundles everything that `plugin.ts` imports into one file, so a plugin can consist of several files. The plugins in this repository all use the same ones:

| File | Content |
|---|---|
| `api.ts` | Addresses, the site's names for types and statuses, requests, and the check whether a series can be shown |
| `mapping.ts` | Conversion of the site's records to series, comments and links |
| `pages.ts` | Pages and their sections |
| `series.ts` | The page of a series, its covers and chapters |
| `search.ts` | Filters and search |
| `library.ts` | Account, reading statuses, and loading and saving the list |
| `texts.ts` | For sites that aren't in English: all texts in the site's language and in English |
| `plugin.test.ts` | Tests with mock responses, which send no requests to the site |

Some plugins have additional files, such as Comick's `forum.ts`. To avoid circular imports, `api.ts` only imports `texts.ts`, and `mapping.ts` only
imports these two.

Code that several plugins need is in `shared`: `library.ts` finds the changed fields of a library entry, `graphql.ts` builds queries safely,
`filters.ts` reads the values of search filters, `errors.ts` handles optional and missing content, and `translations.ts` chooses the language of
texts. The names of `text.ts`, `time.ts`, `numbers.ts`, `links.ts` and `relations.ts` say what they are for.

## How it works

- `tabs` in the manifest are the pages in the tab bar. A tab with `"optional": true` is hidden until the user adds it in Settings › Appearance › Tab Bar.
- `seriesAddresses` in the manifest contains the address format of series pages, such as `https://site.example/comic/{id}`. When the user pastes such an address into the search, the app opens the series. `{id}` is passed to `series`. If ids only consist of digits, use `{number}` instead, so that other pages of the site don't match.
- `requires` in the manifest lists other plugins that are installed together with yours, such as one for comments. They come from the same repository or from the app, and the user can remove them.
- `settings` in the manifest defines settings of the tracker, such as which types its lists show. They appear under Settings › General, and their values are in `ctx.settings.own`. A setting is a switch, or a choice if it has `options`. Pages reload when a setting changes, but keys for `ctx.memo` must contain the settings that affect the value.
- A plugin returns **data**, and the app draws it. HTML and custom drawing aren't possible.
- `page` returns the layout immediately. The app then calls `section` for each section without content.
- `ctx.http` is the only network access. It only allows HTTPS requests to the manifest's `hosts`.
- The app handles the login. It adds the token to requests whose address matches `attachTo`, and the plugin never sees the token.
- The app stops a plugin that computes for more than 5 seconds without waiting for a request.

Optional functions add features:

| Function | Adds |
|---|---|
| `chapters` | The chapter list in `chapters` components |
| `covers` | All covers of a series, for the cover viewer |
| `account`, `library` | Signing in, the library and tracking. The manifest needs `auth` and `tracking` |

If library entries have `facets`, such as `{ Type: "Manhwa" }`, the app offers them as filters.

These fields are useful for every tracker:

- `country` and `titles` of series. The user can choose English, romanised or original titles for each country, which works for all trackers that return these fields.
- `kind`, `country`, `genres` and `authors` of series in lists. The user can hide series by them.
- `relationKind` of series in `related`, and `votes` of series in `recommended`. The app uses them to suggest sequels and similar series.
- `follow` on the page of an author: the id of the section with all works. The user can then follow the author and is notified about new works.
- `mature: true` for series for adults, and for links and collections with an image of one. The user can choose to blur these covers in lists.
- `page` of groups in `chapters`. A group is either a name, or a name with a page of your plugin, such as `{ name: "Some Group", page: { id: "group", params: { slug: "some-group" }, title: "Some Group" } }`. The menu of a chapter then links to that page.
- A `text` component with the layout `intro` at the top of a page for a user's list: image, author, description and buttons. The series of the list can have `progress`, such as `{ status: "reading", chapter: "91", total: "92" }`, which shows the progress of that user.
- `canWait: true` for requests that a list sends for each of its rows. They leave part of `rateLimits` free, so that other pages still open quickly.

## Library

`tracking` in the manifest describes which fields the site stores for a library entry, and the app only offers these. `statuses` lists the statuses that the site supports, and `score` its scale. `keeps` lists the additional fields: `startedAt`, `finishedAt`, `rereads`, `note`, `private`, `lists` and `priority`. They are documented under `TrackingOptions` and `Tracking` in [`vendetta.d.ts`](../sdk/vendetta.d.ts).

- Return these fields in both `list` and `get`. The app passes the result of `get` to `save` as `current`, so that `save` only has to send changed fields. `diffProgress` and `diffDetails` in `shared/library.ts` find them.
- `undefined` in `save` means that the version of the app doesn't support the field, so the value on the site must not change. Null and empty values mean that the user cleared the field.
- The app sets the dates and counts rereads. If the site also raises the count, compare the response of the site and correct the number.
- `lists` contains the names of custom lists. `library.lists` returns all of them. `save` creates lists that don't exist yet.
- Leave out fields that have a different meaning on the site. For example, public tags aren't lists.
- `"friends": true` in `tracking` says that the plugin has the function `friends`. It returns the entries of the people whom the user follows for a series, in one request if possible. Signed-in users then see them on the page of the series. Older versions of the app ignore both.

## The page of a series

`series` returns the data of a series, such as `writers`, `score`, `tags` or `related`. The app builds the page from it: it chooses the components, writes the headings in the user's language, arranges everything in tabs, and adds the buttons for the website and for sharing. Only `id` and `title` are required, and missing fields are left out of the page. `SeriesForm` in [`vendetta.d.ts`](../sdk/vendetta.d.ts) lists all fields.

```js
async series(id, ctx) {
  const s = await ctx.http.json(`https://api.site.example/series/${id}`);
  return { id, title: s.name, cover: s.cover, status: "releasing", score: { value: "8.9", votes: 1204 }, description: s.text, related: s.related.map(toSeriesItem) };
}
```

These fields change the default page:

| Field | Effect |
|---|---|
| `parts` | Changes individual parts: `title`, `selectors`, `shows: "grid"`, or `load` for parts that need another request. The app then calls `section` when the part is needed |
| `tabs` | Replaces the tabs or their order. They can include `scores`, the details of the score, which otherwise open when the score is tapped |
| `above` | The parts above the tabs. The default is `numbers` and `ratings` |
| `extras` | Additional sections that the app doesn't provide |

A plugin can also return `{ info, page }` with a page that it builds itself. Only use this for completely different layouts: the plugin then has to write all headings, and the page doesn't get features that the app adds later.

## Components and styles

A **component** is a part of a page, such as a rail, a ranking or a row of numbers. A **style** determines how all components are drawn. Both are built into the app, and every component works in every style.

There are thirteen components. Most have a `layout`, which arranges the same content differently:

| `type` | Content | `layout` (the first one is the default) |
|---|---|---|
| `series` | Series, as `items` or as `groups` with a heading each | Horizontal: `rail`, `large`, `full`, `focus`, `columns`. Vertical: `grid`, `compact`, `rows`, `ranking`, `updates` |
| `collections` | Lists and other collections of series | `rail`, `grid`, `list`, `tiles` |
| `links` | Links to pages, news | `list`, `cards`, `slim`, `articles` |
| `chips` | Genres, tags, short links | `wrap`, `row`, `columns` |
| `people` | Characters, authors | `rail`, `grid` |
| `numbers` | Statistics, ratings, bars | `strip`, `sites`, `boxes`, `bars`, `columns`, `stack` |
| `facts` | Rows with a label and a value | |
| `text` | A description or a notice | `plain`, `box`, `page`, `intro` |
| `comments` | Comments, reviews, short opinions | `thread`, `votes`, `reviews`, `cards` |
| `pictures` | Covers of one series | `rail`, `grid` |
| `header`, `buttons`, `chapters` | The header, the buttons and the chapter list of a series | |

`series` with `library: "newChapters"`, `"history"` or `"leftAlone"` (started, but not read for some months) is filled in by the app from the user's library. Older component names such as `coverRail` or `statStrip` still work.

Nearly all fields are optional, and missing ones aren't drawn. Some depend on the style: `kind`, `status` and `score` of a series are shown in a strip on the cover in `square`, and in the line below the cover in other styles. Fill in all fields that the site provides, and the style chooses which ones to show.

| Style | Similar to | Description |
|---|---|---|
| `round` | Comick | Capsules, titles below covers, tabs that slide. The default |
| `square` | MangaBaka | Outlined boxes with little rounding, details on covers, "See all →" |
| `poster` | Webtoon, Manta | Titles on covers, large numbers, the cover across the top of a series |
| `soft` | Kakao, Tappytoon | Rounded filled cards, centred series pages |
| `banner` | AniList, Kitsu | A wide image with the title, overlapped by the cover, tabs in a strip |
| `index` | MangaUpdates, Shikimori | Dense: headings as strips, striped lists, scores on covers, no boxes |
| `outline` | Hikka | Thin lines, tinted selections, a soft glow at the top |

The app's own tabs, such as the library and the downloads, use the style too. Settings use the system's design with the colors of the theme.

`theme.style` in the manifest sets the style of the whole tracker, and `style` that of one section. The user can choose a different style for everything or for a section, so a page must work in all of them.

Text between `||` in descriptions, reviews and comments is a spoiler, which is hidden until the user taps it.

Two colors of a theme are optional: `bar` is the background of the top bar on the first page of a tab, and `onBar` the text on it.

Selectors of a section are drawn as `tabs`, `menu`, `chips` or `heading`. With `chips`, the first option means "all" and isn't shown: tapping the selected chip returns to it. With `heading`, the options replace the title, such as "Trending / Most Followed".

### Placeholders

While a section loads, the app shows grey bars. `placeholder` gives them the shape of the content, so that the page doesn't jump: it is the component without its content, such as `{ type: "comments", layout: "cards" }`, or only the `layout` for series, such as `"ranking"`. The default is a rail of covers. `"none"` shows nothing, for sections that may be empty.

### Customizable pages

The user can move, remove and add sections with the button at the top of a page.

- Section ids must not change, otherwise the user's changes are lost.
- `optional: true` hides a section until the user adds it.
- `endless: true` marks a section that loads more items while the user scrolls. The app always shows it last.

### The code of a section

The user can view and change the code of every section, or copy it to a new section: **Edit Page**, then the pencil next to a section. Code from elsewhere can be pasted under **Add a Section › From Code**.

This code isn't a part of the tracker, which is one program for all pages. It is a short script that returns the content of the section, which it gets through `ctx.tracker`:

```js
export default {
  sections: [{ id: "trending", title: "Trending" }],
  async section(page, id, selected, cursor, ctx) {
    const content = await ctx.tracker.section("home", "trending", selected, cursor);
    content.component.layout = "grid";
    content.component.items = content.component.items.filter((s) => s.kind === "Manhwa");
    return content;
  },
};
```

| Function | Description |
|---|---|
| `ctx.tracker.section(page, section, selected, cursor)` | Returns the content of a section of the tracker. `page` is the id of the page, or `{ id, params }`. It is always the tracker's version, even if the user changed the code of that section |
| `ctx.tracker.search(query, filters, cursor)` | Returns the search results as `{ items, cursor }` |
| `ctx.http`, `ctx.memo`, `ctx.settings` | The same as in a plugin. Requests can reach the tracker's hosts, but never contain the login |

Fixed content can be written as JSON:

```json
{ "sections": [{ "id": "hello", "title": "Hello", "component": { "type": "text", "layout": "box", "text": "Hi!" } }] }
```

Code for a new section can contain several `sections`, each of which is added separately. `sections` can also be a function of `(page, ctx)`, which only runs when the code is saved. The app runs the code before it is saved. Later errors are only shown in the section itself.

## Signing in

`auth` in the manifest has one of five types. Everyone can read the code of a plugin, so it can't contain secrets. Only `reference` needs one, because these sites have no other way to sign in.

| `type` | For sites that |
|---|---|
| `oauth2-pkce` | Exchange a code for a token at `tokenUrl`. Set `"codeChallengeMethod": "plain"` for sites that don't support `S256` |
| `oauth2-implicit` | Return the token directly, without `tokenUrl` |
| `reference` | Work like Hikka: `authorizeUrl` gets `clientId` as `reference` and the scopes separated by commas, and returns the `reference` of a request. `tokenUrl` exchanges it and `clientSecret` for a token. Only for sites that allow apps to publish the secret |
| `password` | Only support a user name and password. The app asks for them, sends them to `tokenUrl` once and never stores them. They are sent as an OAuth form, or with `"passwordFormat": "json"` as a `PUT` request with `username` and `password`. `tokenAt` is the path of the token in the response, such as `context.session_token` |
| `token` | Let users create a token, which they paste into the app |

`password` and `token` need no `clientId`, `redirectUri` and `authorizeUrl`. `pageUrl` is the page where the user can create an account or a token.

- While `clientId` is empty, the app hides the library and the sign-in. Everything else works, so a plugin can be published before the app is registered with the site.
- `tokenHeader` is the name of the header that contains the token, for sites that don't use `Authorization: Bearer`.
- `attachTo` lists the beginnings of addresses for which the app adds the login. A `*` matches one part of the path: `https://api.example/manga/*/status`.
- Requests to addresses in `attachTo` fail if the user isn't signed in. Use other addresses for public content.

## Comments

Comments come from a separate kind of plugin and are shown on every tracker: as a tab on each series, and as a button on each chapter and in the reader. Under **Settings › Comments**, the user chooses the sites for series and for chapters separately, and can choose several. A series with several sites shows one at a time with a menu to switch, and a chapter has a button for each. If a site is also a tracker, its comments are still a separate plugin, which the tracker lists in `requires`, so that both are installed together. The tracker's own comments are shown first on its series. See [`comments`](../comments).

- The manifest has `"kind": "comments"` and needs no `theme`, `tabs` or `tracking`. It should have an `icon.png`, which the app shows next to the comments button.
- `"commentsOn": ["series"]` is for sites that only have comments on series, and `["chapters"]` for sites that only have comments on chapters. The default is both.
- `"sortsComments": true` lets the user sort by best or newest. `thread` then returns a second id, `newest`.
- `plugin.ts` exports a `CommentsPlugin`: `search`, `links`, `thread` and `comments`.
- The app finds the series by its titles and by the links that both sites have in common, and asks the user if the result is uncertain. For trackers in `"seriesOf": ["dev.comick"]`, it uses their ids and doesn't search.
- `thread` returns the thread of a chapter or series, and the address where the user can write a comment. The app opens that address in the browser.

```bash
# In the app's repository, see below
cd core && cargo run -p vendetta-cli -- ../plugins/dist YOUR.TRACKER comments SERIES [CHAPTER]
```

## Testing

```bash
bunx --package typescript tsc -p .    # check the types, including tests and build.ts
bun test                              # run the tests, which use mock responses
bun build.ts                          # check the manifests and bundle the plugins
```

To load pages from the real site, use `vendetta-cli` from [the app's repository](https://github.com/vendettaapp/vendetta), which contains this repository in its `plugins` folder:

```bash
cd core && cargo run -p vendetta-cli -- ../plugins/dist YOUR.ID check    # load every section
```

`vendetta-cli` can also print one `page`, `section`, `search`, `series`, `covers` or `chapters`. Pages take `params` in the form `"ranking?type=trending"`, and sections take `cursor=2` to load more.

## Publish a repository

A repository is a folder of static files, so any web host with HTTPS works.

```bash
bun build.ts new-key ~/my-key.pem                         # once
SIGNING_KEY=~/my-key.pem bun build.ts ~/my-site "My Trackers"
```

1. Upload the folder and share its address. Users add it under **Repositories**.
2. For an update, raise `version` in the manifest and run the second command again. Older versions stay in the folder. A signed repository needs the key for every build.
3. If an update needs a newer app, raise `minAppVersion`. Older apps keep getting the newest version they can run.

**Keep the key file safe and private.** Anyone who has it can publish updates in your name. If you lose it, all users have to approve your new key manually before they get updates.

Signing is optional, but the app shows unsigned repositories as "Not signed", and anyone who controls the web host could change the plugins.
