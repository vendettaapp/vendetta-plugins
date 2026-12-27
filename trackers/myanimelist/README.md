# Registering the app with MyAnimeList

The API of MyAnimeList rejects all requests without a client ID. While `auth.clientId` in [`manifest.json`](manifest.json) is empty, `build.ts` skips this
plugin, so neither the app nor a repository contains it.

1. Sign in to MyAnimeList, and open `https://myanimelist.net/apiconfig`: **Account Settings › API › Create ID**.
2. Fill in the form:

   | Field | Value |
   |---|---|
   | App Name | Vendetta |
   | App Type | **other**. The type "web" needs a client secret, which an app can't keep secret |
   | App Description | A manga reader for iPhone and Android that syncs the user's MyAnimeList |
   | App Redirect URL | `party.cleo.vendetta://oauth/myanimelist`, exactly like this. With only one slash, MyAnimeList puts `http://` in front, and signing in fails |
   | Homepage URL | The app's page on GitHub |
   | Commercial / Non-Commercial | Non-commercial |
   | Name / Company Name, Purpose of Use | Your name, and "hobbyist" |

3. Read and accept the API agreement, and submit the form.
4. Copy the **Client ID** into `auth.clientId` in `manifest.json`. No client secret is needed.
5. `bun build.ts` now includes the plugin. Test it with a real account before publishing it: signing in, adding a series, progress, both dates, a note,
   rereading, and removing a series.

The agreement asks to keep the client ID confidential. This isn't possible in an app, because everyone can extract it, and other open-source apps for this
site publish theirs as well. Nobody can sign in with the client ID alone, but the site can revoke it.

The API documentation doesn't mention the following, so it must be tested with a real account:

- Dates can be saved with `start_date` and `finish_date`, which the documentation only lists in responses. An empty value clears a date.
- The library contains notes, because the plugin requests every field of `list_status` by name.
- If the site raises the reread count itself, the plugin corrects it with a second request.
