import { useEffect, useRef, useState } from 'react';
import { pack } from '../../../shared/bytes.ts';
import { openCapture } from '../engine.ts';
import { Stat, Timeline, useTitle } from '../parts.tsx';
import { type Exchange, FEEDS, MAX_BYTES, type Progress, Recorder } from '../recorder.ts';
import { go, Link, setGuard } from '../router.tsx';
import { addLocal } from '../store.ts';
import { Strip, useDrawn } from '../samples.tsx';
import { count, headline, lasted, size } from '../words.ts';

export function RecordPage() {
  useTitle('Record a market');
  const [exchange, setExchange] = useState<Exchange>('coinbase');
  const [symbol, setSymbol] = useState(FEEDS.coinbase.markets[0]!);
  const [recorder, setRecorder] = useState<Recorder | null>(null);
  if (recorder) return <Live recorder={recorder} onEnd={() => setRecorder(null)} />;
  return (
    <>
      <div className="wrap title"><h1>Record a market</h1></div>
      <form className="wrap start" onSubmit={(event) => { event.preventDefault(); setRecorder(new Recorder({ exchange, symbol }, () => {})); }}>
        <div className="fields">
          <label className="field">Exchange
            <select value={exchange} onChange={(event) => { const next = event.target.value as Exchange; setExchange(next); setSymbol(FEEDS[next].markets[0]!); }}>
              {Object.entries(FEEDS).map(([id, feed]) => <option key={id} value={id}>{feed.name}</option>)}
            </select>
          </label>
          <label className="field">Market
            <select value={symbol} onChange={(event) => setSymbol(event.target.value)}>{FEEDS[exchange].markets.map((market) => <option key={market}>{market}</option>)}</select>
          </label>
          <button type="submit" className="button primary">Start recording</button>
        </div>
        <div>
          <p><strong>{exchange === 'coinbase' ? 'Coinbase numbers every message, so a gap shows exactly what was lost.'
            : exchange === 'binance' ? 'Binance numbers every update, so a gap shows exactly what was lost. It is blocked in some countries.'
            : 'Kraken sends checksums, not numbers. They cover the ten best prices a side, so a loss deeper in the book can go unseen.'}</strong></p>
          <p>The exchange sends its public feed straight to this tab. You need no account, and the recording stays in this browser, up to {size(MAX_BYTES)}. While it runs you can lose messages on purpose.</p>
        </div>
      </form>
      <Finished />
    </>
  );
}

/** What a recording turns into, shown before there is one. */
function Finished() {
  const drawn = useDrawn('sample-drop');
  return (
    <section className="wrap section finished">
      <h2>What you get when you stop</h2>
      <p>{drawn.state === 'ready' && <strong>{headline(drawn.value.recording.report)}. </strong>}The market you recorded, with every doubtful stretch marked. This one is a generated sample whose connection dropped for 31 seconds. <Link href="/recordings/sample-drop">Open its report</Link></p>
      <Strip drawn={drawn} />
    </section>
  );
}

function Live({ recorder: { market }, onEnd }: { recorder: Recorder; onEnd: () => void }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const running = useRef<Recorder | null>(null);
  const feed = FEEDS[market.exchange];

  useEffect(() => {
    const recorder = new Recorder(market, setProgress);
    running.current = recorder;
    recorder.start().catch((error) => setProblem(error.message));
    const leaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', leaving);
    setGuard(() => window.confirm('Leave and lose this recording?'));
    return () => {
      recorder.stop();
      window.removeEventListener('beforeunload', leaving);
      setGuard(null);
    };
  }, [market]);

  async function finish() {
    const { text, drills } = running.current!.stop();
    if (text === '') return onEnd();
    setSaving(true);
    try {
      const packed = await pack(text);
      const report = (await openCapture(packed)).report();
      if (report.messages === 0) throw new Error('The exchange sent no order book messages.');
      const id = await addLocal({ name: `${market.symbol}, ${report.duration_ms > 0 ? lasted(report.duration_ms) : 'short'}`, source: 'recorded', created_ms: Date.now(), market: report.market, bytes: packed.length, report, drills, saved_id: null }, packed);
      setGuard(null);
      go(`/recordings/${id}`);
    } catch (error) {
      setProblem((error as Error).message);
      setSaving(false);
    }
  }

  const report = progress?.report;
  const seconds = progress?.seconds ?? [];
  const most = Math.max(1, ...seconds.map((second) => second.messages));
  const last = report?.gaps.at(-1);
  const recording = progress?.state === 'recording';
  const state = progress?.state === 'full' ? 'Stopped' : !progress || progress.state === 'connecting' ? 'Connecting' : progress.state === 'reconnecting' ? 'Reconnecting'
    : !report || report.messages === 0 ? 'Waiting' : report.ends === 'trusted' ? 'Trusted' : 'In doubt';

  return (
    <>
      <div className="wrap title">
        <div><h1>{market.symbol}</h1><p className="quiet">{feed.name}, straight to this browser tab. Keep the tab open.</p></div>
        <p className="actions"><button type="button" className="button primary" disabled={saving} onClick={finish}>{saving ? 'Checking' : progress?.bytes ? 'Stop and check' : 'Cancel'}</button></p>
      </div>
      {(problem ?? progress?.problem) && <p className="wrap bad" role="alert">{problem ?? progress?.problem}</p>}
      {progress?.state === 'full' && <p className="wrap" role="alert"><strong>The recording is full at {size(progress.bytes)}.</strong> Stop and check it to keep it.</p>}
      <div className="wrap live-map">
        {progress?.drawn ? <Timeline report={progress.drawn.report} history={progress.drawn.history} /> : <div className="bar map" role="status"><span className="hidden">Waiting for the first messages</span></div>}
      </div>
      <div className="wrap">
        <div className="pulse" role="img" aria-label="Messages received each second. Seconds in which a gap was found are pink.">
          {Array.from({ length: 72 }, (_, i) => seconds[i - (72 - seconds.length)]).map((second, i) => (
            <span key={i} className={second?.gap ? 'gap' : undefined} style={{ height: second ? `${Math.max(2, (second.messages / most) * 100)}%` : '0' }} />
          ))}
        </div>
        <div className="scale mono"><span>72 seconds ago</span><span>now</span></div>
      </div>
      <dl className="wrap stats">
        <Stat label="Messages received" value={count(report?.received ?? 0)} />
        <Stat label="Recorded" value={size(progress?.bytes ?? 0)} />
        <Stat label="Gaps so far" value={count(report?.gap_count ?? 0)} bad={(report?.gap_count ?? 0) > 0} />
        <Stat label="Book right now" value={<span role="status" data-testid="state">{state}</span>} bad={state === 'In doubt' || state === 'Reconnecting'} />
      </dl>
      <div className="wrap drill">
        <div>
          <h2>Try it on purpose</h2>
          <p>{last
            ? last.repaired_index === null ? 'A gap is open. Sequence 106 has asked the exchange for a new snapshot, and every price stays in doubt until it arrives.' : `The last gap was repaired by a new snapshot after ${lasted(Math.max(0, last.repaired_ms! - last.start_ms))}.`
            : 'Make a fault and watch it being caught. The report will say that you made it.'}</p>
        </div>
        <p className="actions">
          <button type="button" className="button" disabled={!recording || !report?.messages} onClick={() => running.current?.lose()}>{feed.loseFor ? 'Lose a second of messages' : 'Lose one message'}</button>
          <button type="button" className="button" disabled={!recording || !report?.messages} onClick={() => running.current?.dropConnection()}>Drop the connection</button>
        </p>
      </div>
    </>
  );
}
