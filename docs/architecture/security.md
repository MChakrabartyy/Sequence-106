# Security

## Why a visitor cannot spend the owner's money

- No paid service sits behind any address. There is no AI model, and no third-party key to steal.
- The hosting is on a free plan that stops at its caps instead of billing.
- Every request that reaches the server is counted before any other work, including wrong keys, unknown addresses, the health check and `/mcp`. See [limits](limits.md).
- The expensive work, unpacking a file and running the engine, has its own lower limit, and caps on size and memory inside the [vault](vault.md).

## What is trusted

| From | Trusted? |
|---|---|
| A capture | No. The [engine](engine.md) is tested on damaged and hostile files, and in the browser and on the server it can reach only its own memory |
| The visitor's address | Only `cf-connecting-ip`, which Cloudflare sets. On Node, the socket, unless a proxy's header is named in the settings |
| A cookie | It names a workspace. It is `HttpOnly` and `SameSite=Strict`, and a change must also come from the site's own pages |
| An API key | It opens one workspace's recordings. It cannot make or delete keys |
| A shared link | It shows times and message numbers, and no prices, because exchanges restrict republishing their data |

## Secrets

The server has none of its own. Visitors' keys and cookies are random, and the [database](database.md) keeps only their SHA-256 hashes.

## The page

The website's headers (`web/public/_headers`) allow scripts, styles and images only from the site itself, and connections only to it and to the exchanges the [recorder](recorder.md) uses.

## What is left

- Someone who gets hold of a visitor's key can read, add, share and delete that visitor's saved recordings until the key is deleted.
- Someone with many addresses can use up the day's free requests. That costs nothing, and checking files in the browser goes on working.
