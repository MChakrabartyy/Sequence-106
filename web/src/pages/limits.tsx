import { useTitle } from '../parts.tsx';
import { Link } from '../router.tsx';

const FEEDS = [
  ['Coinbase', 'A number on every message', 'Exactly which messages, and how many', 'Nothing before the end of the file'],
  ['Binance', 'A range of update IDs on every message', 'Exactly which updates, and how many', 'Nothing before the end of the file'],
  ['Kraken', 'A checksum of the ten best prices a side', 'That something was lost, but not how much', 'A loss deeper in the book than ten prices'],
  ['CSV', 'Your own seq column', 'Exactly which messages, and how many', 'Anything your numbers do not show'],
];
const NEVER: [string, string][] = [
  ['It cannot bring back a lost message', 'It does not guess what the message said either. Prices stay in doubt until the exchange’s next full snapshot.'],
  ['It cannot see past the end', 'If messages are missing after the last one in a file, nothing in the file shows it.'],
  ['It does not trade or advise', 'It says whether the data is whole. It does not predict a price or place an order.'],
  ['It does not sell or republish exchange data', 'You bring your own recording. Shared reports leave out every price, and the samples here are generated.'],
];
const MEASURED = [
  ['Messages taken out of 500 recordings', '4,047'],
  ['Reported missing', '4,047, with the exact count in every recording'],
  ['Whole recordings that raised a false alarm', '0 of 500'],
  ['Books marked as trusted that were wrong', '0 of 57,171'],
  ['Books marked as in doubt that really were wrong', '16,751 of 22,211'],
  ['Gaps that had left a wrong price or size among the ten best a side', '1,701 of 3,154'],
];

export function LimitsPage() {
  useTitle('What it can and cannot see');
  return (
    <>
      <div className="wrap title"><div><h1>What it can and cannot see</h1><p className="lead">How sure an answer is depends on what the exchange sends with each message.</p></div></div>
      <div className="wrap scroll">
        <table className="table feeds">
          <thead><tr><th scope="col">Feed</th><th scope="col">What it sends</th><th scope="col">What a loss shows</th><th scope="col">What can go unseen</th></tr></thead>
          <tbody>{FEEDS.map(([feed, sends, shows, unseen]) => <tr key={feed}><th scope="row"><strong>{feed}</strong></th><td data-label="Sends">{sends}</td><td data-label="A loss shows">{shows}</td><td data-label="Can go unseen">{unseen}</td></tr>)}</tbody>
        </table>
      </div>
      <dl className="wrap section facts">{NEVER.map(([what, more]) => <div key={what}><dt>{what}</dt><dd>{more}</dd></div>)}</dl>
      <section className="wrap section" id="measured">
        <h2>How it was measured</h2>
        <p>A script makes up 1,000 markets, takes messages out of half of the recordings at random, and compares what the engine says with what is known to be missing. <a href="https://github.com/MChakrabartyy/Sequence-106/blob/main/scripts/measure.ts">Read the script</a></p>
        <table className="table measured"><tbody>{MEASURED.map(([what, result]) => <tr key={what}><th scope="row">{what}</th><td>{result}</td></tr>)}</tbody></table>
        <p className="after">These are generated markets, not a year of real ones. Live recording was also tried on the real Coinbase, Kraken and Binance feeds on 27 and 28 December 2026, half a minute at a time, and caught every loss made on purpose. The size and rate limits are on the <Link href="/api">API page</Link>.</p>
      </section>
    </>
  );
}
