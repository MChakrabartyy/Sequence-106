// Writes the made-up recordings the website shows as its samples. Each market is
// a random walk, written the way one exchange sends its feed, with a different
// fault made on purpose. The files are always the same, so the numbers on the
// site do not change by themselves.
import { writeFileSync } from 'node:fs';
import { crc32, gzipSync } from 'node:zlib';

const START = Date.UTC(2026, 11, 26, 14, 30);

/** Messages go missing `at` this many ms in, until the snapshot that ends the doubt. */
interface Loss { at: number; lost: number; repaired: number }
interface Plan {
  file: string;
  format: 'coinbase' | 'binance' | 'kraken';
  product: string;
  seed: number;
  start: number;
  tick: number;
  decimals: number;
  minutes: number;
  /** How far the price wanders at each message. */
  wander: number;
  /** Where the price is pulled, as a share of the time gone. */
  pull?: (gone: number) => number;
  /** The usual wait between messages, in ms. */
  wait: number;
  losses: Loss[];
  /** The connection drops at `at`, and comes back this many ms later. */
  drop?: { at: number; back: number };
}
type Level = [side: 'bid' | 'offer', price: number, quantity: number];

function make(plan: Plan) {
  let state = plan.seed;
  const random = () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
  const end = START + plan.minutes * 60_000;
  let mid = plan.start;
  const bids = new Map<number, number>();
  const offers = new Map<number, number>();
  const size = () => Math.round((0.05 + random() ** 3 * 18) * 1000) / 1000;
  const level = (steps: number) => Number((steps * plan.tick).toFixed(plan.decimals));

  function step(ms: number): Level[] {
    mid += (random() - 0.5) * plan.wander;
    if (plan.pull) mid += (plan.pull((ms - START) / (end - START)) - mid) * 0.02;
    const centre = Math.round(mid / plan.tick);
    const updates: Level[] = [];
    for (const [side, book] of [['bid', bids], ['offer', offers]] as const) {
      // Whatever the price has moved through is gone.
      for (const price of book.keys()) {
        if (side === 'bid' ? price < level(centre) : price > level(centre)) continue;
        book.delete(price);
        updates.push([side, price, 0]);
      }
      const away = 1 + Math.floor(random() ** 2 * 40);
      const price = level(side === 'bid' ? centre - away : centre + away);
      const quantity = book.has(price) && random() < 0.35 ? 0 : size();
      if (quantity === 0) book.delete(price);
      else book.set(price, quantity);
      updates.push([side, price, quantity]);
    }
    return updates;
  }
  const best = (side: 'bid' | 'offer') => (side === 'bid' ? [...bids].sort((a, b) => b[0] - a[0]) : [...offers].sort((a, b) => a[0] - b[0]));
  const whole = (): Level[] => (['bid', 'offer'] as const).flatMap((side) => best(side).map(([price, quantity]): Level => [side, price, quantity]));

  const lines: string[] = [];
  let sequence = plan.format === 'binance' ? 7_301_884_000 : 0;
  const iso = (ms: number) => new Date(ms).toISOString().replace('Z', '000Z');
  const money = (price: number) => price.toFixed(plan.decimals);
  const pairs = (updates: Level[], side: 'bid' | 'offer') => updates.filter((update) => update[0] === side).map(([, price, quantity]) => [money(price), quantity.toFixed(3)]);

  const write = {
    coinbase(ms: number, type: 'snapshot' | 'update', updates: Level[]) {
      const line = JSON.stringify({
        channel: 'l2_data', client_id: '', timestamp: iso(ms), sequence_num: sequence,
        events: [{ type, product_id: plan.product, updates: updates.map(([side, price, quantity]) => ({ side, event_time: iso(ms), price_level: money(price), new_quantity: String(quantity) })) }],
      });
      sequence += 1;
      return line;
    },
    binance(ms: number, type: 'snapshot' | 'update', updates: Level[]) {
      if (type === 'snapshot') return JSON.stringify({ lastUpdateId: sequence, symbol: plan.product, bids: pairs(updates, 'bid'), asks: pairs(updates, 'offer') });
      const first = sequence + 1;
      sequence += updates.length;
      return JSON.stringify({ e: 'depthUpdate', E: ms, s: plan.product, U: first, u: sequence, b: pairs(updates, 'bid'), a: pairs(updates, 'offer') });
    },
    // Kraken numbers nothing. It sends a checksum of the ten best prices a side.
    kraken(ms: number, type: 'snapshot' | 'update', updates: Level[]) {
      const digits = (text: string) => text.replace('.', '').replace(/^0+/, '');
      const text = [...best('offer').slice(0, 10), ...best('bid').slice(0, 10)].map(([price, quantity]) => digits(money(price)) + digits(quantity.toFixed(8))).join('');
      const levels = (side: 'bid' | 'offer') => updates.filter((update) => update[0] === side).map(([, price, qty]) => ({ price, qty }));
      return JSON.stringify({ channel: 'book', type, data: [{ symbol: plan.product, bids: levels('bid'), asks: levels('offer'), checksum: crc32(text), timestamp: iso(ms) }] });
    },
  }[plan.format];
  const send = (ms: number, type: 'snapshot' | 'update', updates: Level[], lost: boolean) => {
    const line = write(ms, type, updates);
    if (!lost) lines.push(line);
  };

  for (let i = 0; i < 400; ++i) step(START);
  let losing = 0;
  let next = 0;
  let repairAt = Number.POSITIVE_INFINITY;
  let dropped = false;
  send(START, 'snapshot', whole(), false);
  for (let ms = START + 40; ms < end; ms += 20 + Math.floor(-Math.log(1 - random()) * plan.wait)) {
    const away = plan.drop !== undefined && ms >= START + plan.drop.at && ms < START + plan.drop.at + plan.drop.back;
    if (away) {
      // The market carries on, and nobody is listening.
      dropped = true;
      step(ms);
      continue;
    }
    if (dropped) {
      dropped = false;
      sequence = 0;
      send(ms, 'snapshot', whole(), false);
      continue;
    }
    const loss = plan.losses[next];
    if (loss && ms >= START + loss.at) {
      losing = loss.lost;
      repairAt = ms + loss.repaired;
      next += 1;
    }
    if (ms >= repairAt && losing === 0) {
      send(ms, 'snapshot', whole(), false);
      repairAt = Number.POSITIVE_INFINITY;
      continue;
    }
    send(ms, 'update', step(ms), losing > 0);
    if (losing > 0) losing -= 1;
  }
  const text = `${lines.join('\n')}\n`;
  const packed = gzipSync(text, { level: 9 });
  writeFileSync(new URL(`../web/public/${plan.file}`, import.meta.url), packed);
  console.log(`${plan.file}: ${lines.length} messages, ${text.length} bytes, ${packed.length} packed`);
}

make({
  file: 'sample.jsonl.gz', format: 'coinbase', product: 'DEMO-USD', seed: 106, start: 412.5, tick: 0.05, decimals: 2, minutes: 10, wander: 0.045, wait: 85,
  losses: [{ at: 109_000, lost: 1, repaired: 1_800 }, { at: 276_000, lost: 41, repaired: 22_400 }, { at: 489_000, lost: 6, repaired: 4_100 }],
});
// A fast fall, with the feed dropping updates just when the most is happening.
make({
  file: 'samples/fall.jsonl.gz', format: 'binance', product: 'DEMOUSDT', seed: 7, start: 1.9, tick: 0.001, decimals: 3, minutes: 5, wander: 0.0006, wait: 75,
  pull: (gone) => 1.9 - 0.07 / (1 + Math.exp(-(gone - 0.55) * 16)),
  losses: [{ at: 141_000, lost: 9, repaired: 6_200 }, { at: 158_000, lost: 23, repaired: 9_400 }, { at: 176_000, lost: 14, repaired: 11_800 }, { at: 201_000, lost: 5, repaired: 3_900 }],
});
make({
  file: 'samples/drop.jsonl.gz', format: 'coinbase', product: 'DEMO-USD', seed: 31, start: 88.2, tick: 0.01, decimals: 2, minutes: 5, wander: 0.009, wait: 85,
  pull: (gone) => 88.2 + 0.25 * Math.sin(gone * 7), losses: [], drop: { at: 168_000, back: 31_000 },
});
make({
  file: 'samples/checksum.jsonl.gz', format: 'kraken', product: 'DEMO/USD', seed: 58, start: 2140, tick: 0.5, decimals: 1, minutes: 5, wander: 0.45, wait: 85,
  pull: (gone) => 2140 + 16 * gone, losses: [{ at: 74_000, lost: 3, repaired: 5_300 }, { at: 212_000, lost: 12, repaired: 14_500 }],
});
make({
  file: 'samples/whole.jsonl.gz', format: 'coinbase', product: 'DEMO-USD', seed: 12, start: 27.4, tick: 0.01, decimals: 2, minutes: 5, wander: 0.009, wait: 85,
  pull: (gone) => 27.4 + 0.12 * Math.cos(gone * 9), losses: [],
});
