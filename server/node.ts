// Runs the service and the website on any machine with Node.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { answer } from './app.ts';
import { tidy } from './service.ts';
import { sqlite } from './sqlite.ts';
import { Vault } from './vault.ts';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.PORT ?? 8106);
const host = process.env.HOST ?? '127.0.0.1';
// Only set this behind a proxy that writes the header itself.
const addressHeader = process.env.VISITOR_ADDRESS_HEADER;
// The address people use, when a proxy adds HTTPS in front.
const publicUrl = process.env.PUBLIC_URL;
const { db, sql } = sqlite(process.env.DATABASE ?? 'sequence-106.sqlite');
const engine = await WebAssembly.compile(await readFile(new URL('../shared/engine.wasm', import.meta.url)));
const vault = new Vault(engine, sql);
const services = { db, vaults: () => vault };

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain', '.gz': 'application/gzip', '.csv': 'text/csv',
};

/** The same headers Cloudflare reads from the built `_headers` file. */
async function siteHeaders(): Promise<Record<string, string>> {
  const text = await readFile(join(root, '_headers'), 'utf8').catch(() => '');
  const first = text.split(/\n(?=\S)/)[0] ?? '';
  return Object.fromEntries(first.split('\n').slice(1).filter((l) => l.includes(':')).map((line) => {
    const colon = line.indexOf(':');
    return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
  }));
}
const headers = await siteHeaders();

async function page(path: string): Promise<Response> {
  const name = normalize(decodeURIComponent(path)).replace(/^(\.\.[/\\])+/, '');
  const wanted = join(root, name);
  const file = wanted.startsWith(root) && extname(name) && !name.startsWith('/_') ? await readFile(wanted).catch(() => null) : null;
  if (file) return new Response(file, { headers: { ...headers, 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' } });
  if (extname(name)) return new Response('Not found', { status: 404 });
  const index = await readFile(join(root, 'index.html')).catch(() => 'Run npm run build first.');
  return new Response(index, { headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
}

createServer(async (incoming, outgoing) => {
  try {
    const { method = 'GET' } = incoming;
    const url = new URL(incoming.url ?? '/', publicUrl ?? `http://${incoming.headers.host ?? 'localhost'}`);
    const body = method === 'GET' || method === 'HEAD' ? null : (Readable.toWeb(incoming) as ReadableStream);
    const request = new Request(url, {
      method, headers: incoming.headers as Record<string, string>, body, duplex: 'half',
    } as RequestInit);
    const forwarded = addressHeader && incoming.headers[addressHeader.toLowerCase()];
    const address = (typeof forwarded === 'string' && forwarded) || incoming.socket.remoteAddress || 'unknown';
    const response = (await answer(services, request, { address })) ?? (await page(url.pathname));
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(new Uint8Array(await response.arrayBuffer()));
  } catch (error) {
    if (!(error instanceof URIError) && !(error instanceof TypeError)) console.error(error);
    if (!outgoing.headersSent) outgoing.writeHead(400);
    outgoing.end();
  }
}).listen(port, host, () => console.log(`Sequence 106 is at http://${host}:${port}`));

setInterval(() => tidy(services).catch(console.error), 3_600_000).unref();
