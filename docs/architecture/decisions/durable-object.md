# Compute in a Durable Object

**Context.** On Cloudflare's free plan an ordinary Worker gets 10 ms of processor time for a request. Unpacking and checking a full-size capture can take longer.

**Choice.** The Worker counts and routes. A Durable Object, which may run for longer, does the work, and keeps the captures beside it. This is the [vault](../vault.md). The [MCP server](../mcp-server.md) runs in one too.

**Turned down.**
- A container with Postgres, which was the first plan. It needs a host that sleeps or bills, and Postgres adds nothing for four small tables.
- Keeping captures in D1. A row there would hold them, but the bytes would travel to the engine on every request.

**Cost.** Requests to one vault wait for each other. For one person's workspace that is not noticeable. The checks that save nothing are spread over eight vaults for the same reason.
