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
- `SYNC_MIN_APP_VERSION` default: `2.2.0` (`0.0.0` turns the check off)
- `SYNC_APP_UPDATE_URL` default: `https://play.google.com/store/apps/details?id=app.cragindex.mobile`
- `SYNC_ADMIN_EMAIL` default: `admin@local`
- `SYNC_ADMIN_PASSWORD` default: `admin1234`
- `SYNC_ADMIN_NAME` default: `Local Admin`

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
SYNC_MIN_APP_VERSION=2.2.0   # default; 0.0.0 turns the check off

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
| `/admin…`, `/privacy…`, `/delete-account…` | browser pages, no header |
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
