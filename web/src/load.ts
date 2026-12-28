// Finds a recording wherever it is kept, and opens it in the engine.
import { useEffect, useState } from 'react';
import type { Capture, Report } from '../../shared/engine.ts';
import { api, RequestFailed } from './api.ts';
import { openCapture } from './engine.ts';
import { fileOf, findLocal, type LocalRecording } from './store.ts';

export interface Recording {
  id: string;
  name: string;
  place: 'browser' | 'online' | 'sample';
  report: Report;
  file: () => Promise<Uint8Array>;
  local: LocalRecording | null;
  /** Its id on the server, if it is saved there. */
  saved_id: string | null;
}

export const SAMPLE_NAME = 'Ten-minute sample';

const publicFile = (path: string) => async () => {
  const response = await fetch(path);
  if (!response.ok) throw new Error('The sample did not load. Reload the page to try again.');
  return new Uint8Array(await response.arrayBuffer());
};

let sample: Promise<Recording> | null = null;
export function loadSample(): Promise<Recording> {
  sample ??= (async () => {
    const bytes = await publicFile('/sample.jsonl.gz')();
    const report = (await openCapture(bytes)).report();
    return { id: 'sample', name: SAMPLE_NAME, place: 'sample' as const, report, file: async () => bytes, local: null, saved_id: null };
  })().catch((error) => {
    sample = null;
    throw error;
  });
  return sample;
}

async function find(id: string): Promise<Recording> {
  if (id === 'sample') return loadSample();
  if (id.startsWith('b')) {
    const local = await findLocal(id);
    if (local)
      return {
        id, name: local.name, place: 'browser', report: local.report, local, saved_id: local.saved_id,
        file: async () => {
          const file = await fileOf(id);
          if (!file) throw new Error('This browser no longer has the file.');
          return file;
        },
      };
  }
  const saved = await api.find(id);
  return { id, name: saved.name, place: 'online', report: saved.report, file: () => api.file(id), local: null, saved_id: id };
}

export type Loading<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'failed'; message: string; missing: boolean };

export function useLoad<T>(load: () => Promise<T>, key: string): [Loading<T>, () => void] {
  const [result, setResult] = useState<{ key: string; value: Loading<T> }>({ key, value: { state: 'loading' } });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (value) => current && setResult({ key, value: { state: 'ready', value } }),
      (error) => current && setResult({ key, value: { state: 'failed', message: error.message, missing: error instanceof RequestFailed && error.status === 404 } }),
    );
    return () => {
      current = false;
    };
  }, [key, turn]);
  return [result.key === key ? result.value : { state: 'loading' }, () => setTurn(turn + 1)];
}

export const useRecording = (id: string) => useLoad(() => find(id), id);
export const useCapture = (recording: Recording): Loading<Capture> =>
  useLoad(async () => openCapture(await recording.file(), recording.report.market), recording.id)[0];
