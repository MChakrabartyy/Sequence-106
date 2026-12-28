// How much computing one request needs outside the vault. Cloudflare's free
// plan allows 10 ms, so this must stay well under it.
import { performance } from 'node:perf_hooks';
import { example, Site } from '../test/helpers.ts';
import type { VaultCalls } from '../server/vault.ts';

const site = new Site();
const report = await site.visitor().json('POST', '/v1/check', example(106));
const big = { ...report, gap_count: 1000, gaps: Array.from({ length: 1000 }, () => report.gaps[0]) };
site.services.vaults = () => ({ check: async () => big, keep: async () => {} }) as unknown as VaultCalls;
const visitor = site.visitor();
const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const mcp = (method: string, params: object) => () =>
  visitor.send('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), headers);
const pasted = `${example(106)}${'108,1,add,bid,1,1\n'.repeat(11_000)}`.slice(0, 199_000);

const jobs: Record<string, () => Promise<Response>> = {
  'API check, 1.4 MB, 1,000 gaps': () => visitor.send('POST', '/v1/check', new Uint8Array(1_400_000)),
  'MCP list of tools': mcp('tools/list', {}),
  'MCP check, 199 KB pasted': mcp('tools/call', { name: 'check_capture', arguments: { capture: pasted } }),
};
for (const [name, job] of Object.entries(jobs)) {
  const times: number[] = [];
  for (let i = 0; i < 60; ++i) {
    const start = performance.now();
    const response = await job();
    await response.text();
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    times.push(performance.now() - start);
  }
  const sorted = times.slice(5).sort((a, b) => a - b);
  console.log(`${name}: first ${times[0]!.toFixed(1)} ms, then ${sorted[27]!.toFixed(1)} ms (slowest ${sorted.at(-1)!.toFixed(1)})`);
}
