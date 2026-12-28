import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Db, Row, Value } from './db.ts';
import type { Sql } from './vault.ts';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

/** The service's database in a local file, or in memory for tests. */
export function sqlite(path = ':memory:'): { db: Db; sql: Sql } {
  const database = new DatabaseSync(path);
  database.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const { user_version: done } = database.prepare('PRAGMA user_version').get() as { user_version: number };
  const files = readdirSync(MIGRATIONS).sort();
  for (const file of files.slice(done)) database.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
  database.exec(`PRAGMA user_version = ${files.length}`);

  const run = (sql: string, values: Value[]) => database.prepare(sql).all(...values) as Row[];
  const db: Db = {
    async all<T>(sql: string, ...values: Value[]) {
      return run(sql, values) as T[];
    },
    async batch(statements) {
      database.exec('BEGIN IMMEDIATE');
      try {
        const rows = statements.map(([sql, ...values]) => run(sql, values));
        database.exec('COMMIT');
        return rows;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db, sql: (sql, ...values) => run(sql, values) };
}
