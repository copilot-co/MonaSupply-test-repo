import { DatabaseSync, type StatementSync } from "node:sqlite";

export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface Statement {
  all(...parameters: unknown[]): unknown[];
  get(...parameters: unknown[]): unknown;
  run(...parameters: unknown[]): RunResult;
}

/** SQLite extended result code for a UNIQUE constraint failure. */
export const SQLITE_CONSTRAINT_UNIQUE = 2067;

/**
 * Thin wrapper over the built-in `node:sqlite` driver that adds nestable transactions.
 * `DatabaseSync` is used because it exists on every supported Node.js version.
 */
export class SqliteDatabase {
  readonly #db: DatabaseSync;
  #savepointDepth = 0;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
  }

  exec(source: string): this {
    this.#db.exec(source);
    return this;
  }

  pragma(source: string): unknown[] {
    return this.#db.prepare(`PRAGMA ${source}`).all();
  }

  prepare(source: string): Statement {
    return this.#db.prepare(source) as StatementSync as unknown as Statement;
  }

  /**
   * Returns a function that runs `callback` atomically. Each call uses a savepoint, so a
   * transaction started inside another one rolls back with its outer transaction.
   */
  transaction<T>(callback: () => T): () => T {
    return () => {
      const name = `monasupply_${this.#savepointDepth}`;
      this.#db.exec(`SAVEPOINT ${name}`);
      this.#savepointDepth += 1;
      try {
        const result = callback();
        this.#db.exec(`RELEASE ${name}`);
        return result;
      } catch (error) {
        this.#db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`);
        throw error;
      } finally {
        this.#savepointDepth -= 1;
      }
    };
  }

  close(): void {
    this.#db.close();
  }
}

export function isSqliteError(error: unknown, errcode: number): error is Error & { errcode: number } {
  return error instanceof Error && "errcode" in error && error.errcode === errcode;
}
