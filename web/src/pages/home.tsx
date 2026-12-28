import { Link } from '../router.tsx';
import { useTitle } from '../parts.tsx';
import { Example } from './example.tsx';

const DOES = [
  ['Finds missing, repeated and late messages', 'Using the numbers Coinbase and Binance put on their messages, and the checksums Kraken sends.'],
  ['Marks every price it cannot vouch for', 'From the gap until the next snapshot, and says how long that was.'],
  ['Rebuilds the book after any single message', 'Step through it, or jump to a number.'],
  ['Answers from the website, an API or your AI assistant', 'One engine does all three, so they always agree.'],
];
const DOES_NOT = [
  ['Bring back a lost message', 'Nor guess what it said.'],
  ['Place trades, predict prices or give advice', 'It only says whether the data is whole.'],
  ['Sell or republish exchange data', 'Shared reports leave out every price.'],
  ['Count what Kraken lost', 'Kraken does not number its messages. Its checksum covers the ten best prices a side, so a loss deeper in the book can go unseen.'],
];

const List = ({ title, items, tone }: { title: string; items: string[][]; tone: string }) => (
  <div className={tone}>
    <h2>{title}</h2>
    <ul className="claims">{items.map(([what, more]) => <li key={what}><strong>{what}</strong><span>{more}</span></li>)}</ul>
  </div>
);

export function Home() {
  useTitle('');
  return (
    <>
      <div className="wrap hero">
        <h1>Find the market message you never received</h1>
        <div>
          <p>Sequence 106 checks an order book recording for missing messages, shows which prices you can still trust, and lets you replay the rest.</p>
          <p className="actions"><Link className="button primary" href="/record">Record a market</Link><Link className="button" href="/recordings/sample">See a sample report</Link></p>
        </div>
      </div>
      <Example />
      <section className="band">
        <div className="wrap three">
          <div><h2>Bring a recording</h2><p>Open a Coinbase, Binance or Kraken capture, or a plain CSV. Or record a live market in this browser. Nothing is uploaded unless you save it.</p></div>
          <div><h2>See what broke</h2><p>See the market over the whole recording with every gap marked, what was lost, and how wrong your prices had become.</p></div>
          <div><h2>Keep what is sound</h2><p>Export only the stretches with no doubt in them, before they reach a backtest or a model.</p></div>
        </div>
      </section>
      <section className="wrap section two">
        <List title="What it does" items={DOES} tone="does" />
        <List title="What it does not do" items={DOES_NOT} tone="does-not" />
      </section>
    </>
  );
}
