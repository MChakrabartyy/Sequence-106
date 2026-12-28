import { useState } from 'react';
import type { ApiKey } from '../../../shared/api.ts';
import { LIMITS } from '../../../shared/limits.ts';
import { api } from '../api.ts';
import { useLoad } from '../load.ts';
import { Copy, useTitle } from '../parts.tsx';
import { Link } from '../router.tsx';
import { count, day } from '../words.ts';

const ADDRESSES = [
  ['POST', '/v1/check', 'Check a capture without saving it. Needs no key.'],
  ['POST', '/v1/recordings?name=', 'Save a capture and check it'],
  ['GET', '/v1/recordings', 'List your recordings'],
  ['GET', '/v1/recordings/{id}', 'Read the report'],
  ['GET', '/v1/recordings/{id}/gaps', 'List the missing numbers'],
  ['GET', '/v1/recordings/{id}/book?seq=105', 'Get the book after one message'],
  ['GET', '/v1/recordings/{id}/sound', 'Export the stretches you can trust'],
  ['POST', '/v1/recordings/{id}/share', 'Make a link to the report'],
  ['DELETE', '/v1/recordings/{id}', 'Delete a recording and its link'],
];
const TOOLS = [
  ['check_capture', 'Check a small capture you paste. Needs no key.'],
  ['list_recordings', 'See the recordings you saved online'],
  ['read_report', 'Read the gaps and what repaired them'],
  ['book_at', 'Get the book after one message'],
];

function Code({ children }: { children: string }) {
  return <div className="code"><pre className="mono" tabIndex={0}>{children}</pre><Copy text={children} /></div>;
}

export function ApiPage() {
  useTitle('API and MCP');
  const { origin } = location;
  return (
    <>
      <div className="wrap title"><div><h1>Check a feed from your own code</h1><p className="lead">The API runs the same engine as the website, so both always give the same answer.</p></div></div>
      <div className="wrap api">
        <div className="scroll">
          <table className="table addresses"><thead><tr><th scope="col">Method</th><th scope="col">Address</th><th scope="col">What it does</th></tr></thead>
            <tbody>{ADDRESSES.map(([method, address, what]) => <tr key={method! + address}><td><strong>{method}</strong></td><th scope="row" className="mono">{address}</th><td>{what}</td></tr>)}</tbody>
          </table>
          <p>Every field is described in the <a href="/v1/openapi.json">OpenAPI file</a>.</p>
        </div>
        <div className="panel">
          <h2>Try it without message 106</h2>
          <Code>{`curl -O \\\n  ${origin}/example.csv\ncurl --data-binary @example.csv \\\n  ${origin}/v1/check`}</Code>
          <h2>The answer, shortened</h2>
          <pre className="mono">{`{
  "received": 6,
  "missing": 1,
  "trusted_through": 105,
  "gaps": [{
    "first": 106,
    "last": 106,
    "found_at": 107,
    "repaired_by": null
  }]
}`}</pre>
        </div>
      </div>
      <Keys />
      <section className="band">
        <div className="wrap two">
          <div>
            <h2>Or ask your AI assistant</h2>
            <p>Add Sequence 106 as an MCP server, then ask in plain words, such as “Can I trust this capture after 105?”</p>
            <Code>{`${origin}/mcp`}</Code>
            <p>To let it read your saved recordings, send a key as a bearer token. In Claude Code:</p>
            <Code>{`claude mcp add --transport http sequence-106 \\\n  ${origin}/mcp \\\n  --header "Authorization: Bearer YOUR_KEY"`}</Code>
          </div>
          <ul className="claims">{TOOLS.map(([name, what]) => <li key={name}><strong className="mono">{name}</strong><span>{what}</span></li>)}<li><strong>No tool can change anything</strong><span>An assistant can read your recordings, but not delete or share them.</span></li></ul>
        </div>
      </section>
      <section className="wrap section two" id="csv">
        <div>
          <h2>Bring your own CSV</h2>
          <p>The first line names the columns: <span className="mono">seq</span>, <span className="mono">time_ms</span>, <span className="mono">action</span>, <span className="mono">side</span>, <span className="mono">price</span> and <span className="mono">size</span>. Only <span className="mono">time_ms</span> can be left out. Rows that share a number are one message.</p>
          <Code>{`seq,time_ms,action,side,price,size\n101,1000,empty,,,\n101,1000,add,offer,100.03,40\n102,2000,add,bid,99.98,70`}</Code>
        </div>
        <table className="table"><thead><tr><th scope="col">Action</th><th scope="col">What it means</th></tr></thead><tbody>
          {[['add', 'Put more size at a price'], ['cancel or fill', 'Take size away from a price'], ['set', 'The price now holds exactly this size'], ['snapshot', 'One level of a full new book'], ['empty', 'The book starts with nothing in it']].map(([action, what]) => <tr key={action}><th scope="row" className="mono">{action}</th><td>{what}</td></tr>)}
        </tbody></table>
      </section>
      <section className="wrap section">
        <h2>Limits</h2>
        <p>The service is free, and these keep it that way. When one is reached, it says so and how long to wait.</p>
        <dl className="stats">
          {[['Capture, compressed', `${LIMITS.packedBytes / 1e6} MB`], ['Capture, unpacked', `${LIMITS.plainBytes / 1e6} MB`], ['Checks a day', count(LIMITS.rates.check.each)], ['Saves a day', count(LIMITS.rates.save.each)]].map(([label, value]) => <div className="stat" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <p>Larger captures, up to {LIMITS.browserBytes / 1e6} MB, can be <Link href="/recordings">opened on the website</Link>, where they never leave your browser.</p>
      </section>
    </>
  );
}

function Keys() {
  const [keys, reload] = useLoad<ApiKey[]>(api.keys, 'keys');
  const [made, setMade] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await work();
      reload();
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  const list = keys.state === 'ready' ? keys.value : [];
  return (
    <section className="wrap section keys" id="keys">
      <h2>Your API keys</h2>
      <p>A key opens the recordings you saved online from this browser. Keep it as safe as a password.</p>
      {made && <div className="made" role="status"><p><strong>Copy this key now. It is not shown again.</strong></p><p className="linkbox"><input readOnly aria-label="New API key" value={made} onFocus={(event) => event.target.select()} /><Copy text={made} label="Copy key" /></p></div>}
      {list.length > 0 && (
        <table className="table"><thead><tr><th scope="col">Name</th><th scope="col">Key</th><th scope="col">Made</th><th scope="col"><span className="hidden">Delete</span></th></tr></thead>
          <tbody>{list.map((key) => <tr key={key.id}><th scope="row">{key.name}</th><td className="mono">…{key.ending}</td><td>{day(key.created_ms)}</td><td><button type="button" className="button small danger" aria-label={`Delete ${key.name}`} onClick={() => attempt(async () => { await api.removeKey(key.id); if (made?.endsWith(key.ending)) setMade(null); })}>Delete</button></td></tr>)}</tbody>
        </table>
      )}
      {list.length < LIMITS.keysEach && (
        <form className="jump" onSubmit={(event) => { event.preventDefault(); attempt(async () => { setMade((await api.createKey(name)).key); setName(''); }); }}>
          <label className="field inline">Name<input value={name} maxLength={40} placeholder="Laptop" onChange={(event) => setName(event.target.value)} /></label>
          <button type="submit" className="button">Create a key</button>
        </form>
      )}
      {problem && <p className="bad" role="alert">{problem}</p>}
    </section>
  );
}
