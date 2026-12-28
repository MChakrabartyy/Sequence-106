// Cloudflare's entry point. The website's files are served without running this.
import { DurableObject } from 'cloudflare:workers';
import { collect } from '../shared/bytes.ts';
import engine from '../shared/engine.wasm';
import { answer, failure } from './app.ts';
import { type D1, d1 } from './db.ts';
import { MCP_MAX_REQUEST } from './mcp.ts';
import { admit } from './rates.ts';
import { clock, type Services, tidy } from './service.ts';
import { type RemoteVault, remote, reply, Vault, type VaultCalls } from './vault.ts';

interface Env {
  DB: D1;
  VAULTS: { getByName(name: string): RemoteVault & { fetch(request: Request): Promise<Response> } };
  ASSETS: { fetch(request: Request): Promise<Response> };
  /**
   * Cloudflare's own counter. It is quick but only roughly right, and lets short
   * bursts through. The counts in the database are the real limit.
   */
  GATE: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export class VaultObject extends DurableObject {
  readonly #vault = new Vault(engine, (sql, ...values) => this.ctx.storage.sql.exec(sql, ...values).toArray());

  call(name: keyof VaultCalls, args: unknown[]) {
    return reply(this.#vault, name, args);
  }

  /** An MCP request. Starting the protocol library can take longer than an ordinary Worker may. */
  override async fetch(request: Request): Promise<Response> {
    return (await answer(servicesOf(this.env as Env), request, { address: request.headers.get(ADDRESS)!, counted: true }))!;
  }
}

const ADDRESS = 'x-visitor-address';
const servicesOf = (env: Env): Services => ({ db: d1(env.DB), vaults: (name) => remote(env.VAULTS.getByName(name)) });

/** Read in full before it is passed on, so a slow upload never keeps the vault awake. */
async function forwardMcp(request: Request, env: Env, address: string): Promise<Response> {
  const services = servicesOf(env);
  try {
    // Counted here, so a flood never wakes the vault.
    await admit(services.db, address, clock(services));
  } catch (error) {
    return failure(error);
  }
  let body: Uint8Array | null = null;
  try {
    if (request.body) body = await collect(request.body, MCP_MAX_REQUEST);
  } catch {
    return Response.json({ error: { code: 'too_large', message: 'The request is too large or was cut off.' } }, { status: 413 });
  }
  const headers = new Headers(request.headers);
  headers.set(ADDRESS, address);
  return env.VAULTS.getByName('mcp').fetch(new Request(request.url, { method: request.method, headers, body: body as BodyInit | null }));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const address = request.headers.get('cf-connecting-ip') ?? 'unknown';
    if (!(await env.GATE.limit({ key: address })).success)
      return Response.json({ error: { code: 'too_many_requests', message: 'Too many requests. Wait a minute.' } }, { status: 429, headers: { 'retry-after': '60' } });
    if (new URL(request.url).pathname === '/mcp') return forwardMcp(request, env, address);
    return (await answer(servicesOf(env), request, { address })) ?? env.ASSETS.fetch(request);
  },
  scheduled: (_event: unknown, env: Env) => tidy(servicesOf(env)),
};
