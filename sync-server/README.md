# Local Sync Server

This is the first local bootstrap for the future sync backend described in `roadmap-rozsireni.md`.

Current scope:

- local Postgres-backed persistence
- SQL migrations in `sync-server/migrations`
- local admin web at `GET /admin`
- admin auth with roles `admin` and `editor`
- normalized public catalog tables `catalog_areas`, `catalog_crags`, `catalog_sectors`, `catalog_routes`
- `GET /health`
- `GET /app-version`
- `POST /feedback`
- `POST /accounts/upsert`
- `GET /accounts/:userId`
- `POST /sync/push`
- `GET /sync/pull`
- `GET /catalog/routes`
- `GET /catalog/areas/:areaId/photos`
- `POST /catalog/areas/:areaId/photos`
- `GET /catalog/routes/:routeId/photos`
- `POST /catalog/routes/:routeId/photos`
- `POST /catalog/areas` (zveřejní oblast samotnou, i bez cest; tělo `{ area: { id, name, type, preview_uri, latitude, longitude } }`, vrací `publication.mode`: `created`, `updated` nebo `duplicate`)
- `POST /catalog/area-icons/:areaId` (ikona oblasti; veřejná od nahrání, jedna na uživatele a oblast, vrací `url`)
- `GET /catalog/photos/:photoId/file?variant=thumb|full`
- `DELETE /catalog/photos/:photoId`
- `POST /admin/api/auth/login`
- `GET /admin/api/auth/me`
- `POST /admin/api/auth/logout`
- `GET /admin/api/accounts`
- `PUT /admin/api/accounts/:userId`
- `DELETE /admin/api/accounts/:userId`
- `GET /admin/api/catalog/routes`
- `POST /admin/api/catalog/routes`
- `PUT /admin/api/catalog/routes/:id`
- `DELETE /admin/api/catalog/routes/:id`
- `GET /admin/api/feedback`
- `POST /admin/api/feedback/:id/status`
- `GET /admin/api/catalog-photos/storage`
- `DELETE /admin/api/catalog-photos/:photoId`
- `GET /admin/api/admin-users`
- `POST /admin/api/admin-users`
- `PUT /admin/api/admin-users/:id`
- `DELETE /admin/api/admin-users/:id`
- tombstones for deletes
- idempotency via optional `clientMutationId`

Current limitations:

- still a local/dev bootstrap, not a production-hardened backend
- sync API itself is still intentionally unauthenticated
- not wired into the mobile app yet

## Run

Install server dependencies once:

```bash
cd sync-server
npm install
```

Then from the repository root:

```bash
npm run sync:server
```

## Tests

```bash
cd sync-server
npm test
```

Uses the test runner built into Node (`node --test`, Node 18+), so the tests
need no extra dependency and no database. Test files live in `tests/` and are
named `*.test.js`; `npm test` discovers them on its own.

Covered so far are the pure modules where a bug is most expensive and hardest
to spot from the outside:

| File | What it guards |
| --- | --- |
| `tests/app-version.test.js` | version comparison and the 426 for outdated clients; also the invariant that `latestVersion` is never below `minVersion` |
| `tests/auth-crypto.test.js` | password hashing and verification, opaque tokens, session-token hashes |
| `tests/catalog-model.test.js` | `normalizeCatalogEntry` (the gate every catalog write goes through) and duplicate scoring |
| `tests/catalog-history.test.js` | the edit diff a moderator approves against |
| `tests/backup-plan.test.js` | backup retention - which dumps are kept and which are deleted |
| `tests/backup-s3.test.js` | AWS SigV4 request signing, checked against signatures produced independently by `botocore` |

Modules that talk to the database are not covered yet - those need a running
Postgres and belong to a separate integration suite.

## Backups

The database is backed up by a separate Railway service that runs
`backup/backup.js` on a cron schedule: one `pg_dump`, verify, upload, prune,
exit. It runs from the same image as the server, with a different start
command, so `postgresql-client` is part of this `Dockerfile`.

Setup, environment variables, the restore procedure and why a logical dump is
kept alongside Railway's volume snapshots: **[backup/README.md](backup/README.md)**.

Short version:

```bash
BACKUP_DATABASE_URL='postgres://climbapp:climbapp@127.0.0.1:5432/climbapp_sync' \
BACKUP_DIR=./tmp-zalohy \
node backup/backup.js
```

The catalog of routes and the contributors' pending submissions are the only
data here that cannot be rebuilt from git, which is what the backup is for.

## Run In Docker

From the repository root:

```bash
npm run sync:server:docker:up
```

The server will be available on:

```bash
http://localhost:4000/health
```

Admin web:

```bash
http://localhost:4000/admin
```

Stop it with:

```bash
npm run sync:server:docker:down
```

Follow logs with:

```bash
npm run sync:server:docker:logs
```

Optional env vars:

- `PORT` standard platform port, used by Railway and similar hosts
- `SYNC_SERVER_HOST` default: `0.0.0.0`
- `SYNC_SERVER_PORT` default: `4000`
- `SYNC_DATABASE_URL` default: `postgres://climbapp:climbapp@127.0.0.1:5432/climbapp_sync`
- `SYNC_POSTGRES_PORT` default: `5432` in Docker Compose
- `SYNC_POSTGRES_DB` default: `climbapp_sync`
- `SYNC_POSTGRES_USER` default: `climbapp`
- `SYNC_POSTGRES_PASSWORD` default: `climbapp`
- `SYNC_MIN_APP_VERSION` default: `3.2.4` (`0.0.0` turns the check off)
- `SYNC_APP_UPDATE_URL` default: `https://play.google.com/store/apps/details?id=app.cragindex.mobile`
- `SYNC_ADMIN_EMAIL` default: `admin@local`
- `SYNC_ADMIN_PASSWORD` default: `admin1234`
- `SYNC_ADMIN_NAME` default: `Local Admin`
- `SYNC_MODERATOR_DIGEST_INTERVAL_MINUTES` default: `60` (`0` turns the daily
  moderator digest sweep off)
- `SYNC_NOTIFICATION_RETENTION_INTERVAL_HOURS` default: `24` (`0` turns the
  notification retention sweep off)
- `SYNC_EMAIL_QUEUE_INTERVAL_MINUTES` default: `5` (`0` turns the e-mail queue
  sweep off)
- `EMAIL_PROVIDER` `resend` or `log`; unset means e-mails are queued but not
  sent
- `EMAIL_API_KEY` required by `resend`
- `EMAIL_FROM` sender address, required by `resend`
- `GOOGLE_WEB_CLIENT_ID` Web OAuth client ID from Google Cloud Console; the
  audience of the ID token the app sends. Unset means `POST /auth/google`
  answers 503 and `GET /auth/providers` reports `google: false`
- `GOOGLE_ANDROID_CLIENT_ID` optional extra accepted audience
- `GOOGLE_IOS_CLIENT_ID` optional extra accepted audience
- `GOOGLE_EXTRA_CLIENT_IDS` optional comma-separated list of further
  accepted audiences, useful while rotating OAuth clients
- `SYNC_PUBLIC_URL` public base URL, used to build the unsubscribe link

Reset the local store:

```bash
npm run sync:server:reset
```

## Deploy To Railway

Recommended Railway setup:

1. Push this repository to GitHub.
2. In Railway create a new project.
3. Add a PostgreSQL service.
4. Add a new service from GitHub for this repository.
5. In the service settings set `Root Directory` to `/sync-server`.
6. Railway will then build the service from `sync-server/Dockerfile`.
7. Set a reference variable in the backend service:

```txt
DATABASE_URL=${{Postgres.DATABASE_URL}}
```

8. Set bootstrap admin variables in the backend service:

```txt
SYNC_ADMIN_EMAIL=your-admin@example.com
SYNC_ADMIN_PASSWORD=change-this-now
SYNC_ADMIN_NAME=Your Admin Name
```

9. Deploy.

After deploy:

- health: `https://<your-service-domain>/health`
- admin: `https://<your-service-domain>/admin`

Notes:

- the server already supports Railway `PORT`
- on Railway the server defaults to `::` binding for dual-stack/private networking compatibility
- the Docker image intentionally uses a Debian-based Node image instead of Alpine to avoid private DNS issues in some Railway environments
- `railway.json` in the repo sets Dockerfile builder and `/health` healthcheck
- `DATABASE_URL` works directly because the server also falls back to the standard platform env var
- do not keep the default `admin@local` / `admin1234` on a public deployment

## Account bootstrap

Minimal account bootstrap endpoint for local multi-user sync:

```bash
curl -X POST "http://localhost:4000/accounts/upsert" \
  -H "Content-Type: application/json" \
  -d "{\"userId\":\"alice@example.com\",\"username\":\"Alice\",\"email\":\"alice@example.com\"}"
```

Read account back:

```bash
curl "http://localhost:4000/accounts/alice%40example.com"
```

## Push contract

```json
{
  "userId": "local-user",
  "mutations": [
    {
      "entity": "areas",
      "operation": "upsert",
      "clientMutationId": "area-001",
      "record": {
        "id": "area-1",
        "name": "Labak",
        "type": "sport",
        "favorite": true,
        "preview_uri": null,
        "latitude": 50.8,
        "longitude": 14.2,
        "created_at": "2026-04-08T10:00:00.000Z",
        "synced": false
      }
    }
  ]
}
```

Delete example:

```json
{
  "userId": "local-user",
  "mutations": [
    {
      "entity": "areas",
      "operation": "delete",
      "clientMutationId": "area-001-delete",
      "id": "area-1"
    }
  ]
}
```

## Pull contract

Recommended local flow:

1. `POST /sync/push`
2. `GET /sync/pull?cursor=<last_seen_cursor>`

The server also accepts `since=<iso-date>` for easier inspection during early development.

Example:

```bash
curl "http://localhost:4000/sync/pull?cursor=0&userId=local-user"
```

The response returns:

- `cursor` as the latest server mutation cursor
- `next_since` as the latest ISO server timestamp found in the response
- `changes` grouped by entity

Each pulled item has:

- `id`
- `version`
- `server_updated_at`
- `deleted_at`
- `record`

## Public catalog

The local server also exposes a public route catalog for the app screen:

```bash
curl "http://localhost:4000/catalog/routes"
```

Search example:

```bash
curl "http://localhost:4000/catalog/routes?q=labak"
```

One area at a time, which is what the app's offline package and the
session-area context use (comma separated, up to 50 ids):

```bash
curl "http://localhost:4000/catalog/routes?area_ids=open-area-bor"
```

## Offline area package

The app can pre-download one area - route data and photos - so it needs no
signal under the crag (roadmap phase 4 of the contextual UI). The server side
is one bulk endpoint, so the app does not have to ask for photos area-first and
then route by route:

```bash
curl "http://localhost:4000/catalog/areas/open-area-bor/offline-manifest"
```

It returns the area with its route count, every visible photo of the area **and
of all its routes**, plus totals:

```json
{
  "area": { "id": "open-area-bor", "name": "Bor", "routeCount": 1 },
  "photos": [{ "id": "catalog-photo-…", "byteSize": 8229, "thumbByteSize": 1149 }],
  "totals": { "photoCount": 2, "fullBytes": 16458, "thumbBytes": 2298 }
}
```

The totals let the app show the download size before spending mobile data. The
bytes themselves come from the existing `GET /catalog/photos/:id/file`
(`?variant=thumb` for the preview), which is public, so the download needs no
headers.

## Community validation

A logged-in user can confirm or dispute three facts about a public route
without filing a full edit proposal (roadmap phase `O6`):

- `existence` - the route is really there
- `grade` - the grade matches
- `location` - the location matches

```bash
# confirm, with an optional note
curl -X POST "http://localhost:4000/catalog/routes/<id>/validations/grade" \
  -H "Authorization: Bearer <user token>" \
  -H "Content-Type: application/json" \
  -d '{"verdict":"dispute","note":"Spis VIII- nez VII+"}'

# withdraw my own vote
curl -X DELETE "http://localhost:4000/catalog/routes/<id>/validations/grade" \
  -H "Authorization: Bearer <user token>"

# public summary, including my own votes when a token is sent
curl "http://localhost:4000/catalog/routes/<id>/validations"
```

One vote per user, signal and route; voting again replaces the previous one and
voting the same way twice is handled by the client as a withdrawal. Every
catalog bundle carries the aggregate in `community_signals`, plus
`quality.community_validation_count` and `quality.community_dispute_count`, so
the app shows the badges without a second request. Moderators see the same
summary with the notes in the admin catalog panel, and a disputed route is
pushed into the "needs review" quality filter.

## Moderator notifications

Moderators are notified about the queue instead of polling it by hand
(roadmap phase `O12`). Notifications are addressed to the **app** account with
the same e-mail as the admin account; an admin without one has no inbox, which
the admin UI says out loud.

Types: `new_submission_pending`, `submission_flagged` (duplicate target, or an
unverified author with at least two rejected submissions), `new_report`,
`high_priority_report` (reason `unsafe` or `closed`) and `moderator_digest`.

```bash
# moderator inbox and unread count
curl "http://localhost:4000/admin/api/notifications?audience=moderator" \
  -H "Authorization: Bearer <admin token>"
curl "http://localhost:4000/admin/api/notifications/unread-count" \
  -H "Authorization: Bearer <admin token>"

# immediate | daily | off
curl -X PATCH "http://localhost:4000/admin/api/notifications/preferences" \
  -H "Authorization: Bearer <admin token>" \
  -H "Content-Type: application/json" \
  -d '{"moderator_frequency":"daily"}'

# run the digest sweep by hand (admin role only)
curl -X POST "http://localhost:4000/admin/api/notifications/digest-run" \
  -H "Authorization: Bearer <admin token>"
```

In `daily` mode single events are not delivered at all; the sweep
(`SYNC_MODERATOR_DIGEST_INTERVAL_MINUTES`, 60 by default) sends one summary per
window instead, counting from the last digest or the last 24 hours. The user
inbox takes the same `audience=moderator|user|all` filter, so a moderator can
separate the queue from their own notifications.

## Notification center and retention

The inbox leaves out the archive; history takes it all (roadmap phase `O14`):

```bash
# filters: status=all|inbox|unread|read|archived, type, from, to, q, audience
curl "http://localhost:4000/notifications/history?status=archived&limit=30" \
  -H "Authorization: Bearer <user token>"

# audit of delivery - marks read and records the click
curl -X PATCH "http://localhost:4000/notifications/<id>/clicked" \
  -H "Authorization: Bearer <user token>"

# tidy up without deleting
curl -X PATCH "http://localhost:4000/notifications/<id>/archive" \
  -H "Authorization: Bearer <user token>"
curl -X PATCH "http://localhost:4000/notifications/<id>/unarchive" \
  -H "Authorization: Bearer <user token>"
```

`GET /notifications/history` returns `{ items, total }`, so the app knows
whether "load older" is worth offering. Each notification carries `readAt`,
`clickedAt` and `archivedAt`, which the admin shows as a delivery audit.

Retention runs as a sweep in the server process, not as a database job:
a read ordinary notification is archived after 90 days and deleted a year after
that; moderation-relevant types (approvals, rejections, change requests,
resolved reports, flagged submissions, high priority reports) are archived only
after a year and never deleted automatically. The interval is
`SYNC_NOTIFICATION_RETENTION_INTERVAL_HOURS` (24 by default, `0` turns it off),
and `POST /admin/api/notifications/retention-run` runs it by hand.

## Publisher reputation

Reputation is computed, never stored (roadmap phase `O8`): the numbers come
from the submission queue, the routes a user owns, community signals and open
reports, so there is no score that can drift away from the queue.

```bash
# what the user sees in their profile
curl "http://localhost:4000/reputation/me" \
  -H "Authorization: Bearer <user token>" -H "X-App-Version: 2.3.0"

# who is worth verifying (admin or moderator)
curl "http://localhost:4000/admin/api/publisher-reputation?recommended=1" \
  -H "Authorization: Bearer <admin token>"
```

Levels are `newcomer` / `contributor` (3 approved) / `trusted` (10 approved) /
`verified`. Verification is recommended from five approved submissions, as long
as at most 25 % of reviewed submissions were rejected, no route of theirs has an
open report, and the community confirms more than it disputes. The
recommendation is only a shortlist - verifying stays a moderator decision, and
the actual switch is the existing account endpoint (admin role).

The response also carries `improvements`: the concrete steps that raise the
user's standing, which the app shows in the profile.

## E-mail notifications

E-mails go through `email_queue` in the database, not straight to the provider:
a transactional e-mail (approval, rejection) must survive a restart, and
without a provider the rows simply stay `pending` until one is configured.

```bash
EMAIL_PROVIDER=resend          # or `log` to print e-mails to the server log
EMAIL_API_KEY=re_...
EMAIL_FROM="CragIndex <noreply@cragindex.app>"
SYNC_PUBLIC_URL=https://sync.cragindex.app
```

What is sent: every notification whose recipient has `email_enabled`
(transactional), plus one weekly digest of new routes in watched areas for
`email_weekly_digest`. A failed send is retried up to five times with a
5/10/20/40-minute backoff, and no user gets more than ten e-mails an hour, so a
broken emitter cannot flood an inbox.

```bash
# what this server can actually deliver - the app locks the e-mail switch
# when the provider is missing
curl "http://localhost:4000/notification-channels" -H "X-App-Version: 2.3.0"

# queue state, and running it by hand (admin role)
curl "http://localhost:4000/admin/api/notifications/email-queue" \
  -H "Authorization: Bearer <admin token>"
curl -X POST "http://localhost:4000/admin/api/notifications/email-run" \
  -H "Authorization: Bearer <admin token>"
```

Every e-mail carries an unsubscribe link (`GET /unsubscribe?token=...`), which
turns `email_enabled` and the weekly digest off without a login and is exempt
from the app-version check, because a browser opens it.

## Feedback and bug reports

The app has a "report a bug / send feedback" entry in Settings. It posts to
`POST /feedback`, which is **public**: someone who hit a bug should not have to
create an account first to report it. A logged-in client sends its token too,
and the server links the report to that account from the token — the client
never sends identity itself.

The app attaches diagnostics automatically (app version, platform, OS version,
device), because a bug report without them is usually unusable and nobody
types them from memory. The feedback screen lists exactly what gets sent.

Limits: 5–4000 characters, 32 kB request body, 10 reports per IP per hour for
anonymous senders and 20 per hour per account. `kind` is `bug`, `idea` or
`other`, and anything unknown falls back to `bug`. An invalid `contactEmail` is
dropped rather than failing the report — it is optional and a broken address is
useless anyway.

`POST /feedback` is exempt from the app-version check on purpose: a report has
to get through precisely from an old version, since that version is usually why
the user is writing.

**Offline queue**: the app writes every report into a local SQLite queue
(`feedback_queue`) *before* trying to send it, so a report survives being
written at a crag with no signal. The queue is flushed on app start and
whenever the app returns to the foreground, and the feedback screen shows how
many reports are still waiting plus a manual retry.

Only `400`, `413` and `422` drop a report from the queue — those mean the
payload itself is permanently invalid. Everything else, including `426`
(outdated app), `401` and `404`, keeps it queued, because losing a user's bug
report is worse than one extra request per launch. A `426` report goes out by
itself once the user updates.

Admins and moderators triage it in the **Zpětná vazba** tab of the admin web, or
over the API:

```bash
curl "http://localhost:4000/admin/api/feedback?status=new" \
  -H "Authorization: Bearer <admin-token>"

curl -X POST "http://localhost:4000/admin/api/feedback/<id>/status" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin-token>" \
  -d '{"status":"triaged","adminNote":"see issue #42"}'
```

Statuses are `new`, `triaged`, `resolved` and `rejected`; moving to a closed
state stamps who closed it and when, and moving back clears that stamp.

**Account deletion**: deleting an account clears `contact_email` and `username`
on that user's feedback and detaches `user_id`, so no personal data is left
behind. The message text survives — it is an operational record of a bug, not a
user profile.

## Minimum app version

The app sends its version in an `X-App-Version` header on every request. The
server rejects anything older than the minimum with **426 Upgrade Required**,
so an outdated client cannot talk to a newer contract (sync, catalog, photos).

```bash
SYNC_MIN_APP_VERSION=3.2.4   # default; 0.0.0 turns the check off
SYNC_LATEST_APP_VERSION=2.6.0  # ohlasi novou verzi ve schrance i bez vynuceni

# Where the client sends the user to update. Defaults to Play, so a Railway
# deploy works without setting it. Override it to point somewhere else
# (another store, a direct APK) without shipping a new app version.
SYNC_APP_UPDATE_URL=https://play.google.com/store/apps/details?id=app.cragindex.mobile
```

`GET /app-version` reports `{ minVersion, enforced, updateUrl, versionHeader }`,
and `/health` carries `minAppVersion`. The app queries it on startup and shows
an "update required" screen instead of failing at every action; the server
enforces it per request, so the client check is UX only, not the gate.

A missing header counts as too old — versions released before this check do not
send one, and those are exactly the clients to stop. Comparison ignores
pre-release suffixes (`2.2.0-beta.1` passes as `2.2.0`) and treats missing parts
as zero (`2.2` == `2.2.0`).

**Exempt paths**, each for a reason:

| path | why |
| --- | --- |
| `GET /health`, `GET /app-version` | an old client must be able to ask |
| `/admin…`, `/privacy…`, `/delete-account…`, `/account…` | browser pages, no header |
| `POST /auth/change-username` | the public account page uses it to rename the account |
| `POST /auth/login`, `DELETE /auth/account` | the public account-deletion page uses these; deleting an account must work from an old app |
| `GET /catalog/photos/:id/file` | `<Image>` loads the bytes and cannot send custom headers |

Everything else — sync, catalog, photo lists, notifications, watchlist,
`/auth/register`, `/auth/me` — is enforced.

## Community photos

Users can attach photos to catalog **areas** and **routes**, and everyone sees
them. Bytes live in Postgres (`catalog_photos`), so the sizes are capped hard.

The client resizes and compresses before uploading (`src/services/imageCompression.ts`)
and sends two JPEG variants as base64:

| variant | longest edge | client target | server limit |
| --- | --- | --- | --- |
| `image` | 1440 px | 380 kB | 420 kB |
| `thumb` | 400 px | 80 kB | 90 kB |

The server only validates — it never re-encodes. It rejects anything that is
not JPEG, is outside 160–2200 px, or is over the limit, and caps the whole
request body at 1 MB. Re-encoding on the client also strips EXIF, so GPS
coordinates do not get published with the photo.

Quotas: 12 photos per area, 8 per route, 4 per user per place, 40 uploads per
user per 24 h. The same photo cannot be uploaded twice to one place (dedup by
SHA-256 checksum).

List endpoints return metadata only. The bytes come from
`GET /catalog/photos/:photoId/file`, which is public, sends `ETag` plus
`Cache-Control: immutable`, and answers `304` on `If-None-Match` — so `<Image>`
can point straight at it.

The author can delete their own photo (bytes are removed from the DB); an
admin or moderator hides it instead via `DELETE /admin/api/catalog-photos/:photoId`,
which keeps it auditable. `GET /admin/api/catalog-photos/storage` reports how
much space the photos take.

Upload example:

```bash
curl -X POST "http://localhost:4000/catalog/areas/open-area-labak/photos" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <user-token>" \
  -d '{"imageBase64":"<jpeg-base64>","thumbBase64":"<jpeg-base64>","width":1440,"height":1080,"caption":"Hlavni stena"}'
```

## Friends and linked sessions

The only place where one user reads another user's logbook data. Code lives in
`friends.js`, schema in migration `028`.

- Friendship is created only by a personal code (8 characters, shown in the app
  as `ABCD-EFGH` or as a QR code with the text `cragindex:friend:<code>`). There
  is no user search. Entering the code creates the friendship immediately; the
  code owner gets a `friend_added` notification and can remove or block.
- A friendship alone shares nothing. A user links one of their own sessions to
  a group and invites friends; each invited friend joins with their own session.
- `GET /linked-sessions/:groupId` returns other members' data only when the
  caller has joined the group and is still a friend of that member. Members who
  are not the caller's friends are reported only as `hiddenMemberCount`.
- Shared fields: session name, date, times, area name; per ascent route name,
  grade, style, success. Notes are never returned.
- Nothing is copied: ascents are read from the owner's `sync_records` at request
  time, so unfriending, blocking, leaving or deleting the account ends access.

| Method | Path | Purpose |
|---|---|---|
| GET | `/friends` | own code, friends, blocked users, pending session invites |
| POST | `/friends` | add a friend by `{ code }` (rate limited per IP) |
| POST | `/friends/code` | replace own code |
| DELETE | `/friends/:userId` | remove a friend |
| POST / DELETE | `/friends/:userId/block` | block / unblock |
| POST | `/friends/:userId/report` | report a user, stored as feedback (`app_screen = friends-report`) |
| GET | `/linked-sessions` | groups the caller has joined |
| POST | `/linked-sessions` | `{ sessionId, friendUserIds }` creates a group or invites into the existing one |
| POST | `/linked-sessions/:groupId/join` | accept an invite with `{ sessionId }` |
| DELETE | `/linked-sessions/:groupId` | decline an invite or leave |
| GET | `/linked-sessions/:groupId` | members and their shared ascents |

All of them require the app bearer token.

## Admin web

The local server now also serves a small admin web for managing:

- public open route catalog
- local sync accounts
- admin users and roles

Open it in the browser:

```bash
http://localhost:4000/admin
```

What it does:

- list, create, edit and delete catalog routes
- list, create, edit and delete sync accounts if you are logged in as `admin`
- list, create, edit and delete admin users if you are logged in as `admin`
- login with session token and bearer auth
- allow `editor` users to manage only the open catalog
- delete an account together with its synced local server data
- show a quick server summary
- show community validation signals and notes on a catalog route
- serve a moderator notification inbox with an unread badge, 45s polling and
  the immediate / daily / off frequency switch
- show the e-mail queue state and run the queue, the digest or the retention
  sweep by hand
- list publishers recommended for verification next to the review queue, with
  one-click verification for `admin`

Default first login on a fresh DB:

```txt
email: admin@local
password: admin1234
```

Override it with env vars before the first start if you want a different bootstrap admin.

Important:

- this is now a local Postgres-backed admin, still meant as local/dev bootstrap rather than production-hard backend
- schema is created through SQL migrations, not inline bootstrap SQL
- on first start with an empty DB, the server auto-imports legacy sync data from `sync-server/data/store.json`
- on first start with an empty DB, the server auto-migrates the old `public_catalog_routes` JSONB table into normalized catalog tables if that table exists
- otherwise it auto-seeds the public catalog from `sync-server/public-route-library.json`
- after migration, live data are stored in Postgres, not in those JSON files
- admin API is now authenticated, but the public sync API remains intentionally open for local development

## Notes for the next step

When we move to the real backend from the roadmap, this local server should map naturally to:

- Postgres tables with `deleted_at`, `server_updated_at`, `version`, `user_id`
- proper auth
- the same push/pull shape or a very close variant

The current Docker setup is intentionally minimal:

- one container for Postgres
- one container for the local sync server
- persisted Postgres volume
- optional legacy JSON import on empty DB
- ready to be extended later with auth, backend hardening and reverse proxy in `docker-compose.yml`
