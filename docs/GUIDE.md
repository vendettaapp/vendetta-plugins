# Making a tracker

For comments, see [Comments](#comments).

A tracker is a folder in `trackers/` with three files:

| File | What it is |
|---|---|
| `manifest.json` | Name, version, allowed hosts, rate limits, login, tabs and theme |
| `plugin.ts` | The code, or where its [files](#files-of-a-plugin) come together. It fetches data and returns it as components |
| `icon.png` | Optional |

The name of the folder is only for us: apps know a plugin by the `id` in its manifest. The other folders are `comments/` for
[comments](#comments), `shared/` for code that several plugins use, and `sdk/` for the types.

[`sdk/vendetta.d.ts`](../sdk/vendetta.d.ts) describes everything a plugin can return and use, and [`trackers/comick`](../trackers/comick) is a complete example.
[`mangabaka`](../trackers/mangabaka) and [`anilist`](../trackers/anilist) are others, and share `shared`.

## Files of a plugin

`build.ts` puts everything that `plugin.ts` imports into one file, so a plugin can be split. Ours all have the same files:

| File | What is in it |
|---|---|
| `api.ts` | Addresses, what the site calls things, asking for data, and what may be shown |
| `mapping.ts` | The site's records as series, comments and links |
| `pages.ts` | Pages and their sections |
| `series.ts` | A series, its covers and chapters |
| `search.ts` | Filters and searching |
| `library.ts` | Account, reading statuses, and loading and saving the list |
| `texts.ts` | For sites in another language: every text, as on the site and in English |
| `plugin.test.ts` | Tests with made-up answers; nothing is asked of the site |

Some have one more for something of their own, such as Comick's `forum.ts`. No two files import each other: `api.ts` only uses `texts.ts`,
and `mapping.ts` only these two, so the others can rely on them.

What several need is in `shared`: `library.ts` works out what to save, `graphql.ts` writes queries safely, `filters.ts` reads what was chosen,
`missing.ts` is for parts that may fail or not be there, and `text.ts`, `time.ts`, `numbers.ts`, `links.ts` and `words.ts` say it in their names.

## How it works

- `tabs` in the manifest are pages for the bar at the bottom. With `"optional": true`, a tab only shows once someone adds it in Settings › Appearance › Tab Bar.
- `seriesAddresses` in the manifest says how the site addresses its series, such as `https://site.example/comic/{id}`. Someone who pastes such an address into search gets to the series. `{id}` has to be something that `series` can be called with. Where ids only have digits, `{number}` keeps the site's other pages from being taken for series.
- `requires` in the manifest lists other plugins that are added along with yours, such as one for comments. They come from the same repository, or from the app, and people can remove them again.
- `settings` in the manifest are the tracker's own settings, such as which types its lists should have. They stand under Settings › General, and arrive as `ctx.settings.own`. A setting is a switch, or a choice when it has `options`. Pages load again when one changes, but keys for `ctx.memo` have to include them.
- A plugin returns **data**, and the app draws it. There is no HTML and no custom drawing.
- `page` returns the layout at once. The app then calls `section` for each part that has no content yet.
- `ctx.http` is the only way out, and only reaches the manifest's `hosts` over HTTPS.
- The app handles the login. Tokens are attached to addresses under `attachTo` and are never visible to the plugin.
- A plugin that computes for more than 5 seconds without waiting for something is stopped.

Optional functions add features:

| Function | Adds |
|---|---|
| `chapters` | The chapter list, wherever a `chapters` component is placed |
| `covers` | Optional. Every cover of a series, for the viewer that opens from its cover |
| `account`, `library` | Signing in, the library and tracking. The manifest needs `auth` and `tracking` |

Give library entries `facets`, such as `{ Type: "Manhwa" }`, and the app offers them as filters.

Six things help everywhere:

- Give series their `country` and `titles`, as far as the site knows them. People choose for each country whether they want English, romanised or original titles, and that works on every tracker that says which is which.
- Series under `related` have a `relationKind`, and those under `recommended` have `votes`. From both, the app finds sequels of what someone finished, and suggestions for them. An author's page has `follow`: the id of the section with all works. People can follow authors then, and hear about new ones.
- Set `mature: true` on series for adults only, and on links and collections with a picture of one. People can have the covers of those blurred in lists.
- In `chapters`, a group can be a name, or a name with a `page` of your plugin, such as `{ name: "Some Group", page: { id: "group", params: { slug: "some-group" }, title: "Some Group" } }`. Holding a chapter then leads to that page.
- Pages for a list that someone made start with a `text` in the layout `intro`: a picture, who made it, a description and buttons. Give its series `progress`, such as `{ status: "reading", chapter: "91", total: "92" }`, to say how far that person is.
- Give requests `canWait: true` when a list needs one for each of its rows. They leave part of your `rateLimits` free, so that other pages still open at once.

## The reader's library

`tracking` in the manifest says what the site keeps about a series in someone's library, and the app only asks for that. `statuses` are the ones that the site knows; `score` is its scale. Under `keeps` stands what else it has a place for: `startedAt`, `finishedAt`, `rereads`, `note`, `private`, `lists` and `priority`. `TrackingOptions` and `Tracking` in [`vendetta.d.ts`](../sdk/vendetta.d.ts) describe them.

- Fill them in wherever a `tracking` is returned, in `list` and in `get`. What `get` says goes back to `save` as `current`, so that only what changed has to be sent. `details` in `shared/library.ts` finds that out.
- `undefined` in `save` comes from an app that is older than the field: leave what the site has. Null and empty mean that the reader took it away.
- The app fills in dates and counts how many times something was read again. If the site does so on its own as well, look at its answer, and put the number right.
- `lists` are the names of lists that the reader made on the site. `library.lists` gives all of them. A name in `save` that the site doesn't know is a new list.
- Leave out what the site has under another meaning. Tags that everyone sees are no lists, for example.

## The page of a series

`series` fills in a form: what the site knows about the series, such as `writers`, `score`, `tags` or `related`. The app makes the page of it. It picks the components, writes the headings in the reader's language, sorts everything into tabs, and adds the buttons for the website and for sharing. Only `id` and `title` are needed, and what is missing takes no room. `SeriesForm` in [`vendetta.d.ts`](../sdk/vendetta.d.ts) lists all fields.

```js
async series(id, ctx) {
  const s = await ctx.http.json(`https://api.site.example/series/${id}`);
  return { id, title: s.name, cover: s.cover, status: "releasing", score: { value: "8.9", votes: 1204 }, description: s.text, related: s.related.map(item) };
}
```

A site that differs says only how:

| Field | Does |
|---|---|
| `parts` | Changes one part: another `title`, `selectors`, `shows: "grid"`, or `load` for what takes another request. The app then asks `section` for it once it is needed |
| `tabs` | Another order, or other tabs. It also adds `scores`, how a rating came about, which otherwise opens from the number |
| `above` | The parts above the tabs. Usually `numbers` and `ratings` |
| `extras` | Whole sections that only this tracker has |

A plugin can also return `{ info, page }` with a page it put together itself. That is for pages that are nothing like the others, because it has to do its own headings, and gets none of what the app adds later.

## Components and styles

A **component** says what something is: a rail, a ranking, a row of numbers. A **style** says how all components are drawn. Both are built into the app, so any tracker can combine any of them, and a plugin only picks.

There are thirteen. Most have a `layout`, which says how the same content is laid out:

| `type` | What is in it | `layout` (the first is the usual one) |
|---|---|---|
| `series` | Series, as `items` or as `groups` with a heading each | Sideways: `rail`, `large`, `full`, `focus`, `columns`. Down the page: `grid`, `compact`, `rows`, `ranking`, `updates` |
| `collections` | Lists and other things made of several series | `rail`, `grid`, `list`, `tiles` |
| `links` | Places to go to, news | `list`, `cards`, `slim`, `articles` |
| `chips` | Genres, tags, short links | `wrap`, `row`, `columns` |
| `people` | Characters, authors | `rail`, `grid` |
| `numbers` | Statistics, ratings, bars | `strip`, `sites`, `boxes`, `bars`, `columns`, `stack` |
| `facts` | Names and what belongs to them | |
| `text` | A description, or a note about something | `plain`, `box`, `page`, `intro` |
| `comments` | Comments, reviews, short opinions | `thread`, `votes`, `reviews`, `cards` |
| `pictures` | Covers of one series | `rail`, `grid` |
| `header`, `buttons`, `chapters` | The top of a series, its buttons, its chapters | |

`series` with `library: "newChapters"`, `"history"` or `"leftAlone"` (started, but not read for some months) is filled in by the app. Older names such as `coverRail` or `statStrip` still work, and mean the same as before.

Nearly all fields are optional, and what is missing takes no room. Some depend on the style: `kind`, `status` and `score` of a series become a strip on the cover in `square`, and part of the line below it elsewhere. Fill in what the site knows, and let the style choose.

| Style | Like | Looks like |
|---|---|---|
| `round` | Comick | Capsules, titles below covers, tabs that slide. The default |
| `square` | MangaBaka | Outlined boxes with little rounding, facts on covers, "See all →" |
| `poster` | Webtoon, Manta | Titles on covers, large numbers, the cover across the top of a series |
| `soft` | Kakao, Tappytoon | Rounded filled cards, centred series pages |
| `banner` | AniList, Kitsu | A wide picture with the title, the cover over its edge, tabs in a strip |
| `index` | MangaUpdates, Shikimori | Dense: headings as strips, striped lists, scores on covers, no boxes |
| `outline` | Hikka | Thin lines, choices with a tint, a soft glow at the top |

The app's own tabs, such as the library and the downloads, follow the style too. Settings keep the shapes of the phone, in the colours of the theme.

Set one for the whole tracker with `theme.style`, or for one section with `style`. People can choose another for everything or for a section, so don't build a page that only works in one.

Hide what gives something away between two `||`, in descriptions, reviews and comments: it shows once it is tapped.

Two colours of a theme are only drawn when you give them: `bar`, behind the top of a tab's first page, and `onBar` for the text there.

Selectors of a section are drawn as `tabs`, `menu`, `chips` or `heading`. With `chips`, the first option stands for "all" and isn't shown: tapping the chosen chip goes back to it. With `heading`, the options replace the title, like "Trending / Most Followed".

### While it loads

Until `section` has answered, grey bars stand in its place. Say what is coming with `placeholder`, so that nothing jumps: the component without its content, such as `{ type: "comments", layout: "cards" }`. For series, their `layout` is enough: `placeholder: "ranking"`. Without one, the app expects a rail of covers. `"none"` leaves it empty, for sections that may have nothing to show.

### Pages that people arrange

People can move, remove and add sections with the button at the top of a page.

- Give sections ids that stay the same, or their choices get lost.
- `optional: true` offers a section without showing it at first. Good for things that not everyone wants.
- `endless: true` marks one that goes on for as long as someone scrolls. The app always puts those last.

### The code of a section

Every section has code that anyone can look at, change, or make a new section from: **Edit Page**, then the pencil next to a section. Pasted code goes in under **Add a Section › From Code**.

A tracker is one program for all of its pages, so what shows there isn't a piece of it. It is a few lines that do the same as the section and take what the tracker answers through `ctx.tracker`:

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

| | |
|---|---|
| `ctx.tracker.section(page, section, selected, cursor)` | What a section of the tracker shows. `page` is its id, or `{ id, params }`. Always the tracker's own version, also when its code was changed |
| `ctx.tracker.search(query, filters, cursor)` | `{ items, cursor }`, as the search of the app finds them |
| `ctx.http`, `ctx.memo`, `ctx.settings` | As in a plugin. Requests reach the hosts of the tracker, but never with the login |

JSON is enough for fixed content:

```json
{ "sections": [{ "id": "hello", "title": "Hello", "component": { "type": "text", "layout": "box", "text": "Hi!" } }] }
```

Code for a new section can have several in `sections`: each becomes one of its own. `sections` can also be a function of `(page, ctx)`, which only runs when the code is saved. Code is tried before it is kept. What goes wrong later only shows in its own section.

## Signing in

The manifest's `auth` has one of five types. A plugin can't keep a secret: everyone can read it. Only `reference` has one, because there is no other way.

| `type` | For sites that |
|---|---|
| `oauth2-pkce` | Exchange a code for a token at `tokenUrl`. Set `"codeChallengeMethod": "plain"` for those that don't know `S256` |
| `oauth2-implicit` | Send the token straight back. No `tokenUrl` |
| `reference` | Do as Hikka: `authorizeUrl` gets `clientId` as `reference` and the scopes with commas, and answers with the `reference` of a request. `tokenUrl` trades that and `clientSecret` for a token. Only where the site accepts that apps publish the secret |
| `password` | Only take the name and password. The app asks for them, sends them to `tokenUrl` once and never keeps them. As an OAuth form, or with `"passwordFormat": "json"` as a `PUT` of `username` and `password`. `tokenAt` says where the token is in the answer, such as `context.session_token` |
| `token` | Let people make a token themselves, which they paste into the app |

`password` and `token` need no `clientId`, `redirectUri` and `authorizeUrl`. With `pageUrl`, the app links to where an account or a token is made.

- While `clientId` is empty, the app shows no library and no sign-in. Everything else works, so a plugin can be ready before it is registered.
- `tokenHeader` names the header that carries the bare token, where that isn't `Authorization: Bearer`.
- `attachTo` lists how addresses that carry the login start. A `*` stands for one part of the path: `https://api.example/manga/*/status`.
- Addresses under `attachTo` only work for people who signed in. Read public things from others.

## Comments

Comments don't belong to a tracker. They come from a plugin of their own kind, and show on every tracker: as a tab on each series, and as a button on each chapter and in the reader. Under **Settings › Comments**, people choose the sites for series and those for chapters apart from each other, and as many as they like. A series with several shows one at a time, with a choice between them; a chapter has a button for each. A site that is a tracker as well keeps its comments here too, and the tracker lists that plugin under `requires`, so that both are added together. On the tracker's own series, they come first. See [`comments`](../comments).

- The manifest has `"kind": "comments"` and needs no `theme`, `tabs` or `tracking`. Give it an `icon.png`: the app shows it beside the comments button.
- `"commentsOn": ["series"]` is for sites where people only talk about whole series, and `["chapters"]` for the opposite. Without it, both are there.
- `"sortsComments": true` gives people a choice between the best and the newest. `thread` then returns a second id, `newest`.
- `plugin.ts` exports a `CommentsPlugin`: `search`, `links`, `thread` and `comments`.
- The app finds the series by its names and by the pages that both sites link to, and asks when it isn't sure. For trackers under `"seriesOf": ["dev.comick"]` it uses their ids and doesn't search.
- `thread` says where people talk about a chapter, and at what address they can write. The app opens that address in the browser.

```bash
# In the app's repository, see below
cd core && cargo run -p vendetta-cli -- ../plugins/dist YOUR.TRACKER comments SERIES [CHAPTER]
```

## Try it

```bash
bunx --package typescript tsc -p .    # check the types, also of the tests and build.ts
bun test                              # with made-up answers
bun build.ts                          # look the manifests over, and bundle
```

To load the real pages, use `vendetta-cli` from [the app's repository](https://github.com/vendettaapp/vendetta), which has this one in its `plugins` folder:

```bash
cd core && cargo run -p vendetta-cli -- ../plugins/dist YOUR.ID check    # load every section
```

`vendetta-cli` can also print one `page`, `section`, `search`, `series`, `covers` or `chapters`. Give pages their `params` like `"ranking?type=trending"`, and sections `cursor=2` for more.

## Publish a repository

A repository is a folder of static files, so any web host with HTTPS works.

```bash
bun build.ts new-key ~/my-key.pem                         # once
SIGNING_KEY=~/my-key.pem bun build.ts ~/my-site "My Trackers"
```

1. Put the folder online and share its address. People add it under **Repositories**.
2. For an update, raise `version` in the manifest and run the second command again. Older versions stay in the folder. A signed folder needs the key every time.
3. If an update needs a newer app, raise `minAppVersion`. Older apps keep getting the newest version they can run.

**Keep the key file safe and private.** Anyone who has it can publish updates in your name. If you lose it, everyone has to approve your new key by hand before they get updates.

Signing is optional, but unsigned repositories are shown as "Not signed", and people who control the web host could then change the plugins.
