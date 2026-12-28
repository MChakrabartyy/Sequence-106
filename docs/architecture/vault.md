# Vault

Keeps the saved captures and runs the engine on them. Each workspace has a vault of its own, and eight more share the checks that save nothing.

## Where it is

`server/vault.ts`. On Cloudflare it is the `VaultObject` in `server/worker.ts`, a Durable Object with its own SQLite storage. On Node it runs in the same process.

## What it talks to

- The [engine](engine.md), which it opens for each request and then lets go.
- Nothing else. The [API](api.md) decides who may ask, and gives it an id that has already been checked against the [database](database.md).

## How it fails

- Requests to one vault wait their turn, so its memory never holds two open captures.
- A gzip file that unpacks to more than 16 MB is stopped while it is being unpacked. So is one that needs more than 64 MB in the engine. Both numbers are in [limits](limits.md).
- Damaged gzip data is refused with a plain message.
