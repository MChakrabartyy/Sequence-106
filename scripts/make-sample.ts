// Writes the made-up ten-minute recording the website shows as its sample. The
// market is a random walk, written the way Coinbase sends its feed. The file is
// always the same, so the numbers on the site do not change by themselves.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

let state = 106;
const random = () => {
  state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
  return state / 2_147_483_648;
};
const START = Date.UTC(2026, 11, 26, 14, 30);
const END = START + 600_000;
const TICK = 0.05;

let mid = 412.5;
const bids = new Map<number, number>();
const offers = new Map<number, number>();
const size = () => Math.round((0.05 + random() ** 3 * 18) * 1000) / 1000;
const level = (steps: number) => Math.round(steps * TICK * 100) / 100;

interface Update { side: string; event_time: string; price_level: string; new_quantity: string }
const iso = (ms: number) => new Date(ms).toISOString().replace('Z', '000Z');
const update = (ms: number, side: 'bid' | 'offer', price: number, quantity: number): Update =>
  ({ side, event_time: iso(ms), price_level: price.toFixed(2), new_quantity: String(quantity) });

function step(ms: number): Update[] {
  mid += (random() - 0.5) * 0.045;
  const centre = Math.round(mid / TICK);
  const updates: Update[] = [];
  for (const [side, book] of [['bid', bids], ['offer', offers]] as const) {
    // Whatever the price has moved through is gone.
    for (const price of book.keys()) {
      if (side === 'bid' ? price < level(centre) : price > level(centre)) continue;
      book.delete(price);
      updates.push(update(ms, side, price, 0));
    }
    const away = 1 + Math.floor(random() ** 2 * 40);
    const price = level(side === 'bid' ? centre - away : centre + away);
    const quantity = book.has(price) && random() < 0.35 ? 0 : size();
    if (quantity === 0) book.delete(price);
    else book.set(price, quantity);
    updates.push(update(ms, side, price, quantity));
  }
  return updates;
}

for (let i = 0; i < 400; ++i) step(START);

const lines: string[] = [];
let sequence = 0;
const send = (ms: number, type: 'snapshot' | 'update', updates: Update[], lost: boolean) => {
  const line = JSON.stringify({ channel: 'l2_data', client_id: '', timestamp: iso(ms), sequence_num: sequence, events: [{ type, product_id: 'DEMO-USD', updates }] });
  sequence += 1;
  if (!lost) lines.push(line);
};
const snapshot = (ms: number) => send(ms, 'snapshot', [
  ...[...bids].sort((a, b) => b[0] - a[0]).map(([price, quantity]) => update(ms, 'bid', price, quantity)),
  ...[...offers].sort((a, b) => a[0] - b[0]).map(([price, quantity]) => update(ms, 'offer', price, quantity)),
], false);

// When messages went missing, how many, and how long the next snapshot took.
const LOSSES = [
  { at: 109_000, lost: 1, repaired: 1_800 },
  { at: 276_000, lost: 41, repaired: 22_400 },
  { at: 489_000, lost: 6, repaired: 4_100 },
];
let losing = 0;
let next = 0;
let repairAt = Number.POSITIVE_INFINITY;

snapshot(START);
for (let ms = START + 40; ms < END; ms += 20 + Math.floor(-Math.log(1 - random()) * 85)) {
  const loss = LOSSES[next];
  if (loss && ms >= START + loss.at) {
    losing = loss.lost;
    repairAt = ms + loss.repaired;
    next += 1;
  }
  if (ms >= repairAt && losing === 0) {
    snapshot(ms);
    repairAt = Number.POSITIVE_INFINITY;
    continue;
  }
  send(ms, 'update', step(ms), losing > 0);
  if (losing > 0) losing -= 1;
}
const text = `${lines.join('\n')}\n`;
const packed = gzipSync(text, { level: 9 });
writeFileSync(new URL('../web/public/sample.jsonl.gz', import.meta.url), packed);
console.log(`${lines.length} messages, ${text.length} bytes, ${packed.length} packed`);
