# MCP server

Lets an AI assistant use Sequence 106, at `/mcp`. It has four tools, and all of them only read.

| Tool | Needs a key |
|---|---|
| `check_capture`: check pasted text | No |
| `list_recordings`: what is saved | Yes |
| `read_report`: one recording's gaps | Yes |
| `book_at`: the book after one message, and whether to trust it | Yes |

## Where it is

`server/mcp.ts`. The route is in `server/app.ts`, and on Cloudflare `server/worker.ts` passes the request into a Durable Object, because [starting the protocol library can take longer than an ordinary Worker may](decisions/durable-object.md).

## What it talks to

- [Limits](limits.md). A request is counted before the Durable Object is woken, and a check or a book is counted again as a check.
- The same functions as the [API](api.md), so both follow the same rules.

## How it fails

- A refusal, such as a missing key, is returned as a tool error the assistant can read.
- A list of messages in one request is refused, because it would slip past the counting.
- Every answer about a book says whether it can be trusted, and the instructions tell the assistant not to present a doubtful price as fact. Nothing can force it to obey.
