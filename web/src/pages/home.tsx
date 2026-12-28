import { OpenFile } from '../open-file.tsx';
import { Copy, useTitle } from '../parts.tsx';
import { Link } from '../router.tsx';
import { WideMarket } from '../samples.tsx';
import { Example } from './example.tsx';

export function Home() {
  useTitle('');
  const { origin } = location;
  const call = `curl -O ${origin}/example.csv\ncurl --data-binary @example.csv \\\n  ${origin}/v1/check`;
  return (
    <>
      <div className="wrap hero">
        <h1>Find the market message you never received</h1>
        <div>
          <p>Sequence 106 checks an order book recording for losses, and shows which prices you can still trust.</p>
          <p className="actions"><Link className="button primary" href="/record">Record a market</Link><a href="#yours">or open a file you have</a></p>
        </div>
      </div>
      <Example />

      <section aria-labelledby="market">
        <div className="wrap over-map">
          <h2 id="market">Ten minutes of a market, 48 messages short</h2>
          <p>This is a real report on a generated recording. <Link href="/recordings/sample">Open the report</Link></p>
        </div>
        <WideMarket id="sample" />
      </section>

      <section className="band proof">
        <div className="wrap">
          <p className="claim">4,047 messages taken out of 500 generated recordings. 4,047 reported missing.</p>
          <div>
            <p>Another 500 were left whole, and none of them raised an alarm. <Link href="/limits#measured">How it was measured</Link></p>
            <h2>Ask from your own code</h2>
            <div className="code"><pre className="mono" tabIndex={0}>{call}</pre><Copy text={call} /></div>
            <p>The website, the API and the MCP server for AI assistants run the same engine, so they cannot disagree. <Link href="/api">Read about both</Link></p>
          </div>
        </div>
      </section>

      <section className="wrap yours" id="yours" aria-labelledby="yours-title">
        <h2 id="yours-title">Check yours</h2>
        <OpenFile />
        <p>It cannot bring back a lost message, and on Kraken a loss deep in the book can go unseen. <Link href="/limits">What it can and cannot see</Link></p>
      </section>
    </>
  );
}
