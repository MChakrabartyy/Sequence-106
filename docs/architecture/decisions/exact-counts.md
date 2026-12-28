# Count in the database

**Context.** Cloudflare has a rate limiter built in. It is quick and costs nothing, but it is only roughly right: on another project on the same account, a burst well over the limit went through.

**Choice.** The [limits](../limits.md) that matter are rows in the [database](../database.md), raised and checked in one statement. The built-in limiter stays in front, as a cheap first filter.

**Turned down.**
- The built-in limiter alone, because it lets bursts through.
- Counting in the server's memory. Each copy of the server would have its own count.

**Cost.** An accepted request writes three small rows. The free plan's daily writes are why the total is 10,000 requests a day.
