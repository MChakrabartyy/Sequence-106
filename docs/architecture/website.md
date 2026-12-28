# Website

A React app that opens a recording, shows its report and market map, and replays it message by message. It is served as static files, so reading it runs no server code.

## Where it is

| File | What it does |
|---|---|
| `web/src/pages/` | One file for each page |
| `web/src/map.tsx` | Draws the market over time on a canvas |
| `web/src/engine.ts` | Loads the engine, and feeds it a file in slices so the page stays responsive |
| `web/src/store.ts` | Recordings kept in this browser, in IndexedDB |
| `web/src/load.ts` | Finds a recording in the browser, on the server or among the samples |
| `web/src/samples.tsx` | Draws the generated samples, which `scripts/make-sample.ts` writes |
| `web/src/open-file.tsx` | Takes a file from the visitor on the first page and on Recordings |
| `web/src/api.ts` | Calls to the server |

## What it talks to

- The [engine](engine.md), in the same tab. [A file is checked without being uploaded](decisions/browser-first.md).
- The [recorder](recorder.md), for live markets.
- The [API](api.md), only to save, share or delete a recording, or to manage keys.

## How it fails

- If the browser has no room left, the recording is not kept and the page says why.
- If the server cannot be reached, everything except saved recordings, shared links and keys still works.
- A file above 100 MB unpacked is refused, because the tab would run out of memory.
