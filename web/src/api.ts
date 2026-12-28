import type { ApiKey, RecordingSummary, SavedRecording, SharedReport } from '../../shared/api.ts';

export class RequestFailed extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function send(method: string, path: string, body?: Uint8Array): Promise<Response> {
  const response = await fetch(`/v1${path}`, { method, body: (body as BodyInit | undefined) ?? null }).catch(() => {
    throw new RequestFailed(0, 'Sequence 106 could not be reached. Check your connection and try again.');
  });
  if (response.ok) return response;
  const answer = await response.json().catch(() => null);
  throw new RequestFailed(response.status, answer?.error?.message ?? 'The server could not answer. Try again in a minute.');
}
const json = async <T,>(method: string, path: string, body?: Uint8Array): Promise<T> => (await send(method, path, body)).json();
const query = (values: Record<string, string>) => `?${new URLSearchParams(values)}`;

export const api = {
  list: async () => (await json<{ recordings: RecordingSummary[] }>('GET', '/recordings')).recordings,
  find: (id: string) => json<SavedRecording>('GET', `/recordings/${id}`),
  file: async (id: string) => new Uint8Array(await (await send('GET', `/recordings/${id}/capture`)).arrayBuffer()),
  save: (file: Uint8Array, name: string, market: string) => json<SavedRecording>('POST', `/recordings${query({ name, market })}`, file),
  remove: (id: string) => send('DELETE', `/recordings/${id}`),
  share: (id: string) => json<{ url: string }>('POST', `/recordings/${id}/share`),
  unshare: (id: string) => send('DELETE', `/recordings/${id}/share`),
  shared: (token: string) => json<SharedReport>('GET', `/shared/${token}`),
  keys: async () => (await json<{ keys: ApiKey[] }>('GET', '/keys')).keys,
  createKey: (name: string) => json<ApiKey & { key: string }>('POST', `/keys${query({ name })}`),
  removeKey: (id: string) => send('DELETE', `/keys/${id}`),
};
