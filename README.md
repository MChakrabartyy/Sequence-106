# Sequence 106

Finds the market message you never received. **[Open Sequence 106](https://sequence-106.maniishaachakraborty.workers.dev)**

An exchange sends its order book as a stream of numbered messages. Lose one, and every price you work out afterwards may be wrong without looking wrong. Sequence 106 reads a recording of that stream, lists what is missing, shows which prices can still be trusted, measures how wrong they had become, and replays the book message by message.

![A report: the market over ten minutes, with three gaps marked](docs/report.jpg)

## What it does

- Reads Coinbase, Binance and Kraken order book messages, and a plain CSV.
- Finds missing, repeated and late messages from the exchange's own numbers. Kraken sends checksums instead, and those are checked.
- Marks every price between a gap and the next snapshot as in doubt.
- Compares the doubtful book with the snapshot that ends the doubt, and counts the levels that were wrong.
- Draws the whole market over time, with the doubtful stretches marked.
- Rebuilds the book after any message, next to the last book that can be trusted.
- Exports only the sound parts.
- Comes with five generated samples in the exchanges' own formats, each with a different fault.
- Records a live market in the browser, with buttons that lose a message or drop the connection on purpose.
- Answers from a website, an HTTP API and an MCP server.

## What it does not do

- It cannot bring back a lost message or guess what it said.
- It cannot count what Kraken lost, because Kraken does not number its messages. Kraken's checksum covers the ten best prices a side, so a loss deeper in the book can go unseen.
- It cannot tell that messages are missing after the last one in a file.
- It does not trade, predict or advise, and it does not republish exchange data.

## Measured

From `node scripts/measure.ts`, on made-up markets with messages taken out at random:

| | |
|---|---|
| Messages removed from 500 recordings | 4,047 |
| Reported missing | 4,047, with the exact count in every recording |
| Whole recordings with a false alarm | 0 of 500 |
| Books marked as trusted that were wrong | 0 of 57,171 compared |
| Books marked as in doubt that really were wrong | 16,751 of 22,211 (75%) |
| Gaps that had left a wrong level among the ten best a side when a snapshot came | 1,701 of 3,154 (54%) |
| Time to check the 5,801-message sample | about 10 ms in Node |

Live recording was tried on the real Coinbase, Kraken and Binance feeds on 27 and 28 December 2026, half a minute at a time. Lost messages and a dropped connection were caught on all three, and each was repaired within three seconds.

## Architecture

One C++20 engine, compiled to a 132 KB WebAssembly file, does all the checking. The website runs it in the browser, so a file is only uploaded if you save it. The API and the MCP server run the same file, so the three cannot disagree.

[<picture><source media="(prefers-color-scheme: dark)" srcset="docs/architecture/map-dark.svg"><img src="docs/architecture/map-light.svg" alt="A graph of the parts of Sequence 106 and how they depend on each other"></picture>](docs/architecture/README.md)

Each dot is a note in [`docs/architecture`](docs/architecture/README.md): what the part is for, which files hold it and how it fails. The folder also opens as an Obsidian vault. Start with the [three main flows](docs/architecture/flows.md), the [security](docs/architecture/security.md), or why [doubt lasts until a snapshot](docs/architecture/decisions/doubt-until-snapshot.md).

| Folder | What is in it |
|---|---|
| `engine/` | The C++ engine and its tests |
| `shared/` | The compiled engine, its TypeScript wrapper, and the limits |
| `server/` | The API and MCP server, for Cloudflare Workers or Node |
| `web/` | The website, in React, built to [`docs/DESIGN.md`](docs/DESIGN.md) |
| `test/`, `e2e/` | Tests of the server, and of the website in a browser |

## Run it

Needs Node 22.18 or later.

```sh
npm ci
npm run build
npm start          # http://localhost:8106
```

Test it with `npm test` and `npm run e2e`. The compiled engine is included. To rebuild it, install Emscripten and run `npm run engine`. To test it natively:

```sh
cmake -S engine -B build && cmake --build build && ctest --test-dir build
```

## Limits

Every request that reaches the server is limited per visitor each minute, and per visitor and in total each day. Uploads, saved recordings, keys and total storage are capped in [`shared/limits.ts`](shared/limits.ts). The server uses no paid service and needs no secrets.

Third-party licences are in [`web/public/licences.txt`](web/public/licences.txt).
