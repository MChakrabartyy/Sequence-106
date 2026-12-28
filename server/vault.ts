// Keeps captures and runs the engine on them. On Cloudflare this is a Durable
// Object, the only place its free plan allows this much computing, and the rest
// of the service just forwards to it. Everywhere else it runs in the process.
import { TooLarge, unpack } from '../shared/bytes.ts';
import { type BookAt, Capture, OutOfMemory, type Report } from '../shared/engine.ts';
import { LIMITS } from '../shared/limits.ts';
import type { Row, Value } from './db.ts';
import { ApiError, notFound } from './errors.ts';

export type Sql = (sql: string, ...values: Value[]) => Row[];
export type Place = { seq: number } | { index: number };

/** What the rest of the service may ask of a vault. */
export interface VaultCalls {
  check(bytes: Uint8Array, market: string): Promise<Report>;
  keep(id: string, bytes: Uint8Array): Promise<void>;
  read(id: string): Promise<Uint8Array>;
  book(id: string, market: string, where: Place, depth: number): Promise<BookAt>;
  sound(id: string, market: string): Promise<string>;
  drop(ids: string[]): Promise<void>;
}

/** Picks a vault by name. A workspace has one of its own. */
export type Vaults = (name: string) => VaultCalls;

export class Vault implements VaultCalls {
  readonly #engine: WebAssembly.Module;
  readonly #sql: Sql;
  #last: Promise<unknown> = Promise.resolve();

  constructor(engine: WebAssembly.Module, sql: Sql) {
    this.#engine = engine;
    this.#sql = sql;
  }

  check(bytes: Uint8Array, market: string): Promise<Report> {
    return this.#withCapture(bytes, market, (capture) => {
      const report = capture.report();
      if (report.messages > 0) return report;
      throw new ApiError(422, 'no_messages', report.first_problem
        ? `No order book messages were found. Line ${report.first_unreadable_line}: ${report.first_problem}`
        : `No order book messages were found${market ? ` for ${market.slice(0, 40)}` : ''}.`);
    });
  }

  async keep(id: string, bytes: Uint8Array): Promise<void> {
    this.#table();
    this.#sql('INSERT INTO captures (id, bytes) VALUES (?, ?)', id, bytes);
  }

  async read(id: string): Promise<Uint8Array> {
    this.#table();
    const [row] = this.#sql('SELECT bytes FROM captures WHERE id = ?', id);
    if (!row) throw notFound();
    return new Uint8Array(row.bytes as ArrayBuffer);
  }

  async book(id: string, market: string, where: Place, depth: number): Promise<BookAt> {
    return this.#withCapture(await this.read(id), market, (capture) => {
      let index: number | null;
      if ('index' in where) {
        index = where.index;
      } else {
        const found = capture.find(where.seq);
        index = found.index;
        if (index === null)
          throw new ApiError(404, 'not_received', found.gap
            ? `Message ${where.seq} never arrived. Numbers ${found.gap.first} to ${found.gap.last} are missing.`
            : `Message ${where.seq} is not in this recording.`);
      }
      const answer = capture.book(index, depth);
      if (!answer) throw new ApiError(404, 'not_received', 'The recording has fewer messages than that.');
      return answer;
    });
  }

  async sound(id: string, market: string): Promise<string> {
    return this.#withCapture(await this.read(id), market, (capture) => capture.sound());
  }

  async drop(ids: string[]): Promise<void> {
    this.#table();
    for (const id of ids) this.#sql('DELETE FROM captures WHERE id = ?', id);
  }

  #table() {
    this.#sql('CREATE TABLE IF NOT EXISTS captures (id TEXT PRIMARY KEY, bytes BLOB NOT NULL)');
  }

  /** One capture is open at a time, so memory never holds two. */
  #withCapture<T>(bytes: Uint8Array, market: string, use: (capture: Capture) => T): Promise<T> {
    const turn = this.#last.then(async () => {
      const capture = await Capture.open(this.#engine, market, LIMITS.engineMemory);
      const parts = unpack(bytes, LIMITS.plainBytes);
      try {
        for (;;) {
          const part = await parts.next().catch((error) => {
            if (error instanceof TooLarge) throw error;
            throw new ApiError(400, 'unreadable', 'The gzip data is damaged or incomplete.');
          });
          if (part.done) break;
          capture.feed(part.value);
        }
        capture.finish();
        return use(capture);
      } catch (error) {
        // The engine stops with a RuntimeError when its memory runs out.
        if (error instanceof TooLarge || error instanceof OutOfMemory || error instanceof WebAssembly.RuntimeError)
          throw new ApiError(413, 'too_large', 'The capture holds more than the server can check. Check it on the website instead, where nothing is uploaded.');
        throw error;
      } finally {
        await parts.return(undefined);
      }
    });
    this.#last = turn.catch(() => {});
    return turn;
  }
}

// ---- Calling a vault that runs somewhere else

type Reply = { value: unknown } | { error: { status: number; code: string; message: string } };
export interface RemoteVault {
  call(name: keyof VaultCalls, args: unknown[]): Promise<Reply>;
}

/** An error keeps its status only if it is sent as plain data. */
export async function reply(vault: VaultCalls, name: keyof VaultCalls, args: unknown[]): Promise<Reply> {
  try {
    return { value: await (vault[name] as (...args: unknown[]) => Promise<unknown>)(...args) };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { error: { status: error.status, code: error.code, message: error.message } };
  }
}

export function remote(vault: RemoteVault): VaultCalls {
  const call = async <T>(name: keyof VaultCalls, ...args: unknown[]): Promise<T> => {
    const answer = await vault.call(name, args);
    if ('error' in answer) throw new ApiError(answer.error.status, answer.error.code, answer.error.message);
    return answer.value as T;
  };
  return {
    check: (...args) => call('check', ...args),
    keep: (...args) => call('keep', ...args),
    read: (...args) => call('read', ...args),
    book: (...args) => call('book', ...args),
    sound: (...args) => call('sound', ...args),
    drop: (...args) => call('drop', ...args),
  };
}
