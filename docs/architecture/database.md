# Database

Holds everything small: workspaces, API keys, the report and details of each saved recording, and the counts behind the limits. The captures themselves are in the [vault](vault.md).

## Where it is

| File | What it does |
|---|---|
| `migrations/0001_init.sql` | The four tables: `workspaces`, `api_keys`, `recordings`, `counters` |
| `server/db.ts` | The two calls the service needs, and Cloudflare D1 behind them |
| `server/sqlite.ts` | The same two calls on Node's own SQLite |

## What it talks to

Nothing. The [API](api.md) reads and writes it, and the [limits](limits.md) count in it.

## How it fails

- The room left is checked inside the `INSERT`, so two saves at once cannot both take the last place.
- A recording expires after 30 days, or 180 if it is shared. An expired one is never returned, and an hourly job deletes it and its capture.
- If the database cannot be reached, requests to the server fail. Checking files in the browser goes on working.
