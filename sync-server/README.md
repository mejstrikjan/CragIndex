# Local Sync Server

This is the first local bootstrap for the future sync backend described in `roadmap-rozsireni.md`.

Current scope:

- local file-based persistence in `sync-server/data/store.json`
- local admin web at `GET /admin`
- `GET /health`
- `POST /accounts/upsert`
- `GET /accounts/:userId`
- `POST /sync/push`
- `GET /sync/pull`
- `GET /catalog/routes`
- `GET /admin/api/accounts`
- `PUT /admin/api/accounts/:userId`
- `DELETE /admin/api/accounts/:userId`
- `GET /admin/api/catalog/routes`
- `POST /admin/api/catalog/routes`
- `PUT /admin/api/catalog/routes/:id`
- `DELETE /admin/api/catalog/routes/:id`
- tombstones for deletes
- idempotency via optional `clientMutationId`

Current limitations:

- no auth yet
- no Postgres yet
- not wired into the mobile app yet

## Run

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

- `SYNC_SERVER_HOST` default: `0.0.0.0`
- `SYNC_SERVER_PORT` default: `4000`

Reset the local store:

```bash
npm run sync:server:reset
```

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

Open it in the browser:

```bash
http://localhost:4000/admin
```

What it does:

- list, create, edit and delete catalog routes
- list, create, edit and delete sync accounts
- delete an account together with its synced local server data
- show a quick server summary

Important:

- this is still a local JSON-backed admin, not a Postgres-backed production backend
- sync data live in `sync-server/data/store.json`
- public catalog data live in `sync-server/public-route-library.json`
- there is still no authentication on the admin page

## Notes for the next step

When we move to the real backend from the roadmap, this local server should map naturally to:

- Postgres tables with `deleted_at`, `server_updated_at`, `version`, `user_id`
- proper auth
- the same push/pull shape or a very close variant

The current Docker setup is intentionally minimal:

- one container for the local sync server
- persisted JSON store mounted from `sync-server/data`
- ready to be extended later with Postgres, backend API and reverse proxy in `docker-compose.yml`
