import { type FormEvent, useEffect, useMemo, useState } from 'react';
import type { Capture, Message } from '../../../shared/engine.ts';
import { type Recording, useCapture, useRecording } from '../load.ts';
import { COLUMNS, ROWS } from '../map.tsx';
import { Ladder, Timeline, useTitle, Waiting } from '../parts.tsx';
import { go, Link, useQuery } from '../router.tsx';
import { count, offset, plural } from '../words.ts';

export function ReplayPage({ id }: { id: string }) {
  const [loading] = useRecording(id);
  useTitle(loading.state === 'ready' ? `Replay ${loading.value.name}` : 'Replay');
  if (loading.state !== 'ready') return <Waiting what="Opening the recording" loading={loading} />;
  return <Opened recording={loading.value} />;
}

function Opened({ recording }: { recording: Recording }) {
  const capture = useCapture(recording);
  if (capture.state !== 'ready') return <Waiting what="Rebuilding the book" loading={capture} />;
  return <Player recording={recording} capture={capture.value} />;
}

const said = (message: Message) => {
  if (message.kind === 'snapshot') return `Snapshot, ${plural(message.change_count, 'level')}`;
  if (message.kind === 'other') return 'Nothing for this book';
  const [change] = message.changes;
  const what = `${change!.side === 'bid' ? 'Bid' : 'Offer'} ${change!.price} ${change!.absolute ? (change!.size === '0' ? 'removed' : `now ${change!.size}`) : change!.size.startsWith('-') ? change!.size.replace('-', '− ') : `+ ${change!.size}`}`;
  return message.change_count > 1 ? `${what} and ${count(message.change_count - 1)} more` : what;
};

function Player({ recording, capture }: { recording: Recording; capture: Capture }) {
  const { report } = recording;
  const last = report.messages - 1;
  const history = useMemo(() => capture.history(COLUMNS, ROWS) ?? undefined, [capture]);
  const query = useQuery();
  const asked = Number(query.get('at') ?? 0);
  const at = Number.isInteger(asked) ? Math.min(Math.max(asked, 0), last) : 0;
  const [playing, setPlaying] = useState(false);
  const [wanted, setWanted] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const move = (index: number) => go(`/recordings/${recording.id}/replay?at=${Math.min(Math.max(index, 0), last)}`, true);

  useEffect(() => {
    if (!playing) return;
    if (at >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => move(at + 1), 120);
    return () => clearTimeout(timer);
  });

  const view = capture.book(at, 100)!;
  const { message, trusted } = view;
  const near = capture.messages(Math.max(0, Math.min(at - 3, last - 7)), 8);
  const timed = report.duration_ms > 0;
  const time = (m: Message) => (timed ? offset(m.time_ms - report.start_ms) : `#${count(m.index)}`);
  const numbered = report.format !== 'kraken';
  const nextGap = report.gaps.find((gap) => gap.found_index > at) ?? report.gaps[0];
  const gapHere = report.gaps.findLast((gap) => gap.found_index <= at && (gap.repaired_index === null || gap.repaired_index > at));

  const jump = (event: FormEvent) => {
    event.preventDefault();
    const number = Number(wanted.replaceAll(',', ''));
    if (!Number.isInteger(number) || number < 0 || wanted.trim() === '') return setAnswer('Type a whole number.');
    const found = capture.find(number);
    setPlaying(false);
    if (found.index !== null) {
      setAnswer(null);
      move(found.index);
    } else if (found.gap) {
      setAnswer(`${count(number)} never arrived. This is the message that showed it.`);
      move(found.gap.found_index);
    } else {
      setAnswer(`${count(number)} is not in this recording.`);
    }
  };

  return (
    <>
      <div className="wrap title replay-title">
        <div>
          <p className="crumb"><Link href="/recordings">Recordings</Link> / <Link href={`/recordings/${recording.id}`}>{recording.name}</Link></p>
          <h1 className="modest">{report.market === 'CSV' ? 'Replay' : report.market} <span className="quiet mono">{timed ? time(message) : ''}</span></h1>
        </div>
        <p className="actions">
          <button type="button" className="button" disabled={at === 0} onClick={() => { setPlaying(false); move(at - 1); }}>Previous</button>
          <button type="button" className="button" onClick={() => { if (at >= last) move(0); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</button>
          <button type="button" className="button" disabled={at === last} onClick={() => { setPlaying(false); move(at + 1); }}>Next</button>
          {nextGap && <button type="button" className="button primary" onClick={() => { setPlaying(false); setAnswer(null); move(nextGap.found_index); }}>{nextGap.found_index > at ? 'Next gap' : 'First gap'}</button>}
        </p>
      </div>
      <div className="wrap">
        <Timeline report={report} at={timed ? message.time_ms - report.start_ms : at} onPick={(gap) => move(gap.found_index)} {...(history && { history })} onMove={(index) => { setPlaying(false); move(index); }} />
        <input type="range" className="scrub" aria-label="Message" min={0} max={last} value={at} onChange={(event) => { setPlaying(false); move(Number(event.target.value)); }} />
      </div>
      <div className="wrap replay">
        <div className="messages">
          <table className="table">
            <thead><tr><th scope="col">{timed ? 'Time' : 'Place'}</th>{numbered && <th scope="col">Number</th>}<th scope="col">Message</th></tr></thead>
            <tbody>
              {near.map((m) => (
                <tr key={m.index} className={`${m.outcome} ${m.index === at ? 'here' : ''}`} aria-current={m.index === at || undefined} onClick={() => { setPlaying(false); move(m.index); }}>
                  <td className="mono">{time(m)}</td>
                  {numbered && <td className="mono">{m.last}</td>}
                  <td>{said(m)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {numbered && (
            <form className="jump" onSubmit={jump}>
              <label className="field inline">Go to number<input inputMode="numeric" value={wanted} onChange={(event) => setWanted(event.target.value)} placeholder={String(message.last)} /></label>
              <button type="submit" className="button">Go</button>
            </form>
          )}
          {answer && <p role="status" className="bad">{answer}</p>}
        </div>
        <div>
          <p aria-live="polite" className={`state ${trusted ? 'good' : 'bad'}`}>
            {trusted ? 'You can trust this book.'
              : !gapHere || gapHere.cause === 'no_snapshot' || !view.last_trusted_book ? 'No snapshot has arrived yet, so nothing here can be trusted.'
              : gapHere.cause === 'missing' ? `${plural(gapHere.count!, report.missing_unit === 'updates' ? 'update' : 'message')} never arrived. Every price is in doubt until the next snapshot.`
              : gapHere.cause === 'restart' ? 'The connection dropped. Every price is in doubt until the next snapshot.'
              : gapHere.cause === 'checksum' ? 'The exchange’s checksum disagrees with this book. Every price is in doubt until the next snapshot.'
              : gapHere.cause === 'unreadable' ? 'Part of a message could not be read. Every price is in doubt until the next snapshot.'
              : 'A level would have gone below zero, so something is missing. Every price is in doubt until the next snapshot.'}
          </p>
          <div className="books">
            <Ladder title={trusted ? 'The book' : 'If you carry on anyway'} book={view.book} tone={trusted ? 'plain' : 'bad'} />
            {view.last_trusted_book && <Ladder title="The last book you can trust" book={view.last_trusted_book} tone="plain" {...(numbered && { note: `As it stood after ${count(view.trusted_through!)}.` })} />}
          </div>
        </div>
      </div>
    </>
  );
}
