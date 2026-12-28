import { useMemo, useState } from 'react';
import type { SavedRecording } from '../../../shared/api.ts';
import type { History, Report } from '../../../shared/engine.ts';
import { LIMITS } from '../../../shared/limits.ts';
import { api } from '../api.ts';
import { openCapture } from '../engine.ts';
import { COLUMNS, ROWS } from '../map.tsx';
import { type Recording, SAMPLES, useCapture, useLoad, useRecording } from '../load.ts';
import { Copy, Dialog, download, GapTable, Stat, Timeline, useTitle, Waiting } from '../parts.tsx';
import { go, Link } from '../router.tsx';
import { removeLocal, updateLocal } from '../store.ts';
import { count, day, explain, FORMATS, headline, lasted, percent, plural, size } from '../words.ts';

/** Everything a report says without the recording behind it, as shared links show it. */
export function ReportBody({ report, replay, history, generated }: { report: Report; replay?: string; history?: History | null; generated?: boolean }) {
  const timed = report.duration_ms > 0;
  return (
    <>
      <div className="wrap">
        <p className="lead">{explain(report, generated)}</p>
        <Timeline report={report} {...(history !== undefined && { history })} {...(replay && { onPick: (gap) => go(`${replay}?at=${gap.found_index}`), onMove: (index) => go(`${replay}?at=${index}`) })} />
        {history && <p className="legend"><span className="is-offer">Offers</span><span className="is-bid">Bids</span><span className="is-doubt">In doubt</span>Darker means more is resting there. Pick a moment to replay it.</p>}
      </div>
      <dl className="wrap stats">
        <Stat label="Messages received" value={count(report.received)} />
        {report.counts_missing
          ? <Stat label={report.missing_unit === 'updates' ? 'Updates missing' : 'Messages missing'} value={count(report.missing)} bad={report.missing > 0} />
          : <Stat label="Messages missing" value="Not numbered" />}
        {timed
          ? <Stat label="Longest doubt" value={report.longest_doubt_ms > 0 ? lasted(report.longest_doubt_ms) : 'None'} bad={report.longest_doubt_ms > 0} />
          : <Stat label="Messages in doubt" value={count(report.in_doubt)} bad={report.in_doubt > 0} />}
        <Stat label="Repeated or late" value={count(report.ignored)} />
      </dl>
      {report.unreadable > 0 && (
        <p className="wrap warn-note"><strong>{plural(report.unreadable, 'line')} could not be read.</strong> The first is line {count(report.first_unreadable_line!)}: {report.first_problem}</p>
      )}
      {report.gap_count > 0 && <GapTable report={report} {...(replay && { replay })} />}
    </>
  );
}

export function ReportPage({ id }: { id: string }) {
  const [loading, reload] = useRecording(id);
  useTitle(loading.state === 'ready' ? loading.value.name : 'Report');
  if (loading.state !== 'ready') return <Waiting what="Opening the recording" loading={loading} />;
  return <Loaded key={loading.value.report.market} recording={loading.value} reload={reload} />;
}

function Loaded({ recording, reload }: { recording: Recording; reload: () => void }) {
  const { report, local } = recording;
  const capture = useCapture(recording);
  const history = useMemo(() => (capture.state === 'ready' ? capture.value.history(COLUMNS, ROWS) ?? undefined : capture.state === 'failed' ? undefined : null), [capture]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'save' | 'delete' | null>(null);
  const attempt = async (what: string, work: () => Promise<unknown>) => {
    setBusy(what);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem((error as Error).message);
    }
    setBusy(null);
  };

  const exportSound = () => attempt('export', async () => {
    const capture = await openCapture(await recording.file(), report.market);
    download(capture.sound(), `${recording.name} (sound parts).${report.format === 'csv' ? 'csv' : 'jsonl'}`);
  });
  const exportAll = () => attempt('file', async () => {
    download((await recording.file()) as BlobPart, `${recording.name}.${report.format === 'csv' ? 'csv' : 'jsonl'}.gz`);
  });
  const chooseMarket = (market: string) => attempt('market', async () => {
    const other = (await openCapture(await recording.file(), market)).report();
    await updateLocal({ ...local!, market, report: other, saved_id: null });
    reload();
  });
  const remove = () => attempt('delete', async () => {
    if (recording.saved_id) await api.remove(recording.saved_id).catch((error) => { if (error.status !== 404) throw error; });
    if (local) await removeLocal(local.id);
    go('/recordings', true);
  });

  return (
    <>
      <div className="wrap title report-title">
        <div>
          <p className="crumb"><Link href="/recordings">Recordings</Link> / {recording.name}</p>
          <h1>{headline(report)}</h1>
        </div>
        <p className="actions">
          <Link className="button primary" href={`/recordings/${recording.id}/replay`}>Replay it</Link>
          <button type="button" className="button" disabled={busy !== null || report.trusted_through === null} onClick={exportSound}>Export the sound parts</button>
          {recording.place !== 'sample' && <button type="button" className="button" onClick={() => setDialog('save')}>{recording.saved_id ? 'Share' : 'Save or share'}</button>}
        </p>
      </div>
      {problem && <p className="wrap bad" role="alert">{problem}</p>}
      {local && report.markets.length > 1 && (
        <p className="wrap"><label className="field inline">Market<select value={report.market} disabled={busy !== null} onChange={(event) => chooseMarket(event.target.value)}>{report.markets.map((market) => <option key={market}>{market}</option>)}</select></label></p>
      )}
      <ReportBody report={report} generated={recording.place === 'sample'} replay={`/recordings/${recording.id}/replay`} {...(history !== undefined && { history })} />
      {recording.place === 'sample' ? (
        <div className="wrap foot-note">
          <p>This recording is generated. Its market moves by random steps. {SAMPLES.find((sample) => sample.id === recording.id)?.made}</p>
          <p>Other samples: {SAMPLES.filter((sample) => sample.id !== recording.id).map((sample, i) => <span key={sample.id}>{i > 0 && ', '}<Link href={`/recordings/${sample.id}`}>{sample.name.toLowerCase()}</Link></span>)}</p>
        </div>
      ) : (
        <div className="wrap foot-note">
          {local && local.drills > 0 && <p>{plural(local.drills, 'fault')} in this recording {local.drills === 1 ? 'was' : 'were'} made on purpose with the drill buttons.</p>}
          <p className="actions">
            <button type="button" className="button small" disabled={busy !== null} onClick={exportAll}>Download the capture</button>
            <button type="button" className="button small danger" onClick={() => setDialog('delete')}>Delete</button>
          </p>
        </div>
      )}
      <Dialog title={recording.saved_id ? 'Share this report' : 'Save online'} open={dialog === 'save'} onClose={() => setDialog(null)}>
        {recording.saved_id
          ? <Share id={recording.saved_id} />
          : <Save recording={recording} onSaved={reload} />}
      </Dialog>
      <Dialog title="Delete this recording?" open={dialog === 'delete'} onClose={() => setDialog(null)}>
        <p>{recording.saved_id && local ? 'It is deleted from this browser and from your saved recordings, and any shared link stops working.' : recording.saved_id ? 'It is deleted for good, and any shared link stops working.' : 'It is only in this browser, so it cannot be brought back.'}</p>
        <p className="actions"><button type="button" className="button danger" disabled={busy !== null} onClick={remove}>Delete it</button><button type="button" className="button" onClick={() => setDialog(null)}>Keep it</button></p>
        {problem && <p className="bad" role="alert">{problem}</p>}
      </Dialog>
    </>
  );
}

function Save({ recording, onSaved }: { recording: Recording; onSaved: () => void }) {
  const local = recording.local!;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (local.bytes > LIMITS.packedBytes)
    return <p>This recording is {size(local.bytes)} compressed, and the most that can be saved online is {size(LIMITS.packedBytes)}. It stays in this browser, where replay and export work as usual.</p>;
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const saved = await api.save(await recording.file(), recording.name, recording.report.market);
      await updateLocal({ ...local, saved_id: saved.id });
      onSaved();
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };
  return (
    <>
      <p>Saving uploads the capture ({size(local.bytes)}) so that you can share its report, or reach it from the API and your AI assistant.</p>
      <p>Only you can open it. It is deleted after 30 days.</p>
      <p className="actions"><button type="button" className="button primary" disabled={busy} onClick={save}>{busy ? 'Saving' : 'Save online'}</button></p>
      {problem && <p className="bad" role="alert">{problem}</p>}
    </>
  );
}

function Share({ id }: { id: string }) {
  const [saved, reload] = useLoad<SavedRecording>(() => api.find(id), id);
  const [problem, setProblem] = useState<string | null>(null);
  if (saved.state === 'loading') return <p role="status">Looking it up</p>;
  if (saved.state === 'failed') return <p role="alert">{saved.missing ? 'The saved copy has expired. Open the file again to save it once more.' : saved.message}</p>;
  const attempt = (work: Promise<unknown>) => work.then(reload, (error) => setProblem(error.message));
  const { share_token, expires_ms } = saved.value;
  const url = `${location.origin}/s/${share_token}`;
  return (
    <>
      {share_token ? (
        <>
          <p>Anyone with this link can read the report until {day(expires_ms)}. It shows no prices, and the capture stays private.</p>
          <p className="linkbox"><input readOnly aria-label="Link to the report" value={url} onFocus={(event) => event.target.select()} /><Copy text={url} label="Copy link" /></p>
          <p className="actions"><button type="button" className="button small" onClick={() => attempt(api.unshare(id))}>Turn the link off</button></p>
        </>
      ) : (
        <>
          <p>Make a link to the report. It shows the gaps and times but no prices, and the capture stays private.</p>
          <p className="actions"><button type="button" className="button primary" onClick={() => attempt(api.share(id))}>Make a link</button></p>
        </>
      )}
      {problem && <p className="bad" role="alert">{problem}</p>}
      <p className="quiet">Saved online until {day(expires_ms)}. Its id for the API is <span className="mono">{id}</span>.</p>
    </>
  );
}

export function SharedPage({ token }: { token: string }) {
  const [loading] = useLoad(() => api.shared(token), token);
  useTitle(loading.state === 'ready' ? loading.value.name : 'Shared report');
  if (loading.state !== 'ready') return <Waiting what="Opening the report" loading={loading} />;
  const { name, report, created_ms } = loading.value;
  return (
    <>
      <div className="wrap title report-title"><div><p className="crumb">{name}, shared report</p><h1>{headline(report)}</h1></div></div>
      <ReportBody report={report} />
      <p className="wrap foot-note">Checked on {day(created_ms)} by Sequence 106 from a {FORMATS[report.format]} capture. {percent(report.trusted_share)} of its {report.share_of === 'time' ? 'time' : 'messages'} can be trusted. <Link href="/">What is this?</Link></p>
    </>
  );
}
