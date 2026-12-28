// Takes a capture from the visitor, checks it in this tab and opens its report.
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { isGzip, pack } from '../../shared/bytes.ts';
import { LIMITS } from '../../shared/limits.ts';
import { openCapture } from './engine.ts';
import { go, Link } from './router.tsx';
import { addLocal } from './store.ts';
import { size } from './words.ts';

async function keep(file: File): Promise<string> {
  if (file.size > LIMITS.browserBytes) throw new Error(`That file is ${size(file.size)}. The largest is ${size(LIMITS.browserBytes)}.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const report = (await openCapture(bytes).catch((error) => {
    throw isGzip(bytes) && error instanceof TypeError ? new Error('That gzip file is damaged or incomplete.') : error;
  })).report();
  if (report.messages === 0)
    throw new Error(report.first_problem ? `No order book messages were found. Line ${report.first_unreadable_line}: ${report.first_problem}` : 'No order book messages were found in that file.');
  const packed = isGzip(bytes) ? bytes : await pack(bytes);
  return addLocal({
    name: file.name.replace(/(\.(jsonl?|ndjson|csv|txt|log))?(\.gz)?$/i, '').slice(0, 80) || 'Recording',
    source: 'uploaded', created_ms: Date.now(), market: report.market, bytes: packed.length, report, drills: 0, saved_id: null,
  }, packed);
}

export function OpenFile() {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function take(file: File | undefined) {
    if (!file || busy) return;
    setProblem(null);
    setBusy(`Checking ${file.name}`);
    try {
      go(`/recordings/${await keep(file)}`);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(null);
    }
  }
  // A file let go beside the box must not replace the page.
  useEffect(() => {
    const stay = (event: Event) => event.preventDefault();
    window.addEventListener('dragover', stay);
    window.addEventListener('drop', stay);
    return () => {
      window.removeEventListener('dragover', stay);
      window.removeEventListener('drop', stay);
    };
  }, []);
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer.files[0]);
  };
  return (
    <div className={over ? 'drop over' : 'drop'} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <button type="button" className="button primary" disabled={busy !== null} onClick={() => picker.current?.click()}>Open a file</button>
      {over ? <p><strong>Let go to check it.</strong></p>
        : busy ? <p role="status"><strong>{busy}</strong></p>
        : problem ? <p role="alert" className="bad"><strong>{problem}</strong></p>
        : <p><strong>Or drop a capture here.</strong> Coinbase, Binance or Kraken messages, one a line, or <Link href="/api#csv">a CSV</Link>. Gzipped or not, up to {size(LIMITS.browserBytes)}. It is checked in this browser and not uploaded.</p>}
      <input ref={picker} type="file" hidden data-testid="file" onChange={(event) => { take(event.target.files?.[0]); event.target.value = ''; }} />
    </div>
  );
}
