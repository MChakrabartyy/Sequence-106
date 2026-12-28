// Limits kept in the database, so every copy of the server shares one count.
import { LIMITS, type Rate } from '../shared/limits.ts';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import { sha256 } from './secrets.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * An address stands for one visitor. A home connection owns a whole block of
 * IPv6 addresses, so only the first half of one is used.
 */
function visitorGroup(address: string): string {
  if (!address.includes(':')) return address;
  // A server that listens on both sees an IPv4 visitor as ::ffff:203.0.113.7.
  const mapped = /^::ffff:([\d.]+)$/i.exec(address)?.[1];
  if (mapped) return mapped;
  const [head = '', tail] = address.split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length);
  return [...start, ...Array<string>(zeros).fill('0'), ...end].slice(0, 4).join(':');
}

// A counter that is full is left alone, so being refused costs no write.
const COUNT = `INSERT INTO counters (name, count, expires_ms) VALUES (?1, 1, ?2)
  ON CONFLICT (name) DO UPDATE SET count = count + 1 WHERE count < ?3
  RETURNING count`;

/** Hashed with the day, so no address is kept and none can be followed. */
const visitorName = async (address: string, day: number) =>
  (await sha256(`${day} ${visitorGroup(address)}`)).slice(0, 24);

/** Counts a request of any kind. Called before anything else is done for it. */
export async function admit(db: Db, visitor: string, now: number): Promise<void> {
  const minute = Math.floor(now / MINUTE);
  const next = (minute + 1) * MINUTE;
  const who = await visitorName(visitor, Math.floor(now / DAY));
  if (!(await db.all(COUNT, `minute ${minute} ${who}`, next, LIMITS.requestsEachMinute)).length)
    throw new ApiError(429, 'too_many_requests', 'Too many requests. Wait a minute.', Math.ceil((next - now) / 1000));
  await spend(db, 'request', visitor, now);
}

export async function spend(db: Db, rate: Rate, visitor: string, now: number): Promise<void> {
  const { each, total } = LIMITS.rates[rate];
  const day = Math.floor(now / DAY);
  const midnight = (day + 1) * DAY;
  const wait = Math.ceil((midnight - now) / 1000);
  const who = await visitorName(visitor, day);

  // The visitor's own limit comes first, so one visitor cannot use up the total.
  if (!(await db.all(COUNT, `${rate} ${day} ${who}`, midnight, each)).length)
    throw new ApiError(429, 'too_many_requests', 'You have reached today’s limit. It resets at midnight UTC.', wait);
  if (!(await db.all(COUNT, `${rate} ${day} everyone`, midnight, total)).length)
    throw new ApiError(503, 'daily_limit', 'Sequence 106 has reached its free daily limit. It opens again at midnight UTC.', wait);
}
