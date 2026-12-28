# Engine

Reads a recording of an exchange's order book and decides, after every message, whether the rebuilt book can be trusted. It is C++20 with one vendored library, yyjson, and makes no network or file calls.

## Where it is

| File | What it does |
|---|---|
| `engine/src/capture.cpp` | Reads Coinbase, Binance, Kraken and CSV lines, and turns each into the same kind of message |
| `engine/src/book.cpp` | Applies messages to a book, finds gaps, and compares a doubtful book with the snapshot that replaces it |
| `engine/src/answers.cpp` | Writes reports, books and the market map as JSON |
| `engine/src/wasm.cpp` | The few functions that JavaScript can call |
| `shared/engine.ts` | The TypeScript side, used by every caller |
| `engine/tests/engine_test.cpp` | Made-up markets with messages taken out, damaged files, and hostile ones |

## How it decides

The book is always in one of three states: no snapshot yet, trusted, or in doubt. [Only a snapshot ends doubt](decisions/doubt-until-snapshot.md). Doubt begins when:

- a number is skipped (Coinbase, Binance, CSV)
- the exchange's checksum disagrees with the book (Kraken)
- the feed begins again on a new connection
- a level would go below zero
- part of a message cannot be read

Prices and sizes are whole numbers scaled by a power of ten, never floating point, so a comparison is exact.

## What it talks to

Nothing. It is called by the [website](website.md), the [recorder](recorder.md) and the [vault](vault.md). [One build serves all three](decisions/one-engine.md).

## How it fails

- A line it cannot read is counted and reported with its line number. If the line may have changed the book, the book is put in doubt.
- Kraken's checksum covers the ten best prices a side. A loss deeper than that can go unseen, and the website says so.
- It cannot know about messages lost after the last one in a file.
- It puts a Binance update back on top of a late snapshot at most five times, so a file full of old snapshots cannot make it repeat work without end. A snapshot past that is ignored, and the book waits for a newer one.
- It does not choose its own memory limit. Its caller hands it memory with a fixed maximum, using the numbers in [limits](limits.md), and it stops when that runs out.
