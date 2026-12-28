import type { RecordingSummary } from '../../../shared/api.ts';
import type { Report } from '../../../shared/engine.ts';
import { api } from '../api.ts';
import { SAMPLES, useLoad } from '../load.ts';
import { OpenFile } from '../open-file.tsx';
import { useTitle } from '../parts.tsx';
import { Link } from '../router.tsx';
import { Strip, useDrawn } from '../samples.tsx';
import { listLocal, type LocalRecording } from '../store.ts';
import { count, day, FORMATS, verdict } from '../words.ts';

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

function Sample({ id, name, made }: { id: string; name: string; made: string }) {
  const drawn = useDrawn(id, 200, 40);
  const report = drawn.state === 'ready' ? drawn.value.recording.report : null;
  return (
    <li>
      <div>
        <h3><Link href={`/recordings/${id}`}>{name}</Link></h3>
        <p>{made}</p>
        <p className="quiet">{report ? <><Verdict report={report} />, {count(report.messages)} messages in {FORMATS[report.format]} format</> : 'Checking'}</p>
      </div>
      <Strip drawn={drawn} />
    </li>
  );
}

export function Recordings() {
  useTitle('Recordings');
  const [local] = useLoad<LocalRecording[]>(listLocal, 'local');
  const [online] = useLoad(api.list, 'online');
  const mine = local.state === 'ready' ? local.value : [];
  const alsoHere = new Set(mine.map((row) => row.saved_id));
  const elsewhere = online.state === 'ready' ? online.value.filter((row) => !alsoHere.has(row.id)) : [];

  return (
    <>
      <div className="wrap title">
        <h1>Recordings</h1>
        <p className="actions"><Link className="button" href="/record">Record a market</Link></p>
      </div>
      <div className="wrap"><OpenFile /></div>
      <section className="wrap section scroll">
        <h2>Yours</h2>
        {mine.length + elsewhere.length > 0 ? (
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
            </tbody>
          </table>
        ) : local.state !== 'failed' && <p className="quiet">{local.state === 'loading' ? 'Looking in this browser' : 'None yet. What you open or record is listed here, and stays in this browser.'}</p>}
        {local.state === 'failed' && <p className="bad" role="alert">This browser will not let Sequence 106 keep recordings. A private window can cause that.</p>}
        {online.state === 'failed' && <p className="quiet">Recordings saved online are not shown. {online.message}</p>}
      </section>
      <section className="wrap section">
        <h2>Samples to try</h2>
        <p>All five are generated, not recorded from an exchange. Each has a fault made on purpose, except the last.</p>
        <ul className="samples">{SAMPLES.map((sample) => <Sample key={sample.id} {...sample} />)}</ul>
      </section>
    </>
  );
}
