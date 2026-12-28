import { Component, type ReactNode, useEffect } from 'react';
import { useTitle } from './parts.tsx';
import { ApiPage } from './pages/api.tsx';
import { DataPage } from './pages/data.tsx';
import { Home } from './pages/home.tsx';
import { LimitsPage } from './pages/limits.tsx';
import { RecordPage } from './pages/record.tsx';
import { Recordings } from './pages/recordings.tsx';
import { ReplayPage } from './pages/replay.tsx';
import { ReportPage, SharedPage } from './pages/report.tsx';
import { Link, usePath } from './router.tsx';

function NotFound() {
  useTitle('Not found');
  return <div className="wrap section"><h1>This page never arrived</h1><p className="lead">There is nothing at this address.</p><p className="actions"><Link className="button" href="/">Go to the first page</Link></p></div>;
}

function page(path: string): ReactNode {
  const [first = '', second, third, ...more] = path.split('/').slice(1);
  if (more.length > 0) return <NotFound />;
  if (first === '') return <Home />;
  if (first === 'recordings' && second && third === 'replay') return <ReplayPage key={second} id={second} />;
  if (first === 'recordings' && second && third === undefined) return <ReportPage key={second} id={second} />;
  if (first === 's' && second && third === undefined) return <SharedPage key={second} token={second} />;
  if (second !== undefined) return <NotFound />;
  if (first === 'recordings') return <Recordings />;
  if (first === 'record') return <RecordPage />;
  if (first === 'api') return <ApiPage />;
  if (first === 'data') return <DataPage />;
  if (first === 'limits') return <LimitsPage />;
  return <NotFound />;
}

class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    if (!this.state.failed) return this.props.children;
    return <div className="wrap section" role="alert"><h1>That did not work</h1><p className="lead">The page ran into a problem. Your recordings are still in this browser.</p><p className="actions"><a className="button" href="/recordings">Open recordings again</a></p></div>;
  }
}

const NAV = [['/recordings', 'Recordings'], ['/record', 'Record'], ['/api', 'API and MCP']] as const;

export function App() {
  const path = usePath();
  // The part of a page that a link points at does not exist until the page is drawn.
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [path]);
  return (
    <>
      <a className="skip" href="#main">Skip to the page</a>
      <header className="site">
        <Link href="/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />Sequence 106</Link>
        <nav aria-label="Main">{NAV.map(([href, name]) => <Link key={href} href={href} aria-current={path === href ? 'page' : path.startsWith(`${href}/`) ? 'true' : undefined}>{name}</Link>)}</nav>
      </header>
      <main id="main" tabIndex={-1}><Safe key={path}>{page(path)}</Safe></main>
      <footer className="site">
        <nav aria-label="More">
          <Link href="/recordings/sample">Sample report</Link><Link href="/limits">What it can see</Link><Link href="/data">Your data</Link>
          <a href="/v1/openapi.json">OpenAPI file</a><a href="https://github.com/MChakrabartyy/Sequence-106">Code on GitHub</a><a href="/licences.txt">Licences</a>
        </nav>
        <p>Sequence 106 is free. It is not connected to any exchange, and nothing here is trading advice.</p>
      </footer>
    </>
  );
}
