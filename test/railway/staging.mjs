// Creates fresh databases solely on a loopback PostgreSQL test instance.
// Never pass Railway or production credentials to this test.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { application, configuration } from '../../server/app.mjs';
import { bootstrap } from '../../server/accounts.mjs';
import { deliverOne } from '../../server/mail.mjs';
import { integration } from '../../server/infloww.mjs';
import { localDate } from '../../src/time.js';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const base = new URL(process.env.RAVELLE_TEST_PG);
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
const maintenance = new pg.Client({ connectionString: base.href });
await maintenance.connect();
const name = 'rail_qa_' + randomUUID().replaceAll('-', '');
await maintenance.query('CREATE DATABASE ' + name);
base.pathname = '/' + name;
const cfg = configuration({
  APP_ORIGIN: 'http://127.0.0.1:3000',
  DATABASE_URL: base.href,
  APP_SECRET: randomUUID(),
  RAVELLE_OWNER_EMAIL: 'owner@example.test',
  MAIL_PAUSED: 'true',
});
cfg.sender = 'test@example.test';
let app;
async function start() {
  app = await application(cfg, { log: () => {} });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  cfg.origin = 'http://127.0.0.1:' + app.server.address().port;
}
const db = () => app.store.raw;
const post = (path, fields = {}, cookie = '', origin = cfg.origin) =>
  fetch(cfg.origin + '/account/' + path, {
    method: 'POST',
    headers: { origin, cookie },
    body: new URLSearchParams(fields),
    redirect: 'manual',
  });
const get = (path, cookie = '') =>
  fetch(cfg.origin + path, { headers: { cookie }, redirect: 'manual' });
const password = 'test-only ' + randomUUID();
async function mail(kind, to) {
  let message;
  assert.ok(
    await deliverOne(db(), cfg, async (url, opts) => {
      assert.equal(url, 'https://api.resend.com/emails');
      message = JSON.parse(opts.body);
      return new Response(null, { status: 202 });
    }),
  );
  assert.ok(message.subject.toLowerCase().includes(kind));
  assert.deepEqual(message.to, [to]);
  return message.text.match(/token=([\w.-]+)/)?.[1];
}
async function login(type, email) {
  const result = await post(type, { email, password });
  assert.equal(result.status, 303, 'sign in ' + type);
  assert.match(
    result.headers.get('set-cookie'),
    /HttpOnly; Secure; SameSite=Lax/,
  );
  return result.headers.get('set-cookie').split(';')[0];
}
async function api(route, cookie, method = 'GET', data, expected = 200) {
  const res = await fetch(cfg.origin + '/api/' + route, {
    method,
    headers: {
      cookie,
      origin: cfg.origin,
      'content-type': 'application/json',
      'x-ravelle-request': '1',
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await res.json();
  assert.equal(res.status, expected, route + ' ' + JSON.stringify(json.error));
  return json;
}
try {
  await start();
  assert.equal((await get('/healthz')).status, 200);
  assert.equal((await get('/')).headers.get('location'), '/account/login');
  assert.equal((await get('/api/state')).status, 401);
  await bootstrap(db(), cfg.owner);
  const ownerToken = await mail('owner', cfg.owner);
  assert.equal(
    (await post('password', { token: ownerToken, password })).status,
    200,
  );
  assert.equal(
    (await post('password', { token: ownerToken, password })).status,
    400,
  );
  await assert.rejects(bootstrap(db(), cfg.owner));
  const owner = await login('admin-login', cfg.owner);
  assert.equal((await api('state', owner)).people.length, 0);
  assert.equal((await api('health', owner)).status, 'ok');
  console.info(
    'PASS empty production defaults, health, owner bootstrap and activation',
  );
  async function apply(email, role, decision) {
    const register = role === 'admin' ? 'admin-register' : 'register';
    assert.equal(
      (
        await post(register, {
          email,
          name: 'Applicant ' + role,
          reason: 'Operational duties',
        })
      ).status,
      200,
    );
    const { id } = await db()
      .prepare('SELECT id FROM accounts WHERE email=?')
      .get(email);
    assert.equal((await post('decision', { id, decision }, owner)).status, 409);
    assert.equal(
      (
        await post(role === 'admin' ? 'admin-login' : 'login', {
          email,
          password,
        })
      ).status,
      401,
    );
    if (role === 'admin') {
      await deliverOne(
        db(),
        cfg,
        async () => new Response(null, { status: 503 }),
      );
      assert.equal(
        (
          await db()
            .prepare(
              'SELECT count(*) AS n FROM mail_jobs WHERE recipient=? AND attempts=1',
            )
            .get(email)
        ).n,
        1,
      );
      await db()
        .prepare('UPDATE mail_jobs SET due=0 WHERE recipient=?')
        .run(email);
    }
    const verify = await mail('verify', email);
    assert.equal((await get('/account/verify?token=' + verify)).status, 200);
    assert.equal((await post('verify', { token: verify })).status, 200);
    assert.equal((await post('verify', { token: verify })).status, 400);
    await mail('awaiting approval', cfg.owner);
    assert.equal(
      (
        await post(
          'decision',
          { id, decision },
          owner,
          'https://foreign.example.test',
        )
      ).status,
      403,
    );
    assert.equal((await post('decision', { id, decision }, owner)).status, 303);
    assert.equal((await post('decision', { id, decision }, owner)).status, 409);
    if (decision === 'reject') {
      await mail('declined', email);
      assert.equal((await post('login', { email, password })).status, 401);
      return;
    }
    const activation = await mail('approved', email);
    assert.equal(
      (await post('password', { token: activation, password })).status,
      200,
    );
    return login(role === 'admin' ? 'admin-login' : 'login', email);
  }
  const email = 'employee@example.test';
  let employee = await apply(email, 'employee', 'approve');
  const admin = await apply('manager@example.test', 'admin', 'approve');
  const other = await apply('coworker@example.test', 'employee', 'approve');
  await apply('declined@example.test', 'employee', 'reject');
  assert.equal((await post('admin-login', { email, password })).status, 401);
  for (const cookie of [admin, employee]) {
    assert.equal((await get('/account/approvals', cookie)).status, 403);
    assert.equal(
      (await post('decision', { decision: 'approve' }, cookie)).status,
      403,
    );
  }
  assert.match(
    await (await get('/account/approvals', owner)).text(),
    /declined@example.test/,
  );
  const state = await api('state', employee);
  assert.ok(!state.people);
  await api('models', employee, 'POST', { name: 'Forbidden' }, 403);
  console.info(
    'PASS verification, owner-only approve/reject, roles, notification routing and decision history',
  );
  const model = (await api('models', admin, 'POST', { name: 'QA model' })).id;
  const person = state.me.person;
  const shift = (
    await api('shifts', admin, 'POST', {
      person,
      model,
      date: localDate(Date.now()),
      start: '00:00',
      end: '23:59',
    })
  ).id;
  // Set a deterministic active shift spanning now, including midnight boundaries.
  await db()
    .prepare('UPDATE shifts SET start=?,end=? WHERE id=?')
    .run(Date.now() - 60000, Date.now() + 3600000, shift);
  await api('clock/in', employee, 'POST', { shift_id: shift });
  await api('clock/in', employee, 'POST', { shift_id: shift }, 409);
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR42mPU0tZhYGAAAAKRAINa53p/AAAAAElFTkSuQmCC';
  const receipt = {
    shift,
    amount: '123.45',
    description: 'Test',
    screenshot: { data: png, type: 'image/png' },
  };
  const { id } = await api('revenue', employee, 'POST', receipt);
  await api('revenue', employee, 'POST', receipt, 409);
  assert.equal(
    (await db().prepare('SELECT count(*) AS n FROM private_objects').get()).n,
    1,
  );

  const report = () => api('revenue-report', admin);
  assert.equal((await report()).kpis.total, 0);
  assert.equal(
    (await get('/api/revenue/' + id + '/evidence', other)).status,
    404,
  );
  assert.equal((await api('revenue', other)).rows.length, 0);
  await api('revenue/' + id, admin, 'PUT', { action: 'approve', revision: 1 });
  assert.equal((await report()).kpis.total, 12345);
  assert.equal((await api('revenue', admin)).rows.length, 1);
  const evidence = async (cookie) =>
    Buffer.from(
      await (
        await get('/api/revenue/' + id + '/evidence', cookie)
      ).arrayBuffer(),
    ).toString('base64');
  assert.equal(await evidence(employee), png);
  await api('clock/out', employee, 'POST', { shift_id: shift });
  const row = await api('shifts/' + shift, employee);
  const correction = await api('requests', employee, 'POST', {
    shift,
    revision: row.revision,
    reason: 'Test correction',
    clock_in: row.clock_in - 60000,
    clock_out: row.clock_out,
  });
  await api('requests/' + correction.id, admin, 'PUT', {
    status: 'approved',
    note: 'Verified',
  });
  console.info(
    'PASS clock-in/out, correction, revenue approval totals and private evidence',
  );
  const directory = (await api('state', admin)).people;
  const profile = directory.find((entry) => entry.id === person);
  await api(
    'people/' + person,
    admin,
    'PUT',
    { ...profile, email: 'different@example.test' },
    409,
  );
  const importRows = {
    id: randomUUID(),
    rows: [
      {
        employee: profile.name,
        discord: '',
        model: 'QA model',
        date: localDate(Date.now() + 86400000),
        start: '08:00',
        end: '16:00',
      },
    ],
  };
  // The test includes a second employee with the same display name. Disambiguate
  // using the existing directory editor before submitting the schedule.
  await api('people/' + person, admin, 'PUT', {
    ...profile,
    name: 'Import employee',
    active: true,
  });
  importRows.rows[0].employee = 'Import employee';
  assert.equal(
    (await api('import/review', admin, 'POST', importRows)).total,
    1,
  );
  assert.equal(
    (await api('import/confirm', admin, 'POST', importRows)).total,
    1,
  );
  assert.equal(
    (await api('import/confirm', admin, 'POST', importRows)).total,
    1,
  );
  assert.equal(
    (await db().prepare('SELECT count(*) AS n FROM shifts').get()).n,
    2,
  );
  await app.close();
  await start();
  assert.equal(await evidence(employee), png);
  assert.equal((await report()).kpis.total, 12345);
  await post('forgot', { email });
  const reset = await mail('reset', email);
  assert.equal(
    (await post('password', { token: reset, password })).status,
    200,
  );
  assert.equal((await get('/api/state', employee)).status, 401);
  employee = await login('login', email);
  assert.equal((await post('logout', {}, employee)).status, 303);
  assert.equal((await get('/api/state', employee)).status, 401);
  console.info(
    'PASS application restart, password reset, session revocation and logout',
  );
  assert.equal((await integration().sync('test')).status, 'disabled');
  const invalid = integration({
    enabled: true,
    db: db(),
    origin: 'https://provider.invalid',
    credentials: async () => ({}),
    adapter: {
      page: async () => ({ items: [{}], done: true, checkpoint: 'invalid' }),
      normalize: () => ({}),
    },
  });
  await assert.rejects(invalid.sync('invalid'), /Invalid normalized/);
  assert.equal(
    await db()
      .prepare('SELECT cursor FROM infloww_cursor WHERE stream=?')
      .get('invalid'),
    undefined,
  );
  let requests = 0;
  const connector = integration({
    enabled: true,
    db: db(),
    origin: 'https://provider.invalid',
    credentials: async () => ({}),
    wait: async () => {},
    log: () => {},
    send: async () =>
      ++requests === 1
        ? new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
        : Response.json([{ id: 'sample-external' }]),
    adapter: {
      page: async ({ request }) => ({
        items: await request('/test-fixture'),
        checkpoint: 'processed',
        done: true,
      }),
      normalize: (_stream, row) => ({
        externalId: row.id,
        fields: { count: 2 },
      }),
    },
  });
  assert.equal((await connector.sync('test')).status, 'complete');
  await connector.sync('test');
  assert.equal(
    (await db().prepare('SELECT count(*) AS n FROM infloww_records').get()).n,
    1,
  );
  console.info(
    'PASS disabled InFloww, adapter contract, throttling retry, idempotent upsert and checkpoint',
  );
  if (process.env.RAVELLE_QA_TOOLS) {
    const require = createRequire(
      resolve(process.env.RAVELLE_QA_TOOLS, 'package.json'),
    );
    const browser = await require('playwright-core').chromium.launch({
      executablePath: process.env.CHROMIUM_BIN || '/usr/bin/chromium',
      args: ['--no-sandbox', '--no-proxy-server'],
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      await page.goto(cfg.origin);
      await page.getByRole('link', { name: 'Administrator sign in' }).click();
      await page.getByLabel('Email', { exact: true }).fill(cfg.owner);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      assert.equal(
        new URL(page.url()).pathname,
        '/',
        (await page.locator('body').innerText()).slice(0, 180),
      );
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('link', { name: 'Account approvals' }).click();
      await page.getByRole('heading', { name: 'Previous decisions' }).waitFor();
      await page.goto(cfg.origin + '/account/logout');
      await page.getByRole('button', { name: 'Confirm sign out' }).click();
      assert.equal((await page.goto(cfg.origin + '/api/state')).status(), 401);
    } finally {
      await browser.close();
    }
    console.info(
      'PASS Chromium owner sign-in, approval history and sign-out on mobile viewport',
    );
  }
  if (process.env.PG_QA_BIN) {
    const dir = await mkdtemp(join(tmpdir(), 'ravelle-synthetic-'));
    const archive = join(dir, 'staging.dump');
    const env = {
      ...process.env,
      PGHOST: base.hostname,
      PGPORT: base.port,
      PGUSER: decodeURIComponent(base.username),
      PGPASSWORD: decodeURIComponent(base.password),
    };
    execFileSync(
      join(process.env.PG_QA_BIN, 'pg_dump'),
      ['-Fc', '--file', archive, name],
      { env },
    );
    assert.ok((await readFile(archive)).length > 1000);
    await maintenance.query('CREATE DATABASE ' + name + '_restore');
    execFileSync(
      join(process.env.PG_QA_BIN, 'pg_restore'),
      [
        '--exit-on-error',
        '--single-transaction',
        '--no-owner',
        '--no-acl',
        '-d',
        name + '_restore',
        archive,
      ],
      { env },
    );
    await app.close();
    base.pathname = '/' + name + '_restore';
    cfg.database = base.href;
    await start();
    assert.equal(await evidence(owner), png);
    assert.equal((await report()).kpis.total, 12345);
    assert.equal(
      (await get('/api/revenue/' + id + '/evidence', other)).status,
      404,
    );
    console.info(
      'PASS pg_dump and isolated pg_restore retain evidence bytes, private access and approved revenue',
    );
  }
} finally {
  await app?.close();
  await maintenance.end();
}
