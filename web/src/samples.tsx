// The made-up recordings anyone can open, and pictures of them.
import { count, lasted, offset, plural } from './words.ts';
import type { Gap, History } from '../../shared/engine.ts';
import { openCapture } from './engine.ts';
import { loadSample, type Loading, type Recording, useLoad } from './load.ts';
import { COLUMNS, ROWS } from './map.tsx';
import { Timeline } from './parts.tsx';
import { go, Link } from './router.tsx';

export interface Drawn { recording: Recording; history: History | undefined }

/** A sample with its market worked out, at the detail its picture has room for. */
export const useDrawn = (id: string, columns = COLUMNS, rows = ROWS): Loading<Drawn> =>
  useLoad(async () => {
    const recording = await loadSample(id);
    const capture = await openCapture(await recording.file());
    return { recording, history: capture.history(columns, rows) ?? undefined };
  }, id)[0];

/** What one gap did, short enough to stand under it. */
export function damage(gap: Gap): string {
  if (gap.price_error && gap.price_error !== '0') return `Best price off by ${gap.price_error}`;
  if (gap.levels_wrong) return `${plural(gap.levels_wrong, 'level')} wrong`;
  return 'Nothing wrong by the end';
}

/** The market from one edge of the window to the other, with each gap explained where it is. */
export function WideMarket({ id }: { id: string }) {
  const drawn = useDrawn(id);
  if (drawn.state === 'failed') return <p className="wrap bad" role="alert">{drawn.message}</p>;
  if (drawn.state === 'loading') return <div className="wide"><div className="bar map" role="status"><span className="hidden">Drawing the market</span></div></div>;
  const { recording: { report }, history } = drawn.value;
  const replay = `/recordings/${id}/replay`;
  return (
    <div className="wide">
      <Timeline report={report} {...(history && { history })} onPick={(gap) => go(`${replay}?at=${gap.found_index}`)} onMove={(index) => go(`${replay}?at=${index}`)} />
      <ol className="notes">
        {report.gaps.map((gap) => {
          const from = gap.start_ms - report.start_ms;
          return (
            <li key={gap.found_index} style={{ left: `${(from / report.duration_ms) * 100}%` }}>
              <Link href={`${replay}?at=${gap.found_index}`}>{plural(gap.count!, 'message')} lost at <span className="mono">{offset(from)}</span></Link>
              <span>In doubt for {lasted(gap.repaired_ms! - gap.start_ms)}. {damage(gap)}.</span>
            </li>
          );
        })}
      </ol>
      <p className="wrap legend"><span className="is-offer">Offers</span><span className="is-bid">Bids</span><span className="is-doubt">In doubt</span>{count(report.messages)} messages. Darker means more is resting there. Pick any moment to replay it.</p>
    </div>
  );
}

/** The market of one sample, as a picture. */
export function Strip({ drawn }: { drawn: Loading<Drawn> }) {
  if (drawn.state === 'failed') return <p className="bad" role="alert">{drawn.message}</p>;
  if (drawn.state === 'loading') return <div className="bar map" />;
  const { recording, history } = drawn.value;
  return <Timeline report={recording.report} {...(history && { history })} />;
}
