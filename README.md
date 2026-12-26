# Vendetta plugins

The trackers and comments of [Vendetta](https://github.com/vendettaapp/vendetta), a manga app for iPhone and Android that is built around
trackers. Each plugin is a manifest and some TypeScript that returns data; the app draws it.

They only use official APIs, and all are unofficial: none of these sites made or approved them. There are no reading sources here.

| Tracker | Pages and search | Sign-in and library | Comments |
|---|---|---|---|
| Comick | Yes | Yes | Yes |
| MangaBaka | Yes | Yes; saving hasn't been tried much | |
| AniList | Yes | Written, needs testing | |
| Kitsu | Yes | Written, needs testing | Yes |
| MangaUpdates | Yes | Written, needs testing | Yes |
| Hikka | Yes | Written, needs testing | Yes |
| Bangumi | Yes | Written, needs testing. With a token | |
| Shikimori | Yes | Not yet: the app has to be registered there | Yes |
| MyAnimeList | Written; [the app has to be registered there](trackers/myanimelist/README.md) before anything works | The same | |

The app comes with all of these but the last. You only need this repository to change them or to make your own.

## Folders

| Folder | What is in it |
|---|---|
| `trackers` | One folder for each tracker |
| `comments` | One for each site whose comments show in the app |
| `shared` | Code that several of them use |
| `sdk` | `vendetta.d.ts`: everything a plugin can return and use |
| `docs` | [How to make a plugin and publish it](docs/GUIDE.md) |

## Work on them

Needs only [Bun](https://bun.sh).

```bash
bunx --package typescript tsc -p .    # check the types
bun test                              # with made-up answers; nothing is asked of the sites
bun build.ts                          # check the manifests, and bundle into dist/
```

Raise `version` in the manifest with every change, or apps that have the plugin won't get it.

## Reports and licence

[Something is wrong, or a tracker is missing?](https://github.com/vendettaapp/vendetta-plugins/issues/new/choose) Corrections are welcome as
pull requests; its form says what to check. Plugins for reading, and links to places to read that aren't official, don't belong here.

[Mozilla Public License 2.0](LICENSE). Names and logos of the trackers belong to them.
