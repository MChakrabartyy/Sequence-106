// The MCP server: four tools that only read.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { LIMITS } from '../shared/limits.ts';
import { ApiError } from './errors.ts';
import * as service from './service.ts';

/** Room for a pasted capture, whose quotes and line ends are escaped in JSON. */
const MAX_REQUEST = LIMITS.pastedBytes * 2 + 10_000;

const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const id = z.string().max(40).describe('The recording’s id, from list_recordings');

const QUIET = { debug() {}, info() {}, warn() {}, error() {} };

export interface McpCaller {
  address: string;
  workspace: string | null;
  spendCheck: () => Promise<void>;
}

/** Shows an assistant the first gaps only, with a note of how many there are. */
const brief = <T extends { gaps: unknown[] }>(report: T) => ({ ...report, gaps: report.gaps.slice(0, 50) });

export function answerMcp(services: service.Services, caller: McpCaller, request: Request, body: unknown): Promise<Response> {
  const attempt = async (work: () => Promise<object>) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return { isError: true, content: [{ type: 'text' as const, text: error.message }] };
    }
  };
  const own = () => {
    if (caller.workspace) return caller.workspace;
    throw new ApiError(401, 'no_key', 'This tool needs an API key. Create one on the API page and send it as a bearer token.');
  };

  const handler = createMcpHandler(() => {
    const server = new McpServer(
      { name: 'sequence-106', title: 'Sequence 106', version: '1.0.0' },
      { instructions: 'Checks order book recordings for missing messages. After a gap, prices are in doubt until the next snapshot. Never present a price from an untrusted book as fact. trusted_share runs from 0 to 1.' },
    );
    server.registerTool('check_capture', {
      title: 'Check a capture',
      description: 'Check a small order book capture for missing messages. Takes raw Coinbase, Binance or Kraken messages, one JSON object a line, or CSV with the columns seq,time_ms,action,side,price,size. Nothing is saved.',
      inputSchema: z.object({
        capture: z.string().min(1).max(LIMITS.pastedBytes).describe('The capture’s text, unchanged'),
        market: z.string().max(40).optional().describe('Which market to check, if there are several'),
      }),
      annotations: READS,
    }, ({ capture, market }) => attempt(async () => {
      await caller.spendCheck();
      return brief(await service.check(services, caller.address, new TextEncoder().encode(capture), market));
    }));
    server.registerTool('list_recordings', {
      title: 'List recordings',
      description: 'List the recordings saved in the workspace, newest first.',
      inputSchema: z.object({}),
      annotations: READS,
    }, () => attempt(async () => ({ recordings: await service.list(services, own()) })));
    server.registerTool('read_report', {
      title: 'Read a report',
      description: 'Read one recording’s report: its gaps, how long prices were in doubt, what repaired them and how wrong the book had become (levels_wrong of levels_compared, among the ten best a side). Shows the first 50 gaps.',
      inputSchema: z.object({ id }),
      annotations: READS,
    }, ({ id }) => attempt(async () => {
      const { share_token: _, report, ...rest } = await service.find(services, own(), id);
      return { ...rest, report: brief(report) };
    }));
    server.registerTool('book_at', {
      title: 'Get the book at a message',
      description: 'Rebuild the order book as it stood after one message, and say whether it can be trusted.',
      inputSchema: z.object({
        id,
        seq: z.number().int().min(0).describe('The message’s number'),
        depth: z.number().int().min(1).max(50).default(10).describe('Levels a side'),
      }),
      annotations: READS,
    }, ({ id, seq, depth }) => attempt(async () => {
      const workspace = own();
      await caller.spendCheck();
      return service.book(services, workspace, id, { seq }, depth);
    }));
    return server;
  }, {
    responseMode: 'json',
    maxRequestBodySize: MAX_REQUEST,
    // Nothing here changes while a client listens, so no stream is held open.
    maxSubscriptions: 0,
    onerror: () => {},
    logger: QUIET,
  });
  return handler.fetch(request, { parsedBody: body });
}

export { MAX_REQUEST as MCP_MAX_REQUEST };
