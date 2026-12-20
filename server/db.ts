import { mkdirSync } from 'node:fs';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { migrations } from './migrations.ts';

/** Minimal database interface shared by real PostgreSQL (pg) and embedded PGlite. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs fn inside one transaction; the callback gets a Db bound to that transaction. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const DATE_OID = 1082;

/** Real PostgreSQL. Used when DATABASE_URL is set (production). */
function fromPool(pool: pg.Pool): Db {
  return {
    async query(sql, params = []) {
      const res = await pool.query(sql, params as unknown[]);
      return res.rows;
    },
    async tx(fn) {
      const client = await pool.connect();
      const scoped: Db = {
        async query(sql, params = []) {
          return (await client.query(sql, params as unknown[])).rows;
        },
        tx: (inner) => inner(scoped),
        close: async () => {},
      };
      try {
        await client.query('begin');
        const out = await fn(scoped);
        await client.query('commit');
        return out;
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Embedded PostgreSQL (PGlite). Used locally and in tests: nothing to install. */
function fromPglite(lite: PGlite): Db {
  // PGlite runs one statement at a time, so a simple queue keeps transactions isolated.
  let chain: Promise<unknown> = Promise.resolve();
  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = chain.then(job, job);
    chain = next.catch(() => undefined);
    return next;
  };
  const raw = async (sql: string, params: unknown[] = []) =>
    (await lite.query(sql, params as unknown[])).rows as never[];
  return {
    query: (sql, params) => run(() => raw(sql, params)),
    tx: (fn) =>
      run(async () => {
        const scoped: Db = { query: raw, tx: (inner) => inner(scoped), close: async () => {} };
        await lite.exec('begin');
        try {
          const out = await fn(scoped);
          await lite.exec('commit');
          return out;
        } catch (err) {
          await lite.exec('rollback');
          throw err;
        }
      }),
    close: () => lite.close(),
  };
}

export async function openDb(opts: { url?: string; dataDir?: string } = {}): Promise<Db> {
  let db: Db;
  if (opts.url) {
    pg.types.setTypeParser(DATE_OID, (v) => v);
    // TLS is set in the connection string itself, e.g. ?sslmode=verify-full.
    db = fromPool(new pg.Pool({ connectionString: opts.url, max: 10 }));
  } else {
    if (opts.dataDir) mkdirSync(opts.dataDir, { recursive: true });
    const lite = await PGlite.create(opts.dataDir, { parsers: { [DATE_OID]: (v: string) => v } });
    db = fromPglite(lite);
  }
  await migrate(db);
  return db;
}

async function migrate(db: Db) {
  await db.query(`create table if not exists schema_migrations (
    id text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await db.query<{ id: string }>('select id from schema_migrations')).map((r) => r.id));
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.tx(async (t) => {
      for (const stmt of splitSql(m.sql)) await t.query(stmt);
      await t.query('insert into schema_migrations(id) values($1)', [m.id]);
    });
  }
}

/** Splits a migration on semicolons at line ends; migrations avoid function bodies with inner semicolons. */
function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
}
