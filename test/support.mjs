import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { localTime } from '../src/time.js';
export const owner = {
    'oai-authenticated-user-id': 'owner-sub',
    'oai-authenticated-user-email': 'owner@example.test',
  },
  staff = {
    'oai-authenticated-user-id': 'employee-sub',
    'oai-authenticated-user-email': 'staff@example.test',
  };
export function fixture({
  bindings = {},
  database = ':memory:',
  migrate = true,
  afterBatch,
} = {}) {
  const raw = new DatabaseSync(database);
  if (migrate) {
    for (const name of fs
      .readdirSync('drizzle')
      .filter((n) => n.endsWith('.sql'))
      .sort())
      raw.exec(fs.readFileSync('drizzle/' + name, 'utf8'));
  }
  class Statement {
    constructor(q, values = []) {
      this.q = q;
      this.v = values;
    }
    bind(...v) {
      return new Statement(this.q, v);
    }
    async first() {
      return raw.prepare(this.q).get(...this.v) || null;
    }
    async all() {
      return { results: raw.prepare(this.q).all(...this.v) };
    }
    async run() {
      return raw.prepare(this.q).run(...this.v);
    }
  }
  const DB = {
    prepare: (q) => new Statement(q),
    batch: async (arr) => {
      raw.exec('BEGIN');
      try {
        for (const s of arr) await s.run();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
      await afterBatch?.();
      return [];
    },
  };
  let now = localTime('2026-12-01', '12:00');
  async function req(path = 'state', method = 'GET', body, headers = owner) {
    return handleApi(
      new Request('https://ravelle.test/api/' + path, {
        method,
        headers: {
          ...Object.fromEntries(new Headers(headers)),
          'x-ravelle-request': '1',
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      {
        RAVELLE_DEMO_MODE:'true',
        ...bindings,
        DB,
        RAVELLE_OWNER_EMAIL: 'owner@example.test',
        RAVELLE_SERVICE_KEY: 'unit-service-key',
      },
      now,
    );
  }
  async function prepare() {
    const s = await req();
    const person = (
      await req('people', 'POST', {
        name: 'Test employee',
        email: 'staff@example.test',
        discord: 'staff',
        discord_id: '123456789012345678',
      })
    ).id;
    const model = s.models[0].id;
    const shift = (
      await req('shifts', 'POST', {
        person,
        model,
        date: '2026-12-01',
        start: '12:00',
        end: '16:00',
      })
    ).id;
    return { person, model, shift };
  }
  return { raw, req, prepare, set: (t) => (now = t), base: now };
}
