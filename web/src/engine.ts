import { unpack } from '../../shared/bytes.ts';
import { Capture } from '../../shared/engine.ts';
import { LIMITS } from '../../shared/limits.ts';
import address from '../../shared/engine.wasm?url';

let compiled: Promise<WebAssembly.Module> | null = null;
export function engine(): Promise<WebAssembly.Module> {
  compiled ??= fetch(address)
    .then(async (response) => {
      if (!response.ok) throw new Error('The checking engine did not load. Reload the page to try again.');
      return WebAssembly.compile(await response.arrayBuffer());
    })
    .catch((error) => {
      compiled = null;
      throw error;
    });
  return compiled;
}

const STEP = 2_000_000;

/** Reads a whole capture, stopping for breath so the page stays responsive. */
export async function openCapture(bytes: Uint8Array, market = ''): Promise<Capture> {
  const capture = await Capture.open(await engine(), market);
  let since = 0;
  for await (const part of unpack(bytes, LIMITS.browserBytes)) {
    for (let at = 0; at < part.length; at += STEP) {
      const slice = part.subarray(at, at + STEP);
      capture.feed(slice);
      since += slice.length;
      if (since < STEP) continue;
      since = 0;
      await new Promise((done) => setTimeout(done));
    }
  }
  capture.finish();
  return capture;
}
