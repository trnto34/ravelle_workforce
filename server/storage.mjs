import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';

// The workforce queries use SQLite-style bind markers. Translate only fixed SQL
// from the application. User data always travels separately in bind parameters.
function portableSQL(sql) {
  let index = 0;
  const ignore = sql.startsWith('INSERT OR IGNORE');
  sql = sql.replace(/^INSERT OR IGNORE/, 'INSERT');
  sql = sql.replace(
    /'(?:''|[^'])*'|"(?:""|[^"])*"|\?|\bend\b|\bAS ([a-zA-Z]\w*)|\bIS \?/g,
    (token, alias) => {
      if (token === '?') return '$' + ++index;
      if (token === 'IS ?') return 'IS NOT DISTINCT FROM $' + ++index;
      if (token === 'end') return '"end"';
      if (alias) return 'AS "' + alias + '"';
      return token;
    },
  );
  return ignore ? sql + ' ON CONFLICT DO NOTHING' : sql;
}
export async function openStore(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    max: 8,
    connectionTimeoutMillis: 5000,
    statement_timeout: 20000,
  });
  pool.on('error', () => console.error('Idle database connection failed'));
  const scope = new AsyncLocalStorage();
  const query = async (sql, args = []) => {
    const result = await (scope.getStore() || pool).query(sql, args);
    for (const field of result.fields || []) {
      if (![20, 1700].includes(field.dataTypeID)) continue;
      for (const row of result.rows)
        if (row[field.name] != null) {
          const n = Number(row[field.name]);
          if (!Number.isSafeInteger(n))
            throw Error('Database integer outside supported range');
          row[field.name] = n;
        }
    }
    return result;
  };
  const transaction = async (fn) => {
    if (scope.getStore()) return fn();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Recheck workforce guards after earlier commits, including concurrent imports.
      await client.query('SELECT pg_advisory_xact_lock(7294161)');
      const result = await scope.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  };
  const migrations = new URL('./migrations/', import.meta.url);
  try {
    await transaction(async () => {
      await query(
        'CREATE TABLE IF NOT EXISTS railway_migrations(name text PRIMARY KEY,digest text NOT NULL)',
      );
      for (const name of (await readdir(migrations))
        .filter((n) => n.endsWith('.sql'))
        .sort()) {
        const sql = await readFile(new URL(name, migrations), 'utf8');
        const hash = createHash('sha256').update(sql).digest('hex');
        const applied = (
          await query('SELECT digest FROM railway_migrations WHERE name=$1', [
            name,
          ])
        ).rows[0];
        if (applied && applied.digest !== hash)
          throw Error('Applied migration changed: ' + name);
        if (!applied) {
          await query(sql);
          await query('INSERT INTO railway_migrations VALUES($1,$2)', [
            name,
            hash,
          ]);
        }
      }
    });
  } catch (error) {
    await pool.end();
    throw error;
  }
  function prepare(sql) {
    const statement = portableSQL(sql);
    const get = async (...args) => (await query(statement, args)).rows[0];
    const all = async (...args) => (await query(statement, args)).rows;
    const run = (...args) => query(statement, args);
    return {
      get,
      all,
      run,
      bind: (...args) => ({
        first: () => get(...args),
        all: async () => ({ results: await all(...args) }),
        run: () => run(...args),
      }),
    };
  }
  const raw = { prepare, transaction, query };
  const DB = {
    prepare,
    batch: (items) =>
      transaction(async () => {
        for (const item of items) await item.run();
      }),
    tableCount: async (names) =>
      (
        await query(
          'SELECT count(*) AS n FROM information_schema.tables WHERE table_schema=current_schema() AND table_name=ANY($1::text[])',
          [names],
        )
      ).rows[0].n,
  };
  const EVIDENCE = {
    insertStatement: (key, bytes, mime) =>
      prepare('INSERT INTO private_objects VALUES(?,?,?)').bind(
        key,
        Buffer.from(bytes),
        mime,
      ),
    head: async (key) =>
      (
        await query(
          'SELECT octet_length(bytes) AS size FROM private_objects WHERE key=$1',
          [key],
        )
      ).rows[0],
    get: async (key) =>
      (
        await query('SELECT bytes AS body FROM private_objects WHERE key=$1', [
          key,
        ])
      ).rows[0],
    delete: (key) => query('DELETE FROM private_objects WHERE key=$1', [key]),
  };
  return { raw, DB, EVIDENCE, close: () => pool.end() };
}
