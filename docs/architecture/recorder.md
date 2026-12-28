# Recorder

Records a public market feed straight from the exchange to the browser tab, and checks each message as it arrives. It uses no account and nothing passes through the server.

## Where it is

`web/src/recorder.ts` holds the feeds and the connection. `web/src/pages/record.tsx` is the page.

## What it talks to

- Coinbase, Kraken and Binance, over their public WebSocket addresses. Binance's snapshot is fetched separately. The addresses are the only outside ones that the page's [security policy](security.md) allows.
- The [engine](engine.md), one line at a time.
- The [website](website.md), which keeps the finished recording in the browser.

## How it fails

- **A lost message.** The engine puts the book in doubt, and the recorder asks for a new snapshot, at most once every three seconds.
- **A dead connection.** After 20 seconds of silence it hangs up and connects again, waiting longer each time and giving up after six tries.
- **A long recording.** It stops at 50 MB and offers the report.

Two buttons cause the first two faults on purpose. The report says how many faults were made that way.
