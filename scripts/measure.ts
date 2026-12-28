// Measures what the README and the portfolio claim. It makes up markets, takes
// messages out of their recordings at random, and compares what the engine says
// with what is known to be missing. `node scripts/measure.ts`
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { gunzipSync } from 'node:zlib';
import { Capture } from '../shared/engine.ts';

const RUNS = 1000;
const MESSAGES = 400;
const module = await WebAssembly.compile(readFileSync(new URL('../shared/engine.wasm', import.meta.url)));

let state = 0;
const random = () => {
  state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
  return state / 2 ** 32;
};
const pick = (most: number) => Math.floor(random() * most);

type Side = Map<number, number>;
const line = (seq: number, type: string, updates: [string, number, number][]) =>
  `${JSON.stringify({
    channel: 'l2_data', timestamp: new Date(1_800_000_000_000 + seq * 100).toISOString(), sequence_num: seq,
    events: [{ type, product_id: 'A-B', updates: updates.map(([side, price, size]) => ({ side, price_level: (price / 100).toFixed(2), new_quantity: String(size) })) }],
  })}\n`;
const best = (side: Side, bids: boolean) =>
  [...side].sort((a, b) => (bids ? b[0] - a[0] : a[0] - b[0])).slice(0, 100).map(([price, size]) => `${price}:${size}`).join();
const cents = (levels: [string, string][]) => levels.map(([price, size]) => `${Math.round(Number(price) * 100)}:${Number(size)}`).join();

const total = { removed: 0, reported: 0, exact: 0, checked: 0, wrongTrusted: 0, doubted: 0, wrongAnyway: 0, falseAlarms: 0, gaps: 0, harmful: 0 };

for (let run = 0; run < RUNS; ++run) {
  state = run + 1;
  // Every other recording has nothing taken out of it.
  const whole = run % 2 === 0;
  const bids: Side = new Map([[9999, 5]]);
  const offers: Side = new Map([[10_001, 5]]);
  const capture = await Capture.open(module);
  const books: { bids: string; offers: string }[] = [];
  let removed = 0;
  let unseen = 0;
  for (let seq = 0; seq < MESSAGES; ++seq) {
    let text: string;
    if (seq === 0 || pick(80) === 0) {
      text = line(seq, 'snapshot', [...[...bids].map(([p, s]) => ['bid', p, s] as [string, number, number]), ...[...offers].map(([p, s]) => ['offer', p, s] as [string, number, number])]);
    } else {
      const isBid = random() < 0.5;
      const side = isBid ? bids : offers;
      const price = isBid ? 10_000 - pick(30) - 1 : 10_000 + pick(30) + 1;
      const size = side.has(price) && random() < 0.4 ? 0 : 1 + pick(50);
      if (size === 0) side.delete(price);
      else side.set(price, size);
      text = line(seq, 'update', [[isBid ? 'bid' : 'offer', price, size]]);
    }
    if (!whole && seq > 0 && pick(50) === 0) {
      unseen += 1;
      continue;
    }
    // Nothing can show that the last messages of a file are missing.
    removed += unseen;
    unseen = 0;
    capture.feed(text);
    books.push({ bids: best(bids, true), offers: best(offers, false) });
  }
  capture.finish();
  const report = capture.report();
  total.removed += removed;
  total.reported += report.missing;
  for (const gap of report.gaps) {
    if (gap.levels_wrong === undefined) continue;
    total.gaps += 1;
    if (gap.levels_wrong > 0) total.harmful += 1;
  }
  total.exact += Number(report.missing === removed);
  if (whole && report.gap_count > 0) total.falseAlarms += 1;
  for (let index = 0; index < books.length; index += 5) {
    const { trusted, book } = capture.book(index, 100)!;
    const right = cents(book.bids) === books[index]!.bids && cents(book.offers) === books[index]!.offers;
    total.checked += 1;
    if (trusted && !right) total.wrongTrusted += 1;
    if (!trusted) {
      total.doubted += 1;
      if (!right) total.wrongAnyway += 1;
    }
  }
}
console.log(`${RUNS} recordings of ${MESSAGES} messages, half of them whole`);
console.log(`messages removed ${total.removed}, reported missing ${total.reported}, recordings with the exact count ${total.exact} of ${RUNS}`);
console.log(`whole recordings with a false alarm ${total.falseAlarms} of ${RUNS / 2}`);
console.log(`books compared ${total.checked}: ${total.wrongTrusted} trusted ones were wrong`);
console.log(`gaps ended by a snapshot ${total.gaps}, of which ${total.harmful} had left a wrong level among the ten best`);
console.log(`in doubt ${total.doubted}, of which ${total.wrongAnyway} really were wrong`);

const sample = gunzipSync(readFileSync(new URL('../web/public/sample.jsonl.gz', import.meta.url)));
const times: number[] = [];
for (let i = 0; i < 30; ++i) {
  const capture = await Capture.open(module);
  const start = performance.now();
  capture.feed(sample);
  capture.finish();
  capture.report();
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
console.log(`sample: ${(sample.length / 1e6).toFixed(1)} MB, 5,801 messages in ${times[15]!.toFixed(0)} ms (median of 30)`);
