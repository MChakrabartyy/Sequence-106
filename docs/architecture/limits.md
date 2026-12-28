# Limits

Keeps the whole service inside free hosting, and keeps one visitor from using it all.

## Where it is

`shared/limits.ts` has every number. The server enforces them and the website shows them, so the two cannot differ. `server/rates.ts` does the counting.

| What | Each visitor | Everyone |
|---|---|---|
| Requests a minute | 100 | |
| Requests a day | 1,000 | 10,000 |
| Checks a day | 200 | 2,000 |
| Saves a day | 20 | 300 |
| New workspaces a day | 5 | 200 |
| Stored | 20 recordings, 15 MB | 400 MB |

## How it counts

Each count is one row in the [database](database.md), raised by a single statement that also checks the limit. [This is exact](decisions/exact-counts.md), however many copies of the server are running. A full counter is not written to, so a refusal costs no write.

A visitor is an IP address, or the first half of an IPv6 address, because one home owns a whole block of those. It is stored only as a hash made with the date, so it cannot be followed from day to day.

## How it fails

- People behind one shared address share one limit.
- Enough visitors together can use up the day's total. The API then answers 503 until midnight UTC, and the website goes on checking files in the browser.
