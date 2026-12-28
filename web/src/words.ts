// Numbers and reports, in words.
import type { Cause, Format, Gap, Report } from '../../shared/engine.ts';

export const count = (value: number) => value.toLocaleString('en-US');
export const plural = (value: number, one: string, many = `${one}s`) => `${count(value)} ${value === 1 ? one : many}`;

/** Never rounds up to 100%: a recording is either complete or it is not. */
export const percent = (share: number) => {
  if (share >= 1) return '100%';
  const digits = share > 0.999 ? 100 : 10;
  return `${Math.floor(share * 100 * digits) / digits}%`;
};

export function lasted(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  return `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`;
}

/** Time since the recording began, like 04:36. */
export function offset(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60].map((n) => String(n).padStart(2, '0'));
  const hours = Math.floor(seconds / 3600);
  return (hours > 0 ? [hours, ...parts] : parts).join(':');
}

export const size = (bytes: number) =>
  bytes < 1000 ? `${bytes} B` : bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${+(bytes / 1_000_000).toFixed(1)} MB`;

export const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export const FORMATS: Record<Format, string> = {
  coinbase: 'Coinbase', binance: 'Binance', kraken: 'Kraken', csv: 'CSV', unknown: 'Unknown',
};

export const CAUSES: Record<Cause, string> = {
  missing: 'Numbers skipped',
  restart: 'Connection lost',
  checksum: 'Checksum did not match',
  impossible: 'A level went below zero',
  no_snapshot: 'No starting snapshot',
  unreadable: 'Message could not be read',
};

export const numbers = (gap: Gap) => {
  if (gap.cause !== 'missing') return null;
  return gap.first === gap.last ? count(gap.first!) : `${count(gap.first!)} to ${count(gap.last!)}`;
};

export function verdict(report: Report): { text: string; tone: 'good' | 'bad' | 'warn' } {
  if (report.trusted_through === null) return { text: 'No starting snapshot', tone: 'warn' };
  if (report.gap_count > 0) return { text: plural(report.gap_count, 'gap'), tone: 'bad' };
  if (report.unreadable > 0) return { text: plural(report.unreadable, 'unreadable line'), tone: 'warn' };
  return { text: 'Complete', tone: 'good' };
}

export function headline(report: Report): string {
  if (report.trusted_through === null) return 'No price in this recording can be trusted';
  if (report.gap_count === 0) return report.counts_missing ? 'Nothing is missing from this recording' : 'Every checksum in this recording matches';
  return `You can trust ${percent(report.trusted_share)} of this recording`;
}

export function explain(report: Report, generated = false): string {
  const what = `${generated ? `Generated sample in ${FORMATS[report.format]} format, ${report.market}` : report.market === 'CSV' ? 'A CSV file' : `${report.market} from ${FORMATS[report.format]}`}, ${
    report.duration_ms > 0 ? lasted(report.duration_ms) : plural(report.messages, 'message')
  }.`;
  if (report.trusted_through === null)
    return `${what} It never says what the book held to begin with, so the changes in it have nothing to build on. Record again from a snapshot.`;
  if (report.gap_count === 0)
    return `${what} ${report.counts_missing ? 'Every number follows the one before it, so every price can be trusted.' : 'The ten best prices a side agreed with the exchange after every message. Its checksum covers no more than that, so a loss deeper in the book could go unseen.'}`;
  const lost = report.missing > 0 ? ` lost ${plural(report.missing, report.missing_unit === 'updates' ? 'update' : 'message')} and` : '';
  const doubt = report.duration_ms > 0 ? ` for ${lasted(report.doubt_ms)}` : ` for ${plural(report.in_doubt, 'message')}`;
  return `${what} ${plural(report.gap_count, 'gap')}${lost} left the book in doubt${doubt}.`;
}
