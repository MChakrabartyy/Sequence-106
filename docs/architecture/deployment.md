# Deployment

The service is one web-standard function with two entry points, so it does not depend on one host.

| | Cloudflare | Node |
|---|---|---|
| Entry point | `server/worker.ts` | `server/node.ts` |
| Website | Static files, without running code | Read from `dist/` |
| [Database](database.md) | D1 | One SQLite file |
| [Vault](vault.md) | [Durable Objects](decisions/durable-object.md) | The same SQLite file |
| Hourly clean-up | Cron trigger | Timer |

## Where it is

`wrangler.jsonc` describes the Cloudflare side. `.github/workflows/test.yml` runs the engine's tests, the server's tests and the browser tests on each pull request. A push to `main` is built and deployed by Cloudflare.

## What it needs

No secrets and no paid service. The database's id in `wrangler.jsonc` is a name, not a password: it is of no use without an account token.

## How it fails

- A build that fails is not deployed, and the last version stays up.
- A change to the tables is applied by hand before the code that needs it is merged. Deploying does not do it.
