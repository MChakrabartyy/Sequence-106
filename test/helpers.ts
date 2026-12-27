import { readFileSync } from 'node:fs';
import { answer } from '../server/app.ts';
import type { Services } from '../server/service.ts';
import { sqlite } from '../server/sqlite.ts';
import { remote, reply, Vault } from '../server/vault.ts';

export const engine = await WebAssembly.compile(readFileSync(new URL('../shared/engine.wasm', import.meta.url)));

export const ORIGIN = 'https://sequence.test';

const ROWS = [
  '101,1000,empty,,,\n101,1000,add,offer,100.03,40',
  '102,2000,add,offer,100.05,60',
  '103,3000,add,bid,99.98,70',
  '104,4000,add,bid,100.00,50',
  '105,5000,fill,bid,100.00,20',
  '106,6000,cancel,bid,100.00,30',
  '107,7000,add,offer,100.02,25',
];
export const example = (without?: number) =>
  ['seq,time_ms,action,side,price,size', ...ROWS.filter((_, i) => 101 + i !== without)].join('\n') + '\n';

export class Site {
  now = Date.UTC(2026, 11, 26, 12);
  readonly store = sqlite();
  // Through the same envelope as on Cloudflare, so errors must survive the trip.
  readonly #vault = new Vault(engine, this.store.sql);
  readonly #remote = remote({ call: (name, args) => reply(this.#vault, name, args) });
  readonly services: Services = { db: this.store.db, vaults: () => this.#remote, now: () => this.now };

  visitor(address = '203.0.113.7') {
    return new Visitor(this, address);
  }
}

/** A browser: it keeps its cookie and sends its origin. */
export class Visitor {
  cookie = '';
  key = '';
  readonly site: Site;
  readonly address: string;
  constructor(site: Site, address: string) {
    this.site = site;
    this.address = address;
  }

  async send(method: string, path: string, body?: string | Uint8Array, headers: Record<string, string> = {}): Promise<Response> {
    const request = new Request(ORIGIN + path, {
      method,
      ...(body !== undefined && { body: body as BodyInit }),
      headers: {
        ...(this.key ? { authorization: `Bearer ${this.key}` } : { origin: ORIGIN }),
        ...(this.cookie && { cookie: this.cookie }),
        ...headers,
      },
    });
    const response = await answer(this.site.services, request, { address: this.address });
    if (!response) throw new Error(`nothing answers ${path}`);
    const set = response.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    return response;
  }
  async json(method: string, path: string, body?: string | Uint8Array): Promise<any> {
    return (await this.send(method, path, body)).json();
  }
}
