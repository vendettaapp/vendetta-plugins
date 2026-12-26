# Vendetta plugins

The trackers and comments of [Vendetta](https://github.com/vendettaapp/vendetta), a manga app for iPhone and Android that is built around
trackers. Each plugin consists of a manifest and TypeScript code that returns data, which the app draws.

The plugins only use official APIs, but they are unofficial: none of these sites made or approved them. This repository contains no reading sources.

| Tracker | Pages and search | Sign-in and library | Comments |
|---|---|---|---|
| Comick | Yes | Yes | Yes |
| MangaBaka | Yes | Yes; saving is barely tested | |
| AniList | Yes | Written, needs testing | |
| Kitsu | Yes | Written, needs testing | Yes |
| MangaUpdates | Yes | Written, needs testing | Yes |
| Hikka | Yes | Written, needs testing | Yes |
| Bangumi | Yes | Written, needs testing. Signs in with a token | |
| Shikimori | Yes | Not yet: the app must be registered with the site | Yes |
| MyAnimeList | Written; only works after [the app is registered with the site](trackers/myanimelist/README.md) | The same | |

The app includes all of these except MyAnimeList. You only need this repository to change them or to write your own.

## Folders

| Folder | Content |
|---|---|
| `trackers` | One folder for each tracker |
| `comments` | One folder for each site whose comments the app can show |
| `shared` | Code that several plugins use |
| `sdk` | `vendetta.d.ts`: the types of everything a plugin can return and use |
| `docs` | [How to write and publish a plugin](docs/GUIDE.md) |

## Development

The only requirement is [Bun](https://bun.sh).

```bash
bunx --package typescript tsc -p .    # check the types
bun test                              # run the tests, which send no requests to the sites
bun build.ts                          # check the manifests and bundle the plugins into dist/
```

Raise `version` in the manifest with every change, otherwise installed plugins aren't updated.

## Reports and licence

Please [open an issue](https://github.com/vendettaapp/vendetta-plugins/issues/new/choose) if something is wrong or a tracker is missing. Pull requests
are welcome; the template lists what to check. Plugins for reading and links to unofficial reading sites don't belong here.

[Mozilla Public License 2.0](LICENSE). Names and logos of the trackers belong to them.
