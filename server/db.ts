// The little of SQLite that the service needs, met by Cloudflare D1 when it is
// live and by Node's own SQLite everywhere else.

export type Value = string | number | null | Uint8Array;
export type Statement = [sql: string, ...values: Value[]];
export type Row = Record<string, unknown>;

export interface Db {
  all<T = Row>(sql: string, ...values: Value[]): Promise<T[]>;
  /** Runs every statement or none, and returns the rows of each. */
  batch(statements: Statement[]): Promise<Row[][]>;
}

interface D1Statement {
  bind(...values: Value[]): D1Statement;
  all(): Promise<{ results: Row[] }>;
}
export interface D1 {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<{ results: Row[] }[]>;
}

export function d1(database: D1): Db {
  return {
    async all<T>(sql: string, ...values: Value[]) {
      return (await database.prepare(sql).bind(...values).all()).results as T[];
    },
    async batch(statements) {
      const prepared = statements.map(([sql, ...values]) => database.prepare(sql).bind(...values));
      return (await database.batch(prepared)).map((result) => result.results);
    },
  };
}
