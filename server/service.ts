// What the API and the MCP server can do. Both call these functions and nothing
// else, so they follow the same rules.
import { randomText, sha256 } from './secrets.ts';
import type { ApiKey, RecordingSummary, SavedRecording, SharedReport } from '../shared/api.ts';
import type { BookAt, Gap, Report } from '../shared/engine.ts';
import { LIMITS } from '../shared/limits.ts';
import type { Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import type { Place, Vaults } from './vault.ts';

export interface Services {
  db: Db;
  vaults: Vaults;
  now?: () => number;
}

export const clock = (services: Services) => services.now?.() ?? Date.now();

/** Nothing is stored for a check, so any vault will do. A few share the work. */
export function check(services: Services, visitor: string, bytes: Uint8Array, market = ''): Promise<Report> {
  let sum = 0;
  for (const letter of visitor) sum = (sum * 31 + letter.charCodeAt(0)) % 8;
  return services.vaults(`check ${sum}`).check(bytes, market.slice(0, 60));
}

// ---- Who is asking

export async function workspaceOfCookie(db: Db, secret: string): Promise<string | null> {
  const [row] = await db.all<{ id: string }>('SELECT id FROM workspaces WHERE secret_hash = ?', await sha256(secret));
  return row?.id ?? null;
}

export async function workspaceOfKey(db: Db, key: string): Promise<string | null> {
  if (!/^s106_[0-9a-f]{48}$/.test(key)) return null;
  const [row] = await db.all<{ workspace_id: string }>('SELECT workspace_id FROM api_keys WHERE key_hash = ?', await sha256(key));
  return row?.workspace_id ?? null;
}

export async function createWorkspace(services: Services): Promise<{ id: string; secret: string }> {
  const id = randomText(12);
  const secret = randomText(32);
  await services.db.all('INSERT INTO workspaces (id, secret_hash, created_ms) VALUES (?, ?, ?)', id, await sha256(secret), clock(services));
  return { id, secret };
}

// ---- Recordings

const SUMMARY = `id, name, format, market, messages, gap_count, missing, trusted_share, ends, bytes,
  created_ms, expires_ms, share_token IS NOT NULL AS shared`;

const summary = (row: Record<string, unknown>) => ({ ...row, shared: row.shared === 1 }) as RecordingSummary;

/** The workspace is asked for only once the capture is known to be good. */
export async function save(
  services: Services, visitor: string, workspaceFor: () => Promise<string>, bytes: Uint8Array, name: string, market = '',
): Promise<SavedRecording> {
  const report = await check(services, visitor, bytes, market);
  const workspace = await workspaceFor();
  const { db } = services;
  const now = clock(services);
  const id = randomText(9);
  // The room left is checked inside the insert, so two saves cannot share it.
  const inserted = await db.all(
    `INSERT INTO recordings (id, workspace_id, name, format, market, messages, gap_count, missing,
        trusted_share, ends, bytes, created_ms, expires_ms, report)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14
      WHERE (SELECT count(*) FROM recordings WHERE workspace_id = ?2) < ${LIMITS.recordingsEach}
        AND (SELECT coalesce(sum(bytes), 0) FROM recordings WHERE workspace_id = ?2) + ?11 <= ${LIMITS.storedBytesEach}
        AND (SELECT coalesce(sum(bytes), 0) FROM recordings) + ?11 <= ${LIMITS.storedBytesTotal}
      RETURNING id`,
    id, workspace, name.trim().slice(0, 80) || report.market, report.format, report.market.slice(0, 60),
    report.messages, report.gap_count, report.missing, report.trusted_share, report.ends,
    bytes.length, now, now + LIMITS.keepMs, JSON.stringify(report));
  if (!inserted.length)
    throw new ApiError(409, 'full', 'There is no room to save this. Delete a recording you no longer need, or keep it in your browser.');
  try {
    await services.vaults(workspace).keep(id, bytes);
  } catch (error) {
    await db.all('DELETE FROM recordings WHERE id = ?', id);
    throw error;
  }
  return find(services, workspace, id);
}

export async function list(services: Services, workspace: string): Promise<RecordingSummary[]> {
  const rows = await services.db.all(
    `SELECT ${SUMMARY} FROM recordings WHERE workspace_id = ? AND expires_ms > ? ORDER BY created_ms DESC`,
    workspace, clock(services));
  return rows.map(summary);
}

export async function find(services: Services, workspace: string, id: string): Promise<SavedRecording> {
  const [row] = await services.db.all(
    `SELECT ${SUMMARY}, share_token, report FROM recordings WHERE id = ? AND workspace_id = ? AND expires_ms > ?`,
    id, workspace, clock(services));
  if (!row) throw notFound();
  return { ...summary(row), share_token: row.share_token as string | null, report: JSON.parse(row.report as string) };
}

export async function gaps(services: Services, workspace: string, id: string): Promise<{ gap_count: number; gaps: Gap[] }> {
  const { report } = await find(services, workspace, id);
  return { gap_count: report.gap_count, gaps: report.gaps };
}

/** Which market the recording is of. Fails unless the workspace owns it. */
async function marketOf(services: Services, workspace: string, id: string): Promise<string> {
  const [row] = await services.db.all<{ market: string }>(
    'SELECT market FROM recordings WHERE id = ? AND workspace_id = ? AND expires_ms > ?', id, workspace, clock(services));
  if (!row) throw notFound();
  return row.market;
}

export async function captureBytes(services: Services, workspace: string, id: string): Promise<Uint8Array> {
  await marketOf(services, workspace, id);
  return services.vaults(workspace).read(id);
}

export async function book(services: Services, workspace: string, id: string, where: Place, depth: number): Promise<BookAt> {
  return services.vaults(workspace).book(id, await marketOf(services, workspace, id), where, depth);
}

export async function sound(services: Services, workspace: string, id: string): Promise<string> {
  return services.vaults(workspace).sound(id, await marketOf(services, workspace, id));
}

export async function remove(services: Services, workspace: string, id: string): Promise<void> {
  await marketOf(services, workspace, id);
  await services.vaults(workspace).drop([id]);
  await services.db.all('DELETE FROM recordings WHERE id = ?', id);
}

export async function share(services: Services, workspace: string, id: string): Promise<{ token: string }> {
  const now = clock(services);
  const [row] = await services.db.all<{ share_token: string }>(
    `UPDATE recordings SET share_token = coalesce(share_token, ?), expires_ms = ?
     WHERE id = ? AND workspace_id = ? AND expires_ms > ? RETURNING share_token`,
    randomText(16), now + LIMITS.keepSharedMs, id, workspace, now);
  if (!row) throw notFound();
  return { token: row.share_token };
}

export async function unshare(services: Services, workspace: string, id: string): Promise<void> {
  // Goes back to the usual 30 days, with at least one day to change your mind.
  const now = clock(services);
  const rows = await services.db.all(
    `UPDATE recordings SET share_token = NULL, expires_ms = max(created_ms + ?, ? + 86400000)
     WHERE id = ? AND workspace_id = ? AND expires_ms > ? RETURNING id`,
    LIMITS.keepMs, now, id, workspace, now);
  if (!rows.length) throw notFound();
}

/** The report behind a shared link. It holds times and numbers, and no prices. */
export async function shared(services: Services, token: string): Promise<SharedReport> {
  const [row] = await services.db.all(
    'SELECT name, created_ms, expires_ms, report FROM recordings WHERE share_token = ? AND expires_ms > ?',
    token, clock(services));
  if (!row) throw new ApiError(404, 'not_found', 'This link was turned off or has expired.');
  const report: Report = JSON.parse(row.report as string);
  for (const gap of report.gaps) delete gap.price_error;
  return { ...row, report } as SharedReport;
}

// ---- API keys

export async function listKeys(services: Services, workspace: string): Promise<ApiKey[]> {
  return services.db.all<ApiKey>(
    'SELECT id, name, ending, created_ms FROM api_keys WHERE workspace_id = ? ORDER BY created_ms', workspace);
}

export async function createKey(services: Services, workspace: string, name: string): Promise<ApiKey & { key: string }> {
  const key = `s106_${randomText(24)}`;
  const made: ApiKey = { id: randomText(6), name: name.trim().slice(0, 40) || 'API key', ending: key.slice(-4), created_ms: clock(services) };
  const rows = await services.db.all(
    `INSERT INTO api_keys (id, workspace_id, name, key_hash, ending, created_ms) SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE (SELECT count(*) FROM api_keys WHERE workspace_id = ?2) < ${LIMITS.keysEach} RETURNING id`,
    made.id, workspace, made.name, await sha256(key), made.ending, made.created_ms);
  if (!rows.length) throw new ApiError(409, 'full', `You can have ${LIMITS.keysEach} keys. Delete one first.`);
  return { ...made, key };
}

export async function deleteKey(services: Services, workspace: string, id: string): Promise<void> {
  const rows = await services.db.all('DELETE FROM api_keys WHERE id = ? AND workspace_id = ? RETURNING id', id, workspace);
  if (!rows.length) throw new ApiError(404, 'not_found', 'That key does not exist.');
}

/** Clears out what has expired. Runs once an hour, a batch at a time. */
export async function tidy(services: Services): Promise<void> {
  const now = clock(services);
  const expired = await services.db.all<{ id: string; workspace_id: string }>(
    'SELECT id, workspace_id FROM recordings WHERE expires_ms <= ? ORDER BY expires_ms LIMIT 40', now);
  for (const [workspace, rows] of Map.groupBy(expired, (row) => row.workspace_id)) {
    const ids = rows.map((row) => row.id);
    await services.vaults(workspace).drop(ids);
    await services.db.all(`DELETE FROM recordings WHERE id IN (${ids.map(() => '?').join()})`, ...ids);
  }
  await services.db.batch([
    ['DELETE FROM counters WHERE expires_ms <= ?', now],
    // Workspaces a month old with nothing left in them.
    [`DELETE FROM workspaces WHERE created_ms <= ? AND id NOT IN (SELECT workspace_id FROM recordings)
        AND id NOT IN (SELECT workspace_id FROM api_keys)`, now - LIMITS.keepMs],
  ]);
}
