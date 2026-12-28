// The whole service as one web-standard function, so it runs the same on
// Cloudflare, in Node or in a test.
import { collect, TooLarge } from '../shared/bytes.ts';
import { LIMITS } from '../shared/limits.ts';
import { ApiError } from './errors.ts';
import { answerMcp, MCP_MAX_REQUEST } from './mcp.ts';
import { openapi } from './openapi.ts';
import { admit, spend } from './rates.ts';
import * as service from './service.ts';

export interface Caller {
  /** The visitor's address, as the host saw it. Never read from a header a visitor can set. */
  address: string;
  /** The entry point has counted this request already. */
  counted?: boolean;
}

const COOKIE = 's106';
const YEAR = 31_536_000;

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
const nothing = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

async function bodyOf(request: Request, limit: number): Promise<Uint8Array> {
  const tooLarge = () => new ApiError(413, 'too_large', `Send at most ${limit / 1_000_000} MB. Gzip the capture to fit more in.`);
  if (Number(request.headers.get('content-length') ?? 0) > limit) throw tooLarge();
  if (!request.body) return new Uint8Array();
  try {
    return await collect(request.body, limit);
  } catch (error) {
    throw error instanceof TooLarge ? tooLarge() : new ApiError(400, 'unreadable', 'The upload was cut off.');
  }
}

async function capture(request: Request): Promise<Uint8Array> {
  const bytes = await bodyOf(request, LIMITS.packedBytes);
  if (bytes.length === 0) throw new ApiError(400, 'empty', 'Send the capture as the body of the request.');
  return bytes;
}

function wholeNumber(value: string | null, name: string, min: number, max: number): number | null {
  if (value === null) return null;
  const number = Number(value);
  if (!/^\d{1,16}$/.test(value) || number < min || number > max)
    throw new ApiError(400, 'bad_request', `${name} must be a whole number from ${min} to ${max}.`);
  return number;
}

function cookieSecret(request: Request): string | null {
  const match = /(?:^|;\s*)s106=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('cookie') ?? '');
  return match?.[1] ?? null;
}

function bearer(request: Request): string | null {
  const header = request.headers.get('authorization');
  return header === null ? null : header.replace(/^Bearer\s+/i, '');
}

const wrongKey = () => new ApiError(401, 'wrong_key', 'That API key is not valid.');

/** Answers /v1 and /mcp. Returns nothing for any other address. */
export async function answer(services: service.Services, request: Request, caller: Caller): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== '/mcp' && !url.pathname.startsWith('/v1/')) return null;
  try {
    return await route(services, request, caller, url);
  } catch (error) {
    return failure(error);
  }
}

export function failure(error: unknown): Response {
  if (error instanceof ApiError) {
    return json({ error: { code: error.code, message: error.message } }, error.status,
      error.retryAfter === undefined ? {} : { 'retry-after': String(error.retryAfter) });
  }
  console.error(error);
  return json({ error: { code: 'internal', message: 'Something went wrong on our side. Nothing was saved.' } }, 500);
}

async function route(services: service.Services, request: Request, caller: Caller, url: URL): Promise<Response> {
  const { db } = services;
  const { method } = request;
  const now = service.clock(services);
  const parts = url.pathname.split('/').slice(2);
  const at = (verb: string, pattern: string) => {
    const wanted = pattern.split('/');
    return method === verb && wanted.length === parts.length && wanted.every((part, i) => part === '*' || part === parts[i]);
  };

  if (!caller.counted) await admit(db, caller.address, now);
  if (at('GET', 'health')) return json({ ok: true });
  if (at('GET', 'openapi.json')) return json(openapi(url.origin), 200, { 'cache-control': 'public, max-age=3600' });

  const spendCheck = () => spend(db, 'check', caller.address, now);

  if (url.pathname === '/mcp') {
    const key = bearer(request);
    const workspace = key === null ? null : await service.workspaceOfKey(db, key);
    if (key !== null && !workspace) throw wrongKey();
    if (method !== 'POST') return json({ error: { code: 'method', message: 'Send MCP messages with POST.' } }, 405, { allow: 'POST' });
    const bytes = await bodyOf(request, MCP_MAX_REQUEST);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
    }
    // One message for each request. A list would slip past the counting above.
    if (Array.isArray(body)) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Send one message at a time.' } }, 400);
    const plain = new Request(request.url, { method: 'POST', headers: request.headers });
    return answerMcp(services, { address: caller.address, workspace, spendCheck }, plain, body);
  }

  if (at('POST', 'check')) {
    await spendCheck();
    return json(await service.check(services, caller.address, await capture(request), url.searchParams.get('market') ?? ''));
  }
  if (at('GET', 'shared/*')) return json(await service.shared(services, parts[1]!));

  // Everything below belongs to a workspace.
  const key = bearer(request);
  const secret = key === null ? cookieSecret(request) : null;
  let workspace: string | null = null;
  if (key !== null) {
    workspace = await service.workspaceOfKey(db, key);
    if (!workspace) throw wrongKey();
  } else {
    // A browser sends the cookie by itself, so a change must come from our pages.
    if (method !== 'GET' && request.headers.get('origin') !== url.origin)
      throw new ApiError(403, 'no_key', 'Send an API key as a bearer token. Create one on the API page.');
    if (secret) workspace = await service.workspaceOfCookie(db, secret);
  }

  // A visitor gets a workspace the first time there is something to put in it.
  let setCookie: Record<string, string> = {};
  const needWorkspace = async (): Promise<string> => {
    if (workspace) return workspace;
    await spend(db, 'workspace', caller.address, now);
    const made = await service.createWorkspace(services);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    setCookie = { 'set-cookie': `${COOKIE}=${made.secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${YEAR}${secure}` };
    workspace = made.id;
    return made.id;
  };
  const owned = (): string => {
    if (workspace) return workspace;
    throw new ApiError(404, 'not_found', 'There is no recording here. It may have been deleted, or it belongs to another browser.');
  };

  if (at('GET', 'recordings')) return json({ recordings: workspace ? await service.list(services, workspace) : [] });
  if (at('POST', 'recordings')) {
    await spend(db, 'save', caller.address, now);
    const bytes = await capture(request);
    const { name, market } = { name: url.searchParams.get('name') ?? '', market: url.searchParams.get('market') ?? '' };
    const saved = await service.save(services, caller.address, needWorkspace, bytes, name, market);
    return json(saved, 201, setCookie);
  }

  const id = parts[1] ?? '';
  if (at('GET', 'recordings/*')) return json(await service.find(services, owned(), id));
  if (at('DELETE', 'recordings/*')) return await service.remove(services, owned(), id), nothing();
  if (at('GET', 'recordings/*/gaps')) return json(await service.gaps(services, owned(), id));
  if (at('GET', 'recordings/*/capture')) {
    const bytes = await service.captureBytes(services, owned(), id);
    return new Response(bytes as BodyInit, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'attachment' } });
  }
  if (at('GET', 'recordings/*/book')) {
    const seq = wholeNumber(url.searchParams.get('seq'), 'seq', 0, Number.MAX_SAFE_INTEGER);
    const index = wholeNumber(url.searchParams.get('index'), 'index', 0, 4_000_000_000);
    const depth = wholeNumber(url.searchParams.get('depth'), 'depth', 1, 100) ?? 10;
    if ((seq === null) === (index === null)) throw new ApiError(400, 'bad_request', 'Give either seq or index.');
    const owner = owned();
    await spendCheck();
    return json(await service.book(services, owner, id, seq !== null ? { seq } : { index: index! }, depth));
  }
  if (at('GET', 'recordings/*/sound')) {
    const owner = owned();
    await spendCheck();
    return new Response(await service.sound(services, owner, id), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'attachment' } });
  }
  if (at('POST', 'recordings/*/share')) {
    const { token } = await service.share(services, owned(), id);
    return json({ token, url: `${url.origin}/s/${token}` });
  }
  if (at('DELETE', 'recordings/*/share')) return await service.unshare(services, owned(), id), nothing();

  if (parts[0] === 'keys') {
    if (key !== null) throw new ApiError(403, 'browser_only', 'Keys are made and deleted on the API page, not with another key.');
    if (at('GET', 'keys')) return json({ keys: workspace ? await service.listKeys(services, workspace) : [] });
    if (at('POST', 'keys')) {
      const owner = await needWorkspace();
      return json(await service.createKey(services, owner, url.searchParams.get('name') ?? ''), 201, setCookie);
    }
    if (at('DELETE', 'keys/*')) return await service.deleteKey(services, owned(), id), nothing();
  }
  throw new ApiError(404, 'no_such_address', 'There is nothing at this address. See /v1/openapi.json for what there is.');
}
