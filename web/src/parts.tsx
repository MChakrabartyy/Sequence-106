import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { Book, Gap, History, Report } from '../../shared/engine.ts';
import type { Loading } from './load.ts';
import { MarketMap } from './map.tsx';
import { Link } from './router.tsx';
import { count, lasted, offset, plural } from './words.ts';

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title === '' ? 'Sequence 106: find the market message you never received' : `${title} · Sequence 106`;
  }, [title]);
}

export function Waiting({ what, loading }: { what: string; loading: Exclude<Loading<unknown>, { state: 'ready' }> }) {
  if (loading.state === 'loading') return <p className="wrap waiting" role="status">{what}</p>;
  return (
    <div className="wrap section" role="alert">
      <h1>{loading.missing ? 'Nothing here' : 'That did not work'}</h1>
      <p className="lead">{loading.message}</p>
      <p className="actions"><Link className="button" href="/recordings">Go to recordings</Link></p>
    </div>
  );
}

export function Stat({ label, value, bad }: { label: string; value: ReactNode; bad?: boolean }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd className={bad ? 'bad' : undefined}>{value}</dd>
    </div>
  );
}

/** The whole recording as one bar, with the doubtful stretches cut out of it. */
export function Timeline({ report, at, onPick, history, onMove }: {
  report: Report; at?: number; onPick?: (gap: Gap) => void;
  /** Draws the market itself. Null means that it is still being worked out. */
  history?: History | null; onMove?: (index: number) => void;
}) {
  const [under, setUnder] = useState<number | null>(null);
  const timed = report.duration_ms > 0;
  const total = Math.max(1, timed ? report.duration_ms : report.messages);
  const place = (gap: Gap) => {
    const from = timed ? gap.start_ms - report.start_ms : gap.found_index;
    const to = timed ? (gap.repaired_ms ?? report.end_ms) - report.start_ms : (gap.repaired_index ?? report.messages);
    const left = Math.min(99.6, Math.max(0, (from / total) * 100));
    return { left: `${left}%`, width: `${Math.max(0.4, Math.min(100 - left, ((to - from) / total) * 100))}%` };
  };
  const nothing = report.trusted_through === null;
  const columns = history?.columns ?? [];
  const columnAt = (event: MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(Math.max(Math.floor(((event.clientX - box.left) / box.width) * columns.length), 0), columns.length - 1);
  };
  const pointed = under === null ? undefined : columns[under];
  return (
    <div className="timeline">
      {history && <div className="prices mono" aria-hidden="true">{aligned([shorter(history.high), shorter(history.low)]).map((price) => <span key={price}>{price}</span>)}</div>}
      <div className={`bar${nothing ? ' doubt' : ''}${history !== undefined ? ' map' : ''}`} onPointerMove={(event) => { if (columns.length > 0 && event.pointerType === 'mouse') setUnder(columnAt(event)); }} onPointerLeave={() => setUnder(null)} onClick={(event) => {
        if (columns.length === 0 || !onMove || (event.target as Element).closest('button')) return;
        onMove(columns[columnAt(event)]!.at);
      }} role="group" aria-label={nothing ? 'Nothing in this recording can be trusted' : `Timeline with ${plural(report.gap_count, 'doubtful stretch', 'doubtful stretches')}`}>
        {history && <MarketMap history={history} />}
        {!nothing && report.gaps.map((gap, i) =>
          onPick ? (
            <button key={gap.found_index + gap.cause} type="button" className="doubt" style={place(gap)} onClick={() => onPick(gap)} aria-label={`Go to gap ${i + 1}`} />
          ) : (
            <span key={gap.found_index + gap.cause} className="doubt" style={place(gap)} />
          ),
        )}
        {pointed && (
          <div className={`readout mono${under! > columns.length / 2 ? ' before' : ''}`} aria-hidden="true" style={{ left: `${((under! + 0.5) / columns.length) * 100}%` }}>
            <dl>
              <dt>{timed ? 'Time' : 'Message'}</dt><dd>{timed ? offset(((under! + 0.5) / columns.length) * total) : count(pointed.at)}</dd>
              <dt>Offer</dt><dd>{pointed.offer ?? 'none'}</dd>
              <dt>Bid</dt><dd>{pointed.bid ?? 'none'}</dd>
            </dl>
            {!pointed.trusted && <p>In doubt</p>}
          </div>
        )}
        {at !== undefined && <span className="needle" style={{ left: `${(at / total) * 100}%` }} />}
      </div>
      <div className="scale mono" aria-hidden="true">
        {[0, 0.5, 1].map((part) => <span key={part}>{timed ? offset(Math.round((total * part) / 1000) * 1000) : count(Math.round(total * part))}</span>)}
      </div>
    </div>
  );
}

/** Prices beside the map do not need more than six digits. */
const shorter = (price: string) => (price.length > 7 ? String(Number(Number(price).toPrecision(6))) : price);

/** Pads prices to the same number of decimals, so that a column lines up. */
const aligned = (prices: string[]) => {
  const decimals = Math.max(0, ...prices.map((price) => (price.split('.')[1] ?? '').length));
  return prices.map((price) => {
    const [whole = '', part = ''] = price.split('.');
    return decimals ? `${whole}.${part.padEnd(decimals, '0')}` : whole;
  });
};

export function Ladder({ title, book, tone, note, against, depth = 8 }: {
  title: string; book: Book; tone: 'good' | 'bad' | 'plain'; note?: ReactNode; against?: Book; depth?: number;
}) {
  const offers = book.offers.slice(0, depth).reverse();
  const bids = book.bids.slice(0, depth);
  const prices = aligned([...offers, ...bids].map(([price]) => price));
  const most = Math.max(...[...offers, ...bids].map(([, size]) => Number(size)), Number.MIN_VALUE);
  // Only the example knows what the market really was.
  const real = against && new Map([...against.bids, ...against.offers]);
  const spread = book.spread === null ? null : Number(book.spread);
  return (
    <section className={`ladder ${tone}`}>
      <header>
        <h2>{title}</h2>
        <p><span>{spread !== null && spread <= 0 ? 'Crossed by' : 'Spread'}</span><strong>{spread === null ? 'None yet' : spread < 0 ? book.spread!.slice(1) : book.spread}</strong></p>
      </header>
      {prices.length === 0 ? <p className="quiet">The book is empty.</p> : (
        <table>
          <thead className="hidden"><tr><th scope="col">Side</th><th scope="col">Price</th><th scope="col">Size</th></tr></thead>
          <tbody>
            {[...offers.map((level) => ['offer', level] as const), ...bids.map((level) => ['bid', level] as const)].map(([side, [price, size]], i) => {
              const wrong = real !== undefined && real.get(price) !== size;
              return (
                <tr key={side + price} className={i === offers.length && i > 0 ? 'touch' : undefined}>
                  <th scope="row" className="hidden">{side === 'bid' ? 'Bid' : 'Offer'}</th>
                  <td className="mono">{prices[i]}</td>
                  <td className="level"><span className={wrong ? 'wrong' : side} style={{ width: `${Math.max(0.5, (Number(size) / most) * 100)}%` }} /></td>
                  <td className="mono size">{size}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {note && <p className="quiet">{note}</p>}
    </section>
  );
}

export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !element.current?.open) element.current?.showModal();
    if (!open) element.current?.close();
  }, [open]);
  return (
    <dialog ref={element} onClose={onClose} aria-label={title} onClick={(event) => event.target === element.current && onClose()}>
      {open && (
        <div>
          <header><h2>{title}</h2><button type="button" className="close" onClick={onClose} aria-label="Close">×</button></header>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="button small" onClick={() =>
      navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }, () => {})}>
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  );
}

export function download(content: BlobPart, name: string) {
  const address = URL.createObjectURL(new Blob([content]));
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}

export function GapTable({ report, replay }: { report: Report; replay?: string }) {
  const timed = report.duration_ms > 0;
  const [all, setAll] = useState(false);
  const shown = all ? report.gaps : report.gaps.slice(0, 25);
  return (
    <section className="wrap section">
      <h2>{report.gap_count === 1 ? 'The gap' : `The ${count(report.gap_count)} gaps`}</h2>
      <div className="scroll">
        <table className="table gaps">
          <thead><tr><th scope="col">At</th><th scope="col">What happened</th>{report.counts_missing && <th scope="col">Missing</th>}<th scope="col">In doubt for</th><th scope="col">Wrong by the end</th></tr></thead>
          <tbody>
            {shown.map((gap) => {
              const at = timed ? offset(gap.start_ms - report.start_ms) : `#${count(gap.found_index)}`;
              return (
                <tr key={gap.found_index + gap.cause}>
                  <th scope="row" className="mono">{replay ? <Link href={`${replay}?at=${gap.found_index}`}>{at}</Link> : at}</th>
                  <td><Happened gap={gap} /></td>
                  {report.counts_missing && <td>{gap.count === undefined ? 'Not known' : count(gap.count)}</td>}
                  <td>{timed ? lasted(Math.max(0, (gap.repaired_ms ?? report.end_ms) - gap.start_ms)) : plural((gap.repaired_index ?? report.messages) - gap.found_index, 'message')}</td>
                  <td><Damage gap={gap} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!all && report.gaps.length > shown.length && <p className="actions"><button type="button" className="button" onClick={() => setAll(true)}>Show {report.gap_count > report.gaps.length ? `the first ${count(report.gaps.length)}` : 'all of them'}</button></p>}
    </section>
  );
}

/** What the snapshot that ended the doubt showed about the book before it. */
function Damage({ gap }: { gap: Gap }) {
  if (gap.repaired_index === null) return <span className="bad">No snapshot came</span>;
  if (gap.levels_wrong === undefined) return gap.cause === 'no_snapshot' ? <>No book yet</> : <>Nothing, already repaired</>;
  if (gap.levels_wrong === 0) return <>Nothing</>;
  return <><strong className="bad">{gap.levels_wrong} of {plural(gap.levels_compared!, 'level')}</strong>{gap.price_error && gap.price_error !== '0' && <>, best price off by <span className="mono">{gap.price_error}</span></>}</>;
}

function Happened({ gap }: { gap: Gap }) {
  switch (gap.cause) {
    case 'missing':
      return gap.first === gap.last
        ? <><span className="mono">{count(gap.first!)}</span> never arrived</>
        : <><span className="mono">{count(gap.first!)}</span> to <span className="mono">{count(gap.last!)}</span> never arrived</>;
    case 'restart': return <>The connection dropped and began again</>;
    case 'checksum': return <>The exchange’s checksum did not match the book</>;
    case 'impossible': return <>A level would have gone below zero</>;
    case 'no_snapshot': return <>The recording began without a snapshot</>;
    case 'unreadable': return <>Part of a message could not be read</>;
  }
}
