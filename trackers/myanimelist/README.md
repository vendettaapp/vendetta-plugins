# Registering the app with MyAnimeList

MyAnimeList answers nothing without a client ID. Until `auth.clientId` in [`manifest.json`](manifest.json) has one, `build.ts` leaves this plugin out,
so neither the app nor a repository offers it.

1. Sign in to MyAnimeList, and open `https://myanimelist.net/apiconfig`: **Account Settings › API › Create ID**.
2. Fill in the form:

   | Field | What goes there |
   |---|---|
   | App Name | Vendetta |
   | App Type | **other**. With "web" there would be a secret, which an app can't keep |
   | App Description | A manga reader for iPhone and Android that keeps the reader's MyAnimeList in step |
   | App Redirect URL | `party.cleo.vendetta:/oauth/myanimelist`, exactly like this |
   | Homepage URL | The app's page on GitHub |
   | Commercial / Non-Commercial | Non-commercial |
   | Name / Company Name, Purpose of Use | Yours, and "hobbyist" |

3. Read and accept the API agreement, and send it.
4. Copy the **Client ID** into `auth.clientId` in `manifest.json`. No client secret is needed.
5. `bun build.ts` lists the plugin from then on. Try it with a real account before it goes online: signing in, a new series, a chapter, both dates, a note,
   reading something again, and removing a series.

The agreement asks to keep the client ID to yourself. In an app that everybody can take apart, nobody can, and other open apps for this site publish theirs
as well. It isn't a secret in the sense of a password: nobody can sign in with it alone. The site can take it back, though, and that is the risk.

What the API doesn't say, and what has to be seen with a real account:

- Dates can be sent as `start_date` and `finish_date`. The API's page only lists them in answers. An empty one is sent to remove a date.
- Notes come with the list, because every field of `list_status` is asked for by its name.
- If the site counts a reread by itself, the plugin puts its own count right afterwards.
