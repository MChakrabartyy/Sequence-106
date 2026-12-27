// Recordings kept in this browser. Summaries and files are apart, so that a
// list never has to load the files.
import type { Report } from '../../shared/engine.ts';

export interface LocalRecording {
  id: string;
  name: string;
  source: 'recorded' | 'uploaded';
  created_ms: number;
  market: string;
  bytes: number;
  report: Report;
  /** Faults the person made on purpose while recording. */
  drills: number;
  /** Its copy on the server, once saved. */
  saved_id: string | null;
}

const opening = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('sequence-106', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('recordings', { keyPath: 'id' });
    request.result.createObjectStore('files');
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
opening.catch(() => {});

const STORES = ['recordings', 'files'];

async function inside<T>(mode: IDBTransactionMode, work: (transaction: IDBTransaction) => IDBRequest<T> | undefined): Promise<T | undefined> {
  const transaction = (await opening).transaction(STORES, mode);
  const request = work(transaction);
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = transaction.onabort = () => {
      const full = transaction.error?.name === 'QuotaExceededError';
      reject(full ? new Error('Your browser has no room left. Delete a recording and try again.') : transaction.error);
    };
  });
}

export async function listLocal(): Promise<LocalRecording[]> {
  const all = (await inside<LocalRecording[]>('readonly', (t) => t.objectStore('recordings').getAll())) ?? [];
  return all.sort((a, b) => b.created_ms - a.created_ms);
}
export const findLocal = (id: string) => inside<LocalRecording>('readonly', (t) => t.objectStore('recordings').get(id));
export const fileOf = (id: string) => inside<Uint8Array>('readonly', (t) => t.objectStore('files').get(id));

export async function addLocal(recording: Omit<LocalRecording, 'id'>, file: Uint8Array): Promise<string> {
  const id = `b${crypto.getRandomValues(new Uint32Array(2)).join('')}`;
  await inside('readwrite', (t) => {
    t.objectStore('recordings').put({ ...recording, id });
    t.objectStore('files').put(file, id);
    return undefined;
  });
  return id;
}
export const updateLocal = (recording: LocalRecording) =>
  inside('readwrite', (t) => void t.objectStore('recordings').put(recording) as undefined);
export const removeLocal = (id: string) =>
  inside('readwrite', (t) => {
    t.objectStore('recordings').delete(id);
    t.objectStore('files').delete(id);
    return undefined;
  });
