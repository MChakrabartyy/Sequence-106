import { LIMITS } from '../shared/limits.ts';

type Schema = Record<string, unknown>;
const text: Schema = { type: 'string' };
const whole: Schema = { type: 'integer' };
const orNull = (type: string): Schema => ({ type: [type, 'null'] });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const listOf = (items: Schema): Schema => ({ type: 'array', items });
const object = (properties: Record<string, Schema>, required = Object.keys(properties)): Schema => ({ type: 'object', properties, required });
const query = (name: string, schema: Schema, description: string) => ({ name, in: 'query', schema, description });
const id = { name: 'id', in: 'path', required: true, schema: text };
const file = {
  required: true,
  description: `The capture as JSON lines or CSV, gzipped or not. At most ${LIMITS.packedBytes / 1e6} MB as sent and ${LIMITS.plainBytes / 1e6} MB unpacked.`,
  content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
};
const market = query('market', text, 'Which market to check. The first one in the file if left out.');
const answers = (status: string, description: string, schema?: Schema, type = 'application/json') => ({
  [status]: { description, ...(schema && { content: { [type]: { schema } } }) },
  default: { description: 'What went wrong', content: { 'application/json': { schema: ref('Error') } } },
});

const levels = listOf({ type: 'array', prefixItems: [text, text], minItems: 2, maxItems: 2 });
const summary: Record<string, Schema> = {
  id: text, name: text, format: ref('Format'), market: text, messages: whole, gap_count: whole, missing: whole,
  trusted_share: { type: 'number' }, ends: ref('Ends'), bytes: whole, created_ms: whole, expires_ms: whole, shared: { type: 'boolean' },
};

export const openapi = (origin: string) => ({
  openapi: '3.1.0',
  info: {
    title: 'Sequence 106',
    version: '1.0.0',
    description: 'Checks order book recordings for missing messages. Send your API key as a bearer token. Checking a capture needs no key.',
  },
  servers: [{ url: origin }],
  security: [{ key: [] }],
  paths: {
    '/v1/check': {
      post: { summary: 'Check a capture without saving it', security: [], parameters: [market], requestBody: file, responses: answers('200', 'The report', ref('Report')) },
    },
    '/v1/recordings': {
      get: { summary: 'List your recordings', responses: answers('200', 'Newest first', object({ recordings: listOf(ref('Recording')) })) },
      post: {
        summary: 'Save a capture and check it',
        parameters: [query('name', text, 'What to call it. At most 80 characters.'), market],
        requestBody: file,
        responses: answers('201', 'The saved recording', ref('SavedRecording')),
      },
    },
    '/v1/recordings/{id}': {
      parameters: [id],
      get: { summary: 'Read the report', responses: answers('200', 'The recording and its report', ref('SavedRecording')) },
      delete: { summary: 'Delete a recording and its link', responses: answers('204', 'Deleted') },
    },
    '/v1/recordings/{id}/gaps': {
      parameters: [id],
      get: { summary: 'List the missing numbers', responses: answers('200', 'At most 1,000 gaps', object({ gap_count: whole, gaps: listOf(ref('Gap')) })) },
    },
    '/v1/recordings/{id}/book': {
      parameters: [id],
      get: {
        summary: 'Get the book after one message',
        parameters: [
          query('seq', whole, 'The message’s own number.'),
          query('index', whole, 'Or its place in the recording, counted from 0.'),
          query('depth', { type: 'integer', minimum: 1, maximum: 100, default: 10 }, 'Levels a side.'),
        ],
        responses: answers('200', 'The book, and whether to trust it', ref('BookAt')),
      },
    },
    '/v1/recordings/{id}/sound': {
      parameters: [id],
      get: { summary: 'Export the stretches you can trust', responses: answers('200', 'The capture without its doubtful lines', text, 'text/plain') },
    },
    '/v1/recordings/{id}/capture': {
      parameters: [id],
      get: { summary: 'Download the capture as it was saved', responses: answers('200', 'The file', { type: 'string', format: 'binary' }, 'application/octet-stream') },
    },
    '/v1/recordings/{id}/share': {
      parameters: [id],
      post: { summary: 'Make a read-only link to the report', responses: answers('200', 'The link', object({ token: text, url: text })) },
      delete: { summary: 'Turn the link off', responses: answers('204', 'Turned off') },
    },
  },
  components: {
    securitySchemes: { key: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Error: object({ error: object({ code: text, message: text }) }),
      Format: { type: 'string', enum: ['coinbase', 'binance', 'kraken', 'csv'] },
      Ends: { type: 'string', enum: ['trusted', 'in_doubt', 'no_snapshot'] },
      Gap: object({
        cause: { type: 'string', enum: ['missing', 'restart', 'checksum', 'impossible', 'no_snapshot', 'unreadable'] },
        first: whole, last: whole, count: whole, found_at: whole, found_index: whole, start_ms: whole,
        repaired_by: orNull('integer'), repaired_index: orNull('integer'), repaired_ms: orNull('integer'),
        levels_compared: whole, levels_wrong: whole, price_error: text,
      }, ['cause', 'found_at', 'found_index', 'start_ms', 'repaired_by', 'repaired_index', 'repaired_ms']),
      Report: object({
        format: ref('Format'), market: text, markets: listOf(text), messages: whole, received: whole, missing: whole,
        missing_unit: { type: 'string', enum: ['messages', 'updates'] }, counts_missing: { type: 'boolean' },
        ignored: whole, in_doubt: whole, trusted_share: { type: 'number' }, share_of: { type: 'string', enum: ['time', 'messages'] },
        start_ms: whole, end_ms: whole, duration_ms: whole, doubt_ms: whole, longest_doubt_ms: whole,
        trusted_through: orNull('integer'), ends: ref('Ends'), unreadable: whole, first_unreadable_line: whole, first_problem: text,
        gap_count: whole, gaps: listOf(ref('Gap')),
      }, ['format', 'market', 'messages', 'received', 'missing', 'trusted_share', 'trusted_through', 'ends', 'gap_count', 'gaps']),
      Recording: object(summary),
      SavedRecording: object({ ...summary, share_token: orNull('string'), report: ref('Report') }),
      Message: object({
        index: whole, first: whole, last: whole, time_ms: whole, kind: { type: 'string', enum: ['snapshot', 'update', 'other'] },
        outcome: { type: 'string', enum: ['trusted', 'in_doubt', 'no_snapshot', 'ignored'] }, change_count: whole,
        changes: listOf(object({ side: { type: 'string', enum: ['bid', 'offer'] }, price: text, size: text, absolute: { type: 'boolean' } })),
      }),
      Book: object({ spread: orNull('string'), bid_levels: whole, offer_levels: whole, bids: levels, offers: levels }),
      BookAt: object({ message: ref('Message'), trusted: { type: 'boolean' }, book: ref('Book'), last_trusted_book: { anyOf: [ref('Book'), { type: 'null' }] }, trusted_through: orNull('integer') }),
    },
  },
});
