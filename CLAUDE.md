# CLAUDE.md

## Project Overview

Debarras ("clearout") is a web app to sort your movie and TV backlog by swiping cards:
right = watched, up = want to watch, left = not now, down = details. Lists export to IMDb as CSV.

Status: spec in progress. Use cases are being finalized; do not build features that are not listed under "Use cases".

## Constraints (decided)

- **Free, non-commercial.** The app uses the free TMDb API tier: no ads, no paid tier, no paywalled features.
  TMDb and JustWatch attribution must appear in the footer ("This product uses the TMDb API but is not endorsed or certified by TMDb").
- **Donations: undecided.** Do not add a donation link until TMDb confirms in writing that a donation-funded app with no revenue goal counts as non-commercial.
- **No LLM in the core.** Filtering uses TMDb `/discover` parameters; queue order and taste scoring are plain rules and SQL. No per-call paid services. An LLM natural-language search is a possible phase-3 option only.
- **Cache TMDb data and refresh it periodically** (`CACHE_TTL_DAYS`), because TMDb limits how long data may be kept.
- **The TMDb key stays on the backend** (Doppler secret `TMDB_API_KEY`). The frontend only calls this app's own `/api` endpoints.
- **Privacy (Quebec Law 25 / GDPR):** account deletion and data export must exist before a public launch.

## Stack

Same as PopRoom / Apercu / BotWhy:
- Frontend: React + Vite (`/frontend`), nginx image, port 3002
- Backend: FastAPI + SQLAlchemy + pymysql (`/backend`), port 8002
- Database: shared MySQL in the cluster, database `debarras` (create by hand, see `sql/init.sql`)
- Deploy: Docker Hub images `jeanmichelbb/debarras-fe` and `-be`, Kustomize in `/k3s`, ArgoCD Image Updater, Doppler secrets, Traefik ingress, Cloudflare. Hosts: `debarras.sacenpapier.org` and `debarrasapi.sacenpapier.org`.

## Use cases (draft, to confirm)

Phase 1
1. Swipe right (watched), up (want), left (not now), down (details).
2. After "watched", one-tap rating: loved / fine / disliked.
3. Undo, and edit any past decision.
4. Queue order: finish franchise, then same director, then lead actors, then trending.
5. Bulk action: mark a whole franchise watched.
6. Filters: movie/TV, genre, year, minimum rating.
7. TV progress: all watched / some seasons / dropped.
8. Detail sheet: description, trailer, ratings, cast, reviews, where to watch, more by this director/actor, "Behind the scenes" facts from Wikipedia (e.g. why a series' second season changed).
9. Import an IMDb ratings or watchlist CSV (skip what is already decided).
10. Export one CSV per bucket for IMDb list import.
11. Accounts, account deletion, data export. Sign-up (decided): passkey-only (WebAuthn), no email or phone, with a one-time recovery code shown at sign-up and the option to add more passkeys. Passkeys are bound to the domain, so do not change `debarras.sacenpapier.org` after launch. The draft email/password `backend/auth.py` is obsolete and must be rewritten. Onboarding is optional: "Help us find your filters" (movie/TV, genres) or "Skip and start swiping" (skip is the default action).

11b. User trivia: signed-in users submit short facts (max ~280 chars) about a title, in FR or EN. Others upvote or report them. Shown in the detail sheet under "Behind the scenes", above the Wikipedia excerpt, ordered by votes.
   - Moderation: new facts are visible only after approval (admin queue) until a user has 3 approved facts, then they post directly. 3 reports hide a fact pending review. Per-user rate limit on submissions.
   - Source field is optional (link); no HTML, no links other than the source field.
   - Rules: users keep authorship but grant the app a license to display it; deleting an account deletes its trivia (or anonymizes it, to be decided).

Phase 2
12. Taste profile from director / actor / genre / keyword weights.
13. "Not now" titles resurface when they match the taste profile, with a "because you liked..." reason.
14. Tonight's pick from the want list (runtime, mood, streaming service).
15. Availability alerts, shared list with a partner, taste stats.

Phase 2b: items 16 to 23 built on 2026-11-21 (not yet deployed). Ranked by fit with the purpose below.

Purpose test for every feature: it must help the user decide faster, or remember what they decided. The core is sorting a backlog by swiping. If a feature does neither, skip it.

Build order:
16. **Worth a rewatch.** A flag on a Seen title (not a new status). One tap in the rating step. Lists gets a filter for it; export and "Tonight's pick" can use it.
17. **Taste card at 25 swipes.** Shown once as a sheet, openable again from Settings. Top 3 genres, favourite decade, movies against series, keep ratio, and a "More like this" button. Needs the title's genres saved at swipe time. A fuller card (director, actor) at 100 swipes. Count swipes on the server.
18. **One universal list.** Replaces the three tabs. Chips: All, Want, Seen, Not now, with counts. Opens on Want. Search always covers all statuses and switches to All. Each row shows a status stamp. Export follows the chip.
19. **Collections page.** Franchise browse with progress ("7 of 33 seen"). Two sources: TMDb collections (Harry Potter) and a small curated table of TMDb id lists (for example Marvel, which TMDb splits into about 10 collections).
20. **Quiet badges.** Computed from existing swipes: finish a collection, swipe milestones (25, 100, 500), one film from every decade, rewatch lover. Small marks only, no extra screen.
21. **"Coming soon" pile.** A separate button next to the filter button. Never mixed into the normal pile. Reuses the "More like this" pile and its top bar. Up (Want) and left (Not now) only; Seen is off until the release. The card shows the release date. Junk filter: poster and overview present, confirmed release date (`with_release_type` and region), date window of today to 12 months ahead, sort by popularity and read only the first pages, hide "Untitled" or "TBD" titles, hide talk, news and reality series.
22. **Calendar feed (ICS).** A private, long, secret link in Settings. Shows the release day of Want titles in Apple, Google or Outlook calendar. Needs item 21 to be useful.
23. **Trakt or Letterboxd import.** One time, for users with history. Trakt has a free OAuth API; Letterboxd is a CSV import.

How items 16 to 23 work (as built):
- Schema: new columns on `user_titles` (`rewatch`, `genre_ids`, `release_date`) and `users.cal_token`. `backend/database/migrate.py` adds missing columns at startup, so no manual SQL on the cluster.
- 16: `PATCH /swipe/{type}/{id}` sets the flag (Seen only; a new status clears it). A toast after each Seen swipe and a chip in the detail sheet set it. Lists has a Rewatch filter. `/export/rewatch` and `/export/all` exist.
- 17: `GET /me/taste` (ready at 25 decisions, full at 100). Opens once per level per device, from Settings at any time. "More like this" uses the `related` pile.
- 18: Lists chips All, Want, Seen, Not now. Opens on Want. Search covers all statuses. Export follows the chip.
- 19: `backend/collections_data.py` (TMDb collection ids and a hand-made Marvel id list; checked against live TMDb). Opened from a row in Lists.
- 20: `GET /me/badges`, shown at the bottom of the taste card. Marks: 25, 100, 500 sorted; every decade 1970s to 2020s; 5 rewatch; finished collection.
- 21: `GET /titles/queue?source=soon`, button next to the filter button. Up and left only. Junk filters in `queue_builder.build_soon`.
- 22: `GET/POST/DELETE /me/calendar` and public `GET /calendar/{token}.ics`. A new link replaces the old one.
- 23: Letterboxd CSV (found on TMDb by title and year) and IMDb CSV share `POST /import`. Trakt import (`POST /import/trakt`, public profiles) is off until the secret `TRAKT_CLIENT_ID` is set (free app at trakt.tv/oauth/applications).

- Follow-up bar (built): after a Seen or Not now swipe, an optional bar shows for 7 seconds. Seen: 1 to 5 stars, "Worth a rewatch", and for a series Finished, Still watching or Dropped. Not now: Never heard of it, Not interested or Maybe later. Want has none. The same fields are in the detail sheet. `PATCH /swipe/{type}/{id}` saves them. Ratings are 1 to 5 stars (old 1, 2, 3 became 1, 3, 5 at the first start). 1 or 2 stars and Dropped series do not seed the pile and do not shape the taste card. 

How the answers change the app (built):
- Pile seeds: drawn at random from the last 12 liked titles, by weight (5 stars 4, 4 stars 3, others 2). 1 or 2 stars and Dropped never seed.
- Not interested: a genre is left out of the pile (not for "More like this", person or studio piles) after 3 such titles in it, if they outnumber the liked titles of that genre. A card is dropped when more than half of its genres are left out.
- Maybe later returns after 21 days, Worth a rewatch after 180 days (by `decided_at`, so a new swipe resets the clock). Up to 3 come first on page 1 of the normal pile. Never heard of it has no effect (skipped on purpose).
- Rewatch pile: `source=rewatch`, opened from the Lists "Swipe the rewatch pile" chip.
- Lists: star pill on Seen tiles, sort "Most stars", chip "Still watching" (`progress=watching`, count in `/swipes/stats` as `watching`).
- Taste card: genre bars weight 5 stars x3 and 4 stars x2; `stars` counts 5 to 1 shown as bars.
- Calendar feed: next episode day of each series marked Still watching (`next_episode_to_air`, cache version 6, max 25 series).
- Not built: badges for stars/finished series, and stars/progress in CSV export and import.

Not recommended for now (off purpose or large effort). Keep for later, only if users ask:
24. **Public profiles and sharing.** Opt-in, private by default, share chosen items only (badges, top genres, collection progress), no free text, no full lists, shareable badge or taste image. Needs privacy settings (Law 25 / GDPR).
25. **Features unlocked by swipe count.** Do not lock anything. The taste card at 25 swipes already gives the same feeling. If used at all, lock only new features, never Lists, export, filters or import.
26. **Browser extension** that marks "Seen" on Google and IMDb results. Google has no API for this.
27. **Stremio add-on** that shows the Want list.

Decided:
- **Guest mode (built).** "Try it first" creates a user with no passkey (`POST /auth/guest`, limited to 10 per hour per IP, 365-day token). Adding a passkey later keeps the same user id and all swipes. A sheet asks once after 15 swipes, and Lists shows a banner. Guest data is never deleted.
- **New users start with well-known titles (built).** Fewer than 30 decided titles: movies come from one `/discover` query per decade (box office and vote count), series by votes and popularity, mixed at random. After 30 decisions the normal trending filler returns.
- **Languages: French and English. Default English, no auto-detection; the user switches only in Settings.** UI is translated (i18n); TMDb requests use the user's language (`fr-CA` / `en-US`); fun facts fall back to English when the French article is missing.
- **Fun facts: "Behind the scenes" from Wikipedia, no LLM.** IMDb ID -> Wikidata (P345) -> en/fr Wikipedia article -> excerpt of the Production / Development / Casting / Reception sections, with a "read more" link. Wikipedia text is CC BY-SA: credit Wikipedia and link the article. Titles without an article show nothing.

## Version 1 scope (build first, then iterate)

In: passkey sign-up, FR/EN UI, optional onboarding, swipe (watched / want / not now) with undo, queue (franchise, director, cast, trending), filters (movie/TV, genre, year, rating), detail sheet (description, trailer, ratings, cast, where to watch, Wikipedia "Behind the scenes"), IMDb CSV import, CSV export per bucket, bucket browsing, account deletion and data export, attribution footer.

Out until v1 is used: user trivia, one-tap rating after "watched", franchise bulk action, TV season progress, all phase-2 items.

## API call strategy (TMDb, Wikidata, Wikipedia)

Principle: cache first, fetch lazily, prefetch gradually. TMDb's old per-key limit was removed in 2019; a soft ceiling of about 40 requests/second remains, enforced per IP (not per API key), and over-limit calls get HTTP 429. All users share the cluster's IP budget, so the limiter must be global. Stay far below it.
- `append_to_response` accepts up to 20 sub-requests (forum statement, not official docs): use one details call per title instead of several.
- Cache keys include the language (`lang`): French overviews are often empty, so fall back to `en-US` for missing fields and cache each language separately.
- Refresh cached titles using TMDb's `/movie/changes` and `/tv/changes` (once a day) instead of only a blind TTL; TTL stays as a fallback. (From memory: confirm in the TMDb docs before building.)

1. **Cards come from list endpoints** (discover, trending, collection, person credits, recommendations). They already return title, poster and overview, so no per-card details call.
2. **Details only when needed:** the detail sheet (swipe down) fetches `/{type}/{id}` with `append_to_response` in one call. After a short idle delay the app may prefetch details for the top card only.
3. **`imdb_id` is resolved lazily,** at export time or by a background job, not on every swipe. IDs never change, so they are cached forever.
4. **Cache layers:** in-memory TTL for hot lists (trending 1h, person credits and collections 24h-7d); MySQL `title_cache` for details (refresh after `CACHE_TTL_DAYS`); posters load straight from TMDb's image CDN (not counted against the API). Wikidata and Wikipedia results are cached for weeks.
5. **Shared cache:** one cache serves all users, so popular titles are fetched once and the hit rate rises with usage.
6. **Single-flight:** concurrent requests for the same key share one upstream call.
7. **Global rate limiter** (token bucket, well under TMDb's limit) with backoff on 429. If TMDb errors, serve stale cache instead of failing.
8. **Queue paging:** return 10-20 cards at a time; the frontend asks for the next batch when 5 remain.
9. **Imports run as a background job** with bounded concurrency (about 10-20 parallel `/find` calls), resumable, with progress shown. 1,000 rows should take about a minute.
10. **Wikipedia and Wikidata:** lazy (only when the sheet opens), with a proper User-Agent, and negative results cached too ("no article").

## Swipe states

| Status    | Gesture | Meaning                          | Resurfaces?        |
|-----------|---------|----------------------------------|--------------------|
| watched   | right   | seen it (optional rating 1-3)    | no                 |
| want      | up      | on my watchlist                  | no                 |
| not_now   | left    | don't know it / not now          | yes, in phase 2    |

## Data model (draft)

`users` (no email or phone), `passkeys` (credential_id, public_key, sign_count), `recovery_codes` (hashed, used_at), `title_cache` (slimmed TMDb JSON per title and language, with refreshed_at; key = media_type, tmdb_id, lang), `user_titles`
(user, media_type, tmdb_id, imdb_id, title, year, poster, status, rating, decided_at),
`trivia` (media_type, tmdb_id, user_id, lang, text, source_url, status pending/approved/hidden, created_at),
`trivia_votes` (trivia_id, user_id, unique), `trivia_reports` (trivia_id, user_id, reason, unique),
and in phase 2 a `taste_weights` table.

IMDb has no write API: the user imports the exported CSV into an IMDb custom list by hand.
