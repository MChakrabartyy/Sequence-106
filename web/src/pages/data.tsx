import { LIMITS } from '../../../shared/limits.ts';
import { useTitle } from '../parts.tsx';

const DAY = 86_400_000;
const FACTS: [string, string][] = [
  ['Opening or recording a file', 'It is checked and kept in this browser. Nothing is sent to Sequence 106. Clearing the site’s data in your browser deletes it.'],
  ['Saving online', `The capture and its report are stored on Cloudflare for ${LIMITS.keepMs / DAY} days, or ${LIMITS.keepSharedMs / DAY} days while a link is on, and then deleted. You can delete them sooner.`],
  ['Who can open it', 'Only this browser, and anyone holding an API key you made. There is no sign-up, so if you clear this browser’s cookies, a saved recording can only be reached with a key.'],
  ['Shared links', 'A link shows the name, times, message numbers and gaps. It never shows prices or sizes, and you can turn it off.'],
  ['Cookies', 'One, set when you first save something. It connects this browser to its saved recordings. There are no trackers and no adverts.'],
  ['Your address', 'It is scrambled into a daily code to count requests, and the count is deleted after the day ends. Cloudflare, which hosts the site, handles it as any host does.'],
  ['Live recording', 'Your browser connects to the exchange directly, so the exchange sees your address, and its own terms cover how you may use its data.'],
];

export function DataPage() {
  useTitle('Your data');
  return (
    <>
      <div className="wrap title"><h1>What happens to your data</h1></div>
      <dl className="wrap facts">{FACTS.map(([what, happens]) => <div key={what}><dt>{what}</dt><dd>{happens}</dd></div>)}</dl>
    </>
  );
}
