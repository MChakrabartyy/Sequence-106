# API

The HTTP service: check a capture, save it, read its gaps, get the book at any message, export the sound parts, share a report, and manage keys. Its own description is at `/v1/openapi.json`.

## Where it is

| File | What it does |
|---|---|
| `server/app.ts` | Routes. One web-standard function from request to response |
| `server/service.ts` | What each route does. The MCP server calls the same functions |
| `server/openapi.ts` | The description |
| `server/errors.ts`, `server/secrets.ts` | Error answers, random text and hashes |
| `shared/api.ts` | The shapes of the answers |

## Who is asking

A browser gets a workspace the first time it saves something or makes a key, and holds it with a cookie that scripts cannot read. A program sends a key made on the API page. Both are stored only as hashes. [Security](security.md) has the details.

## What it talks to

- [Limits](limits.md), before anything else.
- The [database](database.md), for names, reports and keys.
- The [vault](vault.md), for the captures and for any work with the engine.

## How it fails

- A capture that will not fit is refused as it is read, before the whole of it is in memory.
- If a capture cannot be stored, its row is removed again, so the list never shows a recording that is not there.
- An unexpected error answers 500 with no details. The details go to the log.
