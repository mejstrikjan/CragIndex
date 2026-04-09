# Local Sync Server

This is the first local bootstrap for the future sync backend described in `roadmap-rozsireni.md`.

Current scope:

- local Postgres-backed persistence
- SQL migrations in `sync-server/migrations`
- local admin web at `GET /admin`
- admin auth with roles `admin` and `editor`
- normalized public catalog tables `catalog_areas`, `catalog_crags`, `catalog_sectors`, `catalog_routes`
- `GET /health`
- `POST /accounts/upsert`
- `GET /accounts/:userId`
- `POST /sync/push`
- `GET /sync/pull`
- `GET /catalog/routes`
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
