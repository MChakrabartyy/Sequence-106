import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Client as OldClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport as OldTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { describe, expect, it } from 'vitest';
import { answer } from '../server/app.ts';
import { LIMITS } from '../shared/limits.ts';
import { example, ORIGIN, Site } from './helpers.ts';

const MCP = new URL(`${ORIGIN}/mcp`);
const lost = example(106);

async function connect(kind: 'new' | 'old', site: Site, key?: string) {
  const options = {
    fetch: async (url: string | URL, init?: RequestInit) =>
      (await answer(site.services, new Request(url, init), { address: '192.0.2.1' }))!,
    ...(key && { requestInit: { headers: { authorization: `Bearer ${key}` } } }),
  };
  const about = { name: 'test', version: '1.0.0' };
  if (kind === 'new') {
    const client = new Client(about, { versionNegotiation: { mode: 'auto' } });
    await client.connect(new StreamableHTTPClientTransport(MCP, options));
    return client;
  }
  const client = new OldClient(about);
  await client.connect(new OldTransport(MCP, options) as Parameters<OldClient['connect']>[0]);
  return client;
}

const read = (result: unknown) => {
  const { content, isError } = result as { content: { text: string }[]; isError?: boolean };
  return isError ? { refused: content[0]!.text } : JSON.parse(content[0]!.text);
};

describe.each(['new', 'old'] as const)('the %s protocol', (kind) => {
  it('checks a capture with no key, and matches the API', async () => {
    const site = new Site();
    const client = await connect(kind, site);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['check_capture', 'list_recordings', 'read_report', 'book_at']);
    const report = read(await client.callTool({ name: 'check_capture', arguments: { capture: lost } }));
    expect(report).toEqual(await site.visitor().json('POST', '/v1/check', lost));
    expect(read(await client.callTool({ name: 'list_recordings', arguments: {} })).refused).toContain('API key');
    expect(read(await client.callTool({ name: 'check_capture', arguments: { capture: 'hi' } })).refused).toContain('No order book messages');
    await client.close();
  });

  it('reads the workspace its key belongs to', async () => {
    const site = new Site();
    const browser = site.visitor();
    const { id } = await browser.json('POST', '/v1/recordings', lost);
    const { key } = await browser.json('POST', '/v1/keys');
    const client = await connect(kind, site, key);
    expect(read(await client.callTool({ name: 'list_recordings', arguments: {} })).recordings[0].id).toBe(id);
    expect(read(await client.callTool({ name: 'read_report', arguments: { id } })).report.gap_count).toBe(1);
    expect(read(await client.callTool({ name: 'book_at', arguments: { id, seq: 107 } })))
      .toEqual(await browser.json('GET', `/v1/recordings/${id}/book?seq=107`));
    expect(read(await client.callTool({ name: 'book_at', arguments: { id, seq: 106 } })).refused).toContain('never arrived');
    await client.close();
  });

  it('refuses a wrong key', async () => {
    await expect(connect(kind, new Site(), `s106_${'a'.repeat(48)}`)).rejects.toThrow();
  });
});

describe('abuse', () => {
  const post = (site: Site, body: string) =>
    site.visitor().send('POST', '/mcp', body, { 'content-type': 'application/json', accept: 'application/json, text/event-stream' });

  it('counts checks made through MCP against the same limit', async () => {
    const site = new Site();
    const client = await connect('new', site);
    await client.callTool({ name: 'check_capture', arguments: { capture: lost } });
    await site.services.db.all("UPDATE counters SET count = ? WHERE name LIKE 'check%'", LIMITS.rates.check.each);
    expect(read(await client.callTool({ name: 'check_capture', arguments: { capture: lost } })).refused).toContain('limit');
  });

  it('refuses large, batched and broken requests', async () => {
    const site = new Site();
    expect((await post(site, 'x'.repeat(500_000))).status).toBe(413);
    expect((await post(site, '[{},{}]')).status).toBe(400);
    expect((await post(site, '{')).status).toBe(400);
    expect((await site.visitor().send('GET', '/mcp')).status).toBe(405);
  });
});
