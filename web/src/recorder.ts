// Records a public market feed, straight from the exchange to this browser tab.
import { Capture, type History, type Report } from '../../shared/engine.ts';
import { engine } from './engine.ts';
import { COLUMNS, ROWS } from './map.tsx';

export interface Market { exchange: Exchange; symbol: string }
export type Exchange = 'coinbase' | 'kraken' | 'binance';

interface Feed {
  name: string;
  markets: string[];
  address(symbol: string): string;
  /** Sent on opening, and again after `stop` to ask for a new snapshot. */
  start(symbol: string): object[];
  stop(symbol: string): object[];
  /** What the drill loses, if one message could go unseen. */
  loseFor?: number;
  /** Where the snapshot is fetched from, if it does not come down the stream. */
  snapshot?(symbol: string): string;
}

export const FEEDS: Record<Exchange, Feed> = {
  coinbase: {
    name: 'Coinbase',
    markets: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'DOGE-USD', 'LTC-USD'],
    address: () => 'wss://advanced-trade-ws.coinbase.com',
    start: (symbol) => [
      { type: 'subscribe', channel: 'level2', product_ids: [symbol] },
      // Keeps a quiet market's connection open.
      { type: 'subscribe', channel: 'heartbeats' },
    ],
    stop: (symbol) => [{ type: 'unsubscribe', channel: 'level2', product_ids: [symbol] }],
  },
  kraken: {
    name: 'Kraken',
    loseFor: 1_000,
    markets: ['BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD', 'ADA/USD'],
    address: () => 'wss://ws.kraken.com/v2',
    start: (symbol) => [{ method: 'subscribe', params: { channel: 'book', symbol: [symbol], depth: 100 } }],
    stop: (symbol) => [{ method: 'unsubscribe', params: { channel: 'book', symbol: [symbol], depth: 100 } }],
  },
  binance: {
    name: 'Binance',
    markets: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'],
    address: (symbol) => `wss://data-stream.binance.vision/ws/${symbol.toLowerCase()}@depth@100ms`,
    start: () => [],
    stop: () => [],
    snapshot: (symbol) => `https://data-api.binance.vision/api/v3/depth?symbol=${symbol}&limit=1000`,
  },
};

export interface Progress {
  state: 'connecting' | 'recording' | 'reconnecting' | 'full';
  report: Report | null;
  /** Messages received in each of the last 72 seconds, oldest first. */
  seconds: { messages: number; gap: boolean }[];
  /** The market so far, with the report from the same moment. */
  drawn: { report: Report; history: History } | null;
  drills: number;
  bytes: number;
  problem: string | null;
}

/** Room for about an hour of a busy market, and safe on a phone. */
export const MAX_BYTES = 50_000_000;
const WINDOW = 72;
const REPAIR_EVERY = 3_000;
const RETRIES = 6;

export class Recorder {
  readonly market: Market;
  readonly #feed: Feed;
  readonly #tell: (progress: Progress) => void;
  #capture: Capture | null = null;
  #socket: WebSocket | null = null;
  #lines: string[] = [];
  #bytes = 0;
  #state: Progress['state'] = 'connecting';
  #problem: string | null = null;
  #seconds: { messages: number; gap: boolean }[] = [];
  #now = 0;
  #gaps = 0;
  #drills = 0;
  #drawn: Progress['drawn'] = null;
  #drawAt = 0;
  #losing: 'nothing' | 'one' | number = 'nothing';
  #askedAt = 0;
  #heardAt = 0;
  #retries = 0;
  #timers: ReturnType<typeof setTimeout>[] = [];
  #stopped = false;

  constructor(market: Market, tell: (progress: Progress) => void) {
    this.market = market;
    this.#feed = FEEDS[market.exchange];
    this.#tell = tell;
  }

  async start(): Promise<void> {
    this.#capture = await Capture.open(await engine());
    if (this.#stopped) return;
    this.#connect();
    this.#timers.push(setInterval(() => this.#second(), 1000));
    this.#report();
  }

  /** Leaves out the next message, or a second of them, as a bad connection would. */
  lose() {
    this.#losing = this.#feed.loseFor ? Date.now() + this.#feed.loseFor : 'one';
    this.#drills += 1;
  }
  dropConnection() {
    this.#drills += 1;
    this.#hangUp();
  }

  stop(): { text: string; drills: number } {
    this.#halt();
    return { text: this.#lines.join(''), drills: this.#drills };
  }

  #halt() {
    this.#stopped = true;
    for (const timer of this.#timers) clearTimeout(timer);
    this.#letGo();
  }

  /** A dead connection can take minutes to say that it closed, so nothing waits for it. */
  #letGo() {
    const socket = this.#socket;
    if (!socket) return;
    this.#socket = null;
    socket.onopen = socket.onclose = socket.onmessage = null;
    socket.close();
  }
  #hangUp() {
    if (!this.#socket) return;
    this.#letGo();
    this.#lost();
  }

  #connect() {
    const { symbol } = this.market;
    const socket = new WebSocket(this.#feed.address(symbol));
    this.#socket = socket;
    this.#heardAt = Date.now();
    socket.onopen = () => {
      this.#askedAt = Date.now();
      for (const message of this.#feed.start(symbol)) socket.send(JSON.stringify(message));
    };
    socket.onmessage = (event) => this.#hear(String(event.data));
    socket.onclose = () => {
      this.#socket = null;
      this.#lost();
    };
  }

  /** Connects again, waiting longer each time it fails. */
  #lost() {
    if (this.#stopped) return;
    this.#state = this.#lines.length > 0 ? 'reconnecting' : 'connecting';
    if (this.#retries >= RETRIES) {
      this.#problem = `${this.#feed.name} cannot be reached from here. Some networks and countries block it. ${this.#lines.length > 0 ? 'Stop to keep what was recorded.' : 'Try another exchange.'}`;
      this.#report();
      return;
    }
    const wait = Math.min(1000 * 2 ** this.#retries, 15_000);
    this.#retries += 1;
    this.#timers.push(setTimeout(() => this.#connect(), wait));
    this.#report();
  }

  #hear(data: string) {
    const refusal = this.#refusalIn(data);
    if (refusal) {
      this.#problem = `${this.#feed.name} said: ${refusal}`;
      return;
    }
    const first = this.#state !== 'recording';
    this.#state = 'recording';
    this.#problem = null;
    this.#retries = 0;
    this.#heardAt = Date.now();
    // Only a message that carries the book is worth losing.
    if (this.#losing !== 'nothing' && /l2_data|depthUpdate|"book"/.test(data)) {
      const lost = this.#losing === 'one' || Date.now() < this.#losing;
      if (this.#losing === 'one' || !lost) this.#losing = 'nothing';
      if (lost) return;
    }
    this.#keep(data);
    if (first && this.#feed.snapshot) this.#fetchSnapshot();
  }

  #refusalIn(data: string): string | null {
    if (data.length > 2000 || !/"error"|"success":\s*false/.test(data)) return null;
    try {
      const message = JSON.parse(data);
      if (message.type === 'error') return String(message.message);
      if (message.success === false) return String(message.error);
    } catch {
      // The engine reports lines that are not JSON.
    }
    return null;
  }

  #keep(data: string) {
    const line = `${data.replaceAll('\n', ' ')}\n`;
    this.#lines.push(line);
    this.#bytes += line.length;
    this.#now += 1;
    this.#capture!.feed(line);
    if (this.#bytes > MAX_BYTES) {
      this.#halt();
      this.#state = 'full';
      this.#report();
    }
  }

  async #fetchSnapshot() {
    this.#askedAt = Date.now();
    try {
      const response = await fetch(this.#feed.snapshot!(this.market.symbol));
      if (!response.ok) throw new Error();
      const text = await response.text();
      if (!this.#stopped) this.#keep(text);
    } catch {
      this.#problem = `${this.#feed.name} would not send a snapshot. Trying again.`;
    }
  }

  /** Asks for a new snapshot, which is the only thing that repairs a book. */
  #askAgain() {
    if (this.#state !== 'recording' || Date.now() - this.#askedAt < REPAIR_EVERY) return;
    if (this.#feed.snapshot) {
      this.#fetchSnapshot();
      return;
    }
    if (this.#socket?.readyState !== WebSocket.OPEN) return;
    this.#askedAt = Date.now();
    const { symbol } = this.market;
    for (const message of [...this.#feed.stop(symbol), ...this.#feed.start(symbol)]) this.#socket.send(JSON.stringify(message));
  }

  #second() {
    const report = this.#capture!.report();
    this.#seconds.push({ messages: this.#now, gap: report.gap_count > this.#gaps });
    this.#gaps = report.gap_count;
    this.#now = 0;
    if (this.#seconds.length > WINDOW) this.#seconds.shift();
    if (report.messages > 0 && report.ends !== 'trusted') this.#askAgain();
    if (this.#state === 'recording' && Date.now() - this.#heardAt > 20_000) this.#hangUp();
    this.#draw(report);
    this.#report(report);
  }

  /** Draws the market again, less often as a long recording makes that slower. */
  #draw(report: Report) {
    const start = performance.now();
    if (report.messages === 0 || start < this.#drawAt) return;
    const history = this.#capture!.history(COLUMNS, ROWS);
    if (history) this.#drawn = { report, history };
    this.#drawAt = performance.now() + (performance.now() - start) * 40;
  }

  #report(report?: Report) {
    this.#tell({
      state: this.#state,
      report: report ?? this.#capture?.report() ?? null,
      seconds: [...this.#seconds],
      drawn: this.#drawn,
      drills: this.#drills,
      bytes: this.#bytes,
      problem: this.#problem,
    });
  }
}
