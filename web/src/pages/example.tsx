// The seven messages the product is named after.
import { useEffect, useState } from 'react';
import type { Book, BookAt, Capture } from '../../../shared/engine.ts';
import { openCapture } from '../engine.ts';
import { Ladder } from '../parts.tsx';

const MESSAGES = [
  { number: 101, rows: ['empty,,,', 'add,offer,100.03,40'], says: 'Add offer', what: '100.03 × 40' },
  { number: 102, rows: ['add,offer,100.05,60'], says: 'Add offer', what: '100.05 × 60' },
  { number: 103, rows: ['add,bid,99.98,70'], says: 'Add bid', what: '99.98 × 70' },
  { number: 104, rows: ['add,bid,100.00,50'], says: 'Add bid', what: '100.00 × 50' },
  { number: 105, rows: ['fill,bid,100.00,20'], says: 'Fill bid', what: '100.00 × 20' },
  { number: 106, rows: ['cancel,bid,100.00,30'], says: 'Cancel bid', what: '100.00 × 30' },
  { number: 107, rows: ['add,offer,100.02,25'], says: 'Add offer', what: '100.02 × 25' },
];
const file = (without?: number) =>
  new TextEncoder().encode(['seq,action,side,price,size', ...MESSAGES.filter((m) => m.number !== without).flatMap((m) => m.rows.map((row) => `${m.number},${row}`))].join('\n'));

const EMPTY: Book = { spread: null, bid_levels: 0, offer_levels: 0, bids: [], offers: [] };

export function Example() {
  const [captures, setCaptures] = useState<{ whole: Capture; broken: Capture } | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(107);
  const [lost, setLost] = useState(true);
  useEffect(() => {
    Promise.all([openCapture(file()), openCapture(file(106))]).then(([whole, broken]) => setCaptures({ whole, broken }), () => setFailed(true));
  }, []);

  const bookAt = (capture: Capture | undefined, number: number): BookAt | null => {
    const index = capture?.find(number).index;
    return index === null || index === undefined ? null : capture!.book(index, 10);
  };
  const real = bookAt(captures?.whole, at)?.book ?? EMPTY;
  const yours = lost ? (bookAt(captures?.broken, at === 106 ? 105 : at)?.book ?? EMPTY) : real;
  const hurt = lost && at >= 106;

  return (
    <div className="example">
      <div className="tape" role="group" aria-label="Seven messages">
        {MESSAGES.map((m) => {
          const gone = lost && m.number === 106;
          return (
            <button key={m.number} type="button" aria-pressed={at === m.number} className={gone ? 'gone' : m.number > at ? 'ahead' : undefined} onClick={() => setAt(m.number)}>
              <span className="mono number">{m.number}</span>
              {gone ? <strong>Never arrived</strong> : <><span className={m.says.endsWith('bid') ? 'is-bid' : 'is-offer'}>{m.says}</span><span className="mono">{m.what}</span></>}
            </button>
          );
        })}
      </div>
      <div className="wrap controls">
        <label className="check"><input type="checkbox" checked={lost} onChange={(event) => setLost(event.target.checked)} />Lose message 106</label>
        <p aria-live="polite" className={hurt ? 'bad' : 'good'}>
          {failed ? 'The checking engine did not load. Reload the page to try again.'
            : !hurt ? 'Every message so far has arrived. Both books agree.'
            : at === 106 ? 'Nothing shows yet. Your book does not know that 106 is missing.'
            : '107 followed 105, so 106 is missing. Your book still shows 30 at 100.00 that were cancelled.'}
        </p>
      </div>
      <div className="wrap books">
        <Ladder title={hurt ? 'If you carry on anyway' : 'Your book'} book={yours} against={captures ? real : undefined} tone={hurt ? 'bad' : 'plain'} />
        <Ladder title="What the market really was" book={real} tone="plain" />
      </div>
      <p className="wrap cost">Lose one message and a backtest sells 30 at 100.00 to a buyer who had already left. <span>Nothing in the data looks wrong, and the profit was never there.</span></p>
    </div>
  );
}
