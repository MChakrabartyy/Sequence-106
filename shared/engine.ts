// Runs the C++ engine. The website, the API and the MCP server all come through
// here, so they cannot disagree about a capture.

export type Format = 'coinbase' | 'binance' | 'kraken' | 'csv' | 'unknown';
export type Cause = 'missing' | 'restart' | 'checksum' | 'impossible' | 'no_snapshot' | 'unreadable';
export type Outcome = 'trusted' | 'in_doubt' | 'no_snapshot' | 'ignored';

export interface Gap {
  cause: Cause;
  first?: number;
  last?: number;
  count?: number;
  found_at: number;
  found_index: number;
  start_ms: number;
  repaired_by: number | null;
  repaired_index: number | null;
  repaired_ms: number | null;
  /** How wrong the ten best levels of each side were when a snapshot replaced them. */
  levels_compared?: number;
  levels_wrong?: number;
  /** The larger error in the best bid or the best offer. */
  price_error?: string;
}

export interface Report {
  format: Format;
  market: string;
  markets: string[];
  messages: number;
  received: number;
  missing: number;
  missing_unit: 'messages' | 'updates';
  counts_missing: boolean;
  ignored: number;
  in_doubt: number;
  trusted_share: number;
  share_of: 'time' | 'messages';
  start_ms: number;
  end_ms: number;
  duration_ms: number;
  doubt_ms: number;
  longest_doubt_ms: number;
  trusted_through: number | null;
  ends: 'trusted' | 'in_doubt' | 'no_snapshot';
  unreadable: number;
  first_unreadable_line?: number;
  first_problem?: string;
  gap_count: number;
  gaps: Gap[];
}

export interface Change {
  side: 'bid' | 'offer';
  price: string;
  size: string;
  absolute: boolean;
}

export interface Message {
  index: number;
  first: number;
  last: number;
  time_ms: number;
  kind: 'snapshot' | 'update' | 'other';
  outcome: Outcome;
  change_count: number;
  changes: Change[];
}

export interface Book {
  spread: string | null;
  bid_levels: number;
  offer_levels: number;
  bids: [string, string][];
  offers: [string, string][];
}

export interface BookAt {
  message: Message;
  trusted: boolean;
  book: Book;
  last_trusted_book: Book | null;
  trusted_through: number | null;
}

export interface History {
  rows: number;
  low: string;
  high: string;
  /** `cells` holds one character a price band, lowest first. */
  columns: { at: number; trusted: boolean; bid: string | null; offer: string | null; cells: string }[];
}

export interface Found {
  index: number | null;
  matches: number;
  gap?: Gap;
}

interface Exports {
  _initialize(): void;
  take(size: number): number;
  give_back(address: number): void;
  answer_size(): number;
  open(market: number, size: number): number;
  feed(capture: number, address: number, size: number): void;
  finish(capture: number): void;
  report(capture: number): number;
  messages(capture: number, from: number, count: number): number;
  book(capture: number, index: number, depth: number): number;
  history(capture: number, columns: number, rows: number): number;
  find(capture: number, number: number): number;
  sound(capture: number): number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const PAGE = 65_536;
const INITIAL_PAGES = 64; // What the engine was linked with, 4 MB.
const MOST_PAGES = 32_768; // The most it was linked for, 2 GB.

/** The capture needs more memory than the engine was given. */
export class OutOfMemory extends Error {
  constructor() {
    super('The engine ran out of memory.');
  }
}

/** One capture, in a WebAssembly instance of its own so its memory goes with it. */
export class Capture {
  readonly #engine: Exports;
  readonly #memory: WebAssembly.Memory;
  readonly #handle: number;

  private constructor(engine: Exports, memory: WebAssembly.Memory, market: string) {
    this.#memory = memory;
    this.#engine = engine;
    this.#handle = this.#lend(encoder.encode(market), (at, size) => engine.open(at, size));
  }

  /**
   * With `mostMemory`, in bytes, the engine can never hold more than that. It stops
   * with a WebAssembly.RuntimeError or OutOfMemory instead, and cannot be used again.
   */
  static async open(module: WebAssembly.Module, market = '', mostMemory = MOST_PAGES * PAGE): Promise<Capture> {
    const memory = new WebAssembly.Memory({ initial: INITIAL_PAGES, maximum: Math.floor(mostMemory / PAGE) });
    const instance = await WebAssembly.instantiate(module, {
      env: { memory, emscripten_notify_memory_growth() {} },
    });
    const engine = instance.exports as unknown as Exports;
    engine._initialize();
    return new Capture(engine, memory, market);
  }

  feed(bytes: Uint8Array | string): void {
    const data = typeof bytes === 'string' ? encoder.encode(bytes) : bytes;
    if (data.length > 0) this.#lend(data, (at, size) => this.#engine.feed(this.#handle, at, size));
  }
  finish(): void {
    this.#engine.finish(this.#handle);
  }

  report(): Report {
    return JSON.parse(this.#read(this.#engine.report(this.#handle)));
  }
  messages(from: number, count: number): Message[] {
    return JSON.parse(this.#read(this.#engine.messages(this.#handle, from, count)));
  }
  book(index: number, depth: number): BookAt | null {
    return JSON.parse(this.#read(this.#engine.book(this.#handle, index, depth)));
  }
  /** The market over the whole recording, or null if it never had a book. */
  history(columns: number, rows: number): History | null {
    return JSON.parse(this.#read(this.#engine.history(this.#handle, columns, rows)));
  }
  find(number: number): Found {
    return JSON.parse(this.#read(this.#engine.find(this.#handle, number)));
  }
  /** Only the lines that arrived while the book could be trusted. */
  sound(): string {
    return this.#read(this.#engine.sound(this.#handle));
  }

  #lend<T>(data: Uint8Array, use: (at: number, size: number) => T): T {
    const at = this.#engine.take(Math.max(data.length, 1));
    if (at === 0) throw new OutOfMemory();
    new Uint8Array(this.#memory.buffer, at, data.length).set(data);
    try {
      return use(at, data.length);
    } finally {
      this.#engine.give_back(at);
    }
  }
  #read(at: number): string {
    return decoder.decode(new Uint8Array(this.#memory.buffer, at, this.#engine.answer_size()));
  }
}
