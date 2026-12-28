import { type DragEvent, useRef, useState } from 'react';
import type { RecordingSummary } from '../../../shared/api.ts';
import { isGzip, pack } from '../../../shared/bytes.ts';
import type { Report } from '../../../shared/engine.ts';
import { LIMITS } from '../../../shared/limits.ts';
import { api } from '../api.ts';
import { openCapture } from '../engine.ts';
import { loadSample, SAMPLE_NAME, useLoad } from '../load.ts';
import { useTitle } from '../parts.tsx';
import { go, Link } from '../router.tsx';
import { addLocal, listLocal, type LocalRecording } from '../store.ts';
import { count, day, FORMATS, size, verdict } from '../words.ts';

export function Verdict({ report }: { report: Report }) {
  const { text, tone } = verdict(report);
  return <strong className={tone}>{text}</strong>;
}

function Online({ row }: { row: RecordingSummary }) {
  const complete = row.gap_count === 0;
  return <strong className={complete ? 'good' : 'bad'}>{complete ? 'Complete' : `${count(row.gap_count)} ${row.gap_count === 1 ? 'gap' : 'gaps'}`}</strong>;
}

const Row = ({ href, name, source, amount, kept, result }: { href: string; name: string; source: string; amount: string; kept: string; result: React.ReactNode }) => (
  <tr>
    <th scope="row"><Link href={href}>{name}</Link></th><td>{source}</td><td>{amount}</td><td>{kept}</td><td>{result}</td>
  </tr>
);

export function Recordings() {
  useTitle('Recordings');
  const [local] = useLoad<LocalRecording[]>(listLocal, 'local');
  const [online] = useLoad(api.list, 'online');
  const [sample] = useLoad(loadSample, 'sample');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function take(file: File | undefined) {
    if (!file || busy) return;
    setProblem(null);
    setBusy(`Checking ${file.name}`);
    try {
      if (file.size > LIMITS.browserBytes) throw new Error(`That file is ${size(file.size)}. The largest is ${size(LIMITS.browserBytes)}.`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const report = (await openCapture(bytes).catch((error) => {
        throw isGzip(bytes) && error instanceof TypeError ? new Error('That gzip file is damaged or incomplete.') : error;
      })).report();
      if (report.messages === 0)
        throw new Error(report.first_problem ? `No order book messages were found. Line ${report.first_unreadable_line}: ${report.first_problem}` : 'No order book messages were found in that file.');
      const packed = isGzip(bytes) ? bytes : await pack(bytes);
      const id = await addLocal({
        name: file.name.replace(/(\.(jsonl?|ndjson|csv|txt|log))?(\.gz)?$/i, '').slice(0, 80) || 'Recording',
        source: 'uploaded', created_ms: Date.now(), market: report.market, bytes: packed.length, report, drills: 0, saved_id: null,
      }, packed);
      go(`/recordings/${id}`);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(null);
    }
  }
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer.files[0]);
  };

  const mine = local.state === 'ready' ? local.value : [];
  const alsoHere = new Set(mine.map((row) => row.saved_id));
  const elsewhere = online.state === 'ready' ? online.value.filter((row) => !alsoHere.has(row.id)) : [];

  return (
    <>
      <div className="wrap title">
        <h1>Recordings</h1>
        <p className="actions"><Link className="button" href="/record">Record a market</Link><button type="button" className="button primary" disabled={busy !== null} onClick={() => picker.current?.click()}>Open a file</button></p>
        <input ref={picker} type="file" hidden data-testid="file" onChange={(event) => { take(event.target.files?.[0]); event.target.value = ''; }} />
      </div>
      <div className="wrap">
        <div className={over ? 'drop over' : 'drop'} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
          {busy ? <p role="status"><strong>{busy}</strong></p> : problem ? <p role="alert" className="bad"><strong>{problem}</strong></p> : <p><strong>Drop a capture here.</strong> Coinbase, Binance or Kraken messages, one a line, or <Link href="/api#csv">a CSV</Link>. Gzipped or not, up to {size(LIMITS.browserBytes)}. It is checked in this browser and not uploaded.</p>}
        </div>
      </div>
      <div className="wrap section scroll">
        <table className="table recordings">
          <thead><tr><th scope="col">Name</th><th scope="col">Source</th><th scope="col">Messages</th><th scope="col">Kept</th><th scope="col">Result</th></tr></thead>
          <tbody>
            {mine.map((row) => (
              <Row key={row.id} href={`/recordings/${row.id}`} name={row.name} source={`${FORMATS[row.report.format]}, ${row.source}`} amount={count(row.report.messages)}
                kept={row.saved_id ? 'This browser and online' : 'This browser'} result={<Verdict report={row.report} />} />
            ))}
            {elsewhere.map((row) => (
              <Row key={row.id} href={`/recordings/${row.id}`} name={row.name} source={FORMATS[row.format]} amount={count(row.messages)} kept={`Online until ${day(row.expires_ms)}`} result={<Online row={row} />} />
            ))}
            {sample.state === 'ready' && (
              <Row href="/recordings/sample" name={SAMPLE_NAME} source="Made up" amount={count(sample.value.report.messages)} kept="Always here" result={<Verdict report={sample.value.report} />} />
            )}
          </tbody>
        </table>
        {local.state === 'failed' && <p className="bad" role="alert">This browser will not let Sequence 106 keep recordings. A private window can cause that.</p>}
        {online.state === 'failed' && <p className="quiet">Recordings saved online are not shown. {online.message}</p>}
      </div>
    </>
  );
}
