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

/** Recordings made by `scripts/make-sample.ts`, each with a different fault. */
export const SAMPLES = [
  { id: 'sample', path: '/sample.jsonl.gz', name: 'Three gaps in ten minutes', made: '48 messages were taken out, in three places.' },
  { id: 'sample-fall', path: '/samples/fall.jsonl.gz', name: 'Losses during a fall', made: 'Updates were taken out while the price fell fastest.' },
  { id: 'sample-drop', path: '/samples/drop.jsonl.gz', name: 'A dropped connection', made: 'Nothing was recorded for 31 seconds, and then the numbers began again.' },
  { id: 'sample-checksum', path: '/samples/checksum.jsonl.gz', name: 'Losses only a checksum shows', made: 'Messages without numbers were taken out in two places.' },
  { id: 'sample-whole', path: '/samples/whole.jsonl.gz', name: 'Nothing missing', made: 'Nothing was taken out, so there is nothing to find.' },
] as const;

const publicFile = (path: string) => async () => {
  const response = await fetch(path);
  if (!response.ok) throw new Error('The sample did not load. Reload the page to try again.');
  return new Uint8Array(await response.arrayBuffer());
};

const samples = new Map<string, Promise<Recording>>();
export function loadSample(id: string): Promise<Recording> {
  const known = samples.get(id);
  if (known) return known;
  const loading = (async () => {
    const sample = SAMPLES.find((one) => one.id === id);
    if (!sample) throw new RequestFailed(404, 'There is no sample at this address.');
    const bytes = await publicFile(sample.path)();
    const report = (await openCapture(bytes)).report();
    return { id, name: sample.name, place: 'sample' as const, report, file: async () => bytes, local: null, saved_id: null };
  })();
  samples.set(id, loading);
  loading.catch(() => samples.delete(id));
  return loading;
}

async function find(id: string): Promise<Recording> {
  if (id.startsWith('sample')) return loadSample(id);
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
