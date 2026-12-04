import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

const localRequire = createRequire(resolve(process.env.RAVELLE_QA_TOOLS || '.', 'package.json'));
const { Miniflare } = localRequire('miniflare');
const { chromium } = localRequire('playwright-core');
const candidate = process.cwd();
const previous = '5da20da6f1e61adee7f1cacb4eb838ca4227c71f';
const temp = await mkdtemp(resolve(tmpdir(), 'ravelle-synthetic-'));
const fixtureToken = randomUUID();
const ownerEmail = 'owner@example.test';
const employeeEmail = 'employee@example.test';
const coworkerEmail = 'coworker@example.test';
const users = {
  owner: ['owner-sub', ownerEmail],
  employee: ['employee-sub', employeeEmail],
  coworker: ['coworker-sub', coworkerEmail],
};
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR42mPU0tZhYGAAAAKRAINa53p/AAAAAElFTkSuQmCC';
const harness = `
import ravelle from './release.mjs';
export default {
  async fetch(req,env) {
    const url = new URL(req.url);
    if (url.hostname !== 'fixture.invalid') return ravelle.fetch(req,env);
    if (req.headers.get('x-fixture-token') !== env.FIXTURE_TOKEN) return new Response(null, {status:403});
    const data = await req.json();
    if (url.pathname === '/columns') return Response.json((await env.DB.prepare(data.query).all()).results);
    if (url.pathname === '/objects') return Response.json((await env.EVIDENCE.list()).objects.map(o => o.key));
    return Response.json(await env.DB.batch(data.statements.map(s => env.DB.prepare(s))));
  }
};
`;
const open = async (revision, name) => new Miniflare({
  cf: false, host: '127.0.0.1', name: 'ravelle-phase1',
  compatibilityDate: '2026-07-30', modulesRoot: temp,
  modules: [
    { type: 'ESModule', path: resolve(temp,'harness.mjs'), contents: harness },
    { type: 'ESModule', path: resolve(temp,'release.mjs'), contents: revision === previous
      ? execFileSync('git', ['show', previous + ':dist/server/index.js'], {encoding:'utf8', maxBuffer:16*1024*1024})
      : await readFile(resolve(candidate, 'dist/server/index.js'), 'utf8') },
  ],
  d1Databases: { DB: 'phase1-' + name }, d1Persist: resolve(temp, 'd1'),
  r2Buckets: { EVIDENCE: 'phase1-' + name }, r2Persist: resolve(temp, 'r2'),
  bindings: { RAVELLE_OWNER_EMAIL: ownerEmail, FIXTURE_TOKEN: fixtureToken },
});
async function fixture(app, path, data) {
  const res = await app.dispatchFetch('http://fixture.invalid/' + path, { method: 'POST', headers: {'x-fixture-token':fixtureToken}, body: JSON.stringify(data) });
  const body = await res.text();
  assert.equal(res.status, 200, body);
  return JSON.parse(body);
}
async function migrate(app, first, last) {
  const files = (await readdir(candidate + '/drizzle')).filter(f => f.endsWith('.sql')).sort();
  for (const sql of files.slice(first, last)) {
    const statements = (await readFile(candidate + '/drizzle/' + sql, 'utf8'))
      .split('--> statement-breakpoint').map(s => s.trim()).filter(Boolean);
    await fixture(app, 'batch', { statements });
  }
}
function headers(identity) {
  const user = users[identity];
  return user ? { 'oai-authenticated-user-id': user[0], 'oai-authenticated-user-email': user[1] } : {};
}
async function api(app, path, { identity = 'owner', method = 'GET', data, status = 200, extra = {} } = {}) {
  const response = await app.dispatchFetch('http://ravelle.test/api/' + path, {
    method, headers: { 'x-ravelle-request': '1', ...headers(identity), ...extra },
    body: data == null ? undefined : JSON.stringify(data),
  });
  assert.equal(response.status, status, path + ' ' + (response.status === status ? '' : await response.text()));
  if (response.headers.get('content-type')?.includes('application/json')) return response.json();
  return response;
}
async function prepare(app, name) {
  const before = await api(app, 'state');
  const person = (await api(app, 'people', { method: 'POST', data: { name, email: employeeEmail } })).id;
  const coworker = (await api(app, 'people', { method: 'POST', data: { name: 'Other Employee', email: coworkerEmail } })).id;
  const model = (await api(app, 'models', { method: 'POST', data: { name: 'Illustration Studio' } })).id;
  const date = before.today;
  const shift = (await api(app, 'shifts', { method: 'POST', data: { person, model, date, start: '00:00', end: '23:59' } })).id;
  assert.equal((await api(app, 'state', { identity: 'employee' })).me.person, person);
  assert.equal((await api(app, 'state', { identity: 'coworker' })).me.person, coworker);
  await api(app, 'clock/in', { method: 'POST', identity: 'employee', data: { shift_id: shift } });
  return { person, coworker, model, date, shift, before };
}
async function submit(app, shift, amount) {
  return api(app, 'revenue', { method: 'POST', identity: 'employee', data: {
    shift, amount, description: 'Isolated browser fixture', screenshot: { type: 'image/png', data: png },
  } });
}
async function change(app, id, action, reason) {
  const row = (await api(app, 'revenue')).rows.find(r => r.id === id);
  await api(app, 'revenue/' + id, { method: 'PUT', data: { revision: row.revision, action, reason } });
}
async function evidence(app, id) {
  const result = await api(app, 'revenue/' + id + '/evidence?download=1', { identity: 'employee' });
  assert.equal(result.headers.get('content-type'), 'image/png');
  assert.match(result.headers.get('cache-control'), /private, no-store/);
  assert.match(result.headers.get('content-disposition'), /^attachment/);
  assert.equal(Buffer.from(await result.arrayBuffer()).toString('base64'), png);
}

async function nativeChecks() {
  let upgrade = await open(previous, 'upgrade');
  try {
    await migrate(upgrade, 0, 3);
    const saved = await prepare(upgrade, 'Legacy Employee');
    assert.ok(saved.before.people.some(p => p.sample));
    const receipt = await submit(upgrade, saved.shift, '123.45');
    await change(upgrade, receipt.id, 'approve');
    await api(upgrade, 'clock/out', { method: 'POST', identity: 'employee', data: { shift_id: saved.shift } });
    const snapshot = await fixture(upgrade, 'columns', { query: 'SELECT id,shift,person,model,cents,status,evidence_key FROM revenue_submissions' });
    await upgrade.dispose();
    upgrade = await open(candidate, 'upgrade');
    await api(upgrade, 'health', { status: 503 });
    await migrate(upgrade, 3, 4);
    assert.deepEqual(await api(upgrade, 'health'), { status: 'ok' });
    assert.deepEqual(await fixture(upgrade, 'columns', { query: 'SELECT id,shift,person,model,cents,status,evidence_key FROM revenue_submissions' }), snapshot);
    assert.equal((await api(upgrade, 'state', { identity: 'employee' })).me.person, saved.person);
    await api(upgrade, 'state', { extra: { 'x-ravelle-view': 'employee' }, status: 403 });
    await evidence(upgrade, receipt.id);
    assert.equal((await api(upgrade, 'revenue-report?from=' + saved.date + '&to=' + saved.date)).totals.cents, 12345);
    await upgrade.dispose();
    upgrade = await open(previous, 'upgrade');
    await evidence(upgrade, receipt.id);
    assert.deepEqual(await fixture(upgrade, 'columns', { query: 'PRAGMA foreign_key_check' }), []);
    await upgrade.dispose();
    upgrade = undefined;
    const sqliteDirectory = resolve(temp, 'd1', 'miniflare-D1DatabaseObject');
    const files = (await readdir(sqliteDirectory)).filter(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
    assert.equal(files.length, 1);
    const db = new DatabaseSync(resolve(sqliteDirectory, files[0]), { readOnly: true });
    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    } finally {
      db.close();
    }
    console.log('PASS old artifact → blocked readiness before 0003 → candidate on migrated persistent D1/R2 → old artifact; cents, identity, screenshot and integrity retained');
  } finally {
    await upgrade?.dispose();
  }

  const fresh = await open(candidate, 'fresh');
  try {
    await migrate(fresh, 0, 4);
    assert.deepEqual(await api(fresh, 'health'), { status: 'ok' });
    const { shift, date, before } = await prepare(fresh, 'Isolated Employee');
    assert.deepEqual([before.people.length, before.models.length, before.rows.length], [0,0,0]);
    await api(fresh, 'clock/in', { method: 'POST', identity: 'employee', data: { shift_id: shift }, status: 409 });
    await fixture(fresh, 'batch', { statements: ["CREATE TRIGGER fixture_rollback BEFORE INSERT ON revenue_audit BEGIN SELECT RAISE(ABORT, 'isolated rollback'); END"] });
    await api(fresh, 'revenue', { method: 'POST', identity: 'employee', data: { shift, amount: '20.35', screenshot: { type: 'image/png', data: png } }, status: 409 });
    assert.deepEqual(await fixture(fresh, 'objects', {}), []);
    await fixture(fresh, 'batch', { statements: ['DROP TRIGGER fixture_rollback'] });
    const competingWrites = async (path, data) => {
      const send = () => fresh.dispatchFetch('http://ravelle.test/api/' + path, {
        method:'POST', headers:{...headers('employee'),'x-ravelle-request':'1'}, body: JSON.stringify(data)
      });
      const responses = await Promise.all([send(),send()]);
      assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
      return responses.find(r=>r.status === 200).json();
    };
    const receipt = await competingWrites('revenue', {shift, amount:'20.35', screenshot:{type:'image/png', data:png}});
    assert.equal((await fixture(fresh,'objects',{})).length,1);
    const report = () => api(fresh,'revenue-report?from=' + date + '&to=' + date);
    assert.equal((await report()).totals.cents, 0);
    assert.equal((await report()).totals.pending, 2035);
    await change(fresh, receipt.id, 'reject', 'Please verify the amount.');
    assert.equal((await report()).totals.cents, 0);
    assert.equal((await report()).totals.rejected, 2035);
    const row = (await api(fresh, 'revenue', { identity: 'employee' })).rows[0];
    await api(fresh, 'revenue/' + receipt.id, { method: 'PUT', identity: 'employee', data: { revision: row.revision, amount: '20.36' } });
    await change(fresh, receipt.id, 'approve');
    assert.equal((await report()).totals.cents, 2036);
    await evidence(fresh, receipt.id);
    await api(fresh, 'revenue/' + receipt.id + '/evidence', {identity:'anonymous', status:401});
    await api(fresh, 'revenue/' + receipt.id + '/evidence', {identity:'coworker', status:404});
    await competingWrites('clock/out', {shift_id:shift});
    console.log('PASS simultaneous receipt writes and clock-outs: one success and one conflict each');
    console.log('PASS fresh Worker on D1/R2 emulator, managed-ready bootstrap, transactional rollback cleanup, attendance, all three revenue statuses, evidence and precise cents');
    await matrix(fresh);
  } finally {
    await fresh.dispose();
  }
}

async function matrix(app) {
  const server = createServer(async (incoming, outgoing) => {
    const url = new URL(incoming.url, 'http://127.0.0.1:' + server.address().port);
    if (url.hostname !== '127.0.0.1') { outgoing.writeHead(400); outgoing.end(); return; }
    const identity = incoming.headers['x-local-fixture-role'];
    try {
      const requestHeaders = new Headers();
      for (const [name,value] of Object.entries(incoming.headers))
        if (typeof value === 'string' && !['x-local-fixture-role','host'].includes(name)) requestHeaders.set(name,value);
      for (const [name,value] of Object.entries(headers(identity))) requestHeaders.set(name,value);
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const response = await app.dispatchFetch(url, {
        method: incoming.method, headers: requestHeaders,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
      else outgoing.end();
    } catch (error) {
      outgoing.writeHead(500); outgoing.end('Isolated harness request failed');
      console.error(error.message);
    }
  });
  await new Promise((done) => server.listen(0,'127.0.0.1',done));
  const url = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const viewports = [[1440,950],[1280,800],[768,1024],[390,844]];
    const routes = {
      owner: [['overview','Workforce overview'],['schedule','Schedule'],['attendance','Attendance'],['employees','Employees'],
        ['models','Social media models'],['requests','Requests'],['revenue analytics','Revenue Analytics'],['revenue submissions','Revenue Submissions'],['settings','Settings']],
      employee: [['my workspace','My workspace'],['my schedule','My schedule'],['my attendance','My attendance'],['my requests','My requests'],['my revenue','My Revenue']],
    };
    let count = 0;
    const failures = [];
    for (const [width,height] of viewports) {
      for (const [role,items] of Object.entries(routes)) {
        const context = await browser.newContext({ viewport: {width,height}, extraHTTPHeaders: { 'x-local-fixture-role': role } });
        for (const [hash,title] of items) {
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', e => errors.push(e.message));
          page.on('console', m => { if(['warning','error'].includes(m.type())) errors.push(m.text()); });
          page.on('response', r => { if(r.status()>=400) errors.push(r.status() + ' ' + new URL(r.url()).pathname); });
          try {
            await page.goto(url + (role === 'employee' ? '/employee' : '/') + '#' + encodeURIComponent(hash));
            await page.getByRole('heading', { level:1, name:title, exact:true }).waitFor({timeout:10000});
            await page.waitForLoadState('networkidle');
            await page.evaluate(() => document.fonts.ready);
            assert.ok(await page.locator('.page').innerText());
            assert.equal(await page.getByRole('alert').count(),0);
            const { scrollWidth,clientWidth } = await page.evaluate(() => ({
              scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
            }));
            assert.ok(scrollWidth <= clientWidth + 1, 'Document ' + scrollWidth + 'px exceeds viewport ' + clientWidth + 'px');
            if (width === 390) {
              await page.getByRole('button', {name:'Open menu'}).click();
              await page.getByRole('navigation', {name:'Workspace'}).getByRole('button', {name:title === 'Workforce overview' ? 'Overview' : title === 'Social media models' ? 'Models' : title, exact:true}).click();
              assert.equal(await page.getByRole('button', {name:'Open menu'}).getAttribute('aria-expanded'),'false');
            }
            if (width === 1440 && hash === 'schedule') {
              for (const [label,n] of [['Day',1],['Week',7],['Month',null]]) {
                await page.getByRole('button',{name:label,exact:true}).click();
                const count=await page.locator('.calday').count();
                if (n) assert.equal(count,n); else assert.ok([28,35,42].includes(count));
              }
              await page.getByRole('button',{name:'Next period'}).click();
              await page.getByRole('button',{name:'Previous period'}).click();
              await page.getByRole('button',{name:'Today',exact:true}).click();
              await page.getByRole('button',{name:'Import schedule'}).click();
              await page.getByRole('dialog').waitFor();
              await page.keyboard.press('Escape');
            }
            if(width === 1440 && ['employees','models'].includes(hash)) {
              const field=page.getByRole('textbox',{name:'Search '+hash});
              await field.fill('unique missing entry');
              await page.getByText('No search results',{exact:true}).waitFor();
              await page.getByRole('button',{name:'Clear filters'}).click();
              assert.equal(await field.inputValue(),'');
              const employee = hash === 'employees';
              const kind = employee ? 'employee' : 'model';
              await page.getByRole('button',{name:'Add ' + kind,exact:true}).first().click();
              const dialog = page.getByRole('dialog');
              await dialog.getByRole('button',{name:'Save ' + kind}).click();
              assert.ok(await dialog.locator('input[name=name]:invalid').count());
              const profileName = 'Browser QA ' + kind;
              await dialog.getByLabel(employee ? 'Full name' : 'Model name').fill(profileName);
              if (employee) await dialog.getByLabel('Sign-in email').fill('browser.qa@example.test');
              await dialog.getByRole('button',{name:'Save ' + kind}).click();
              await dialog.waitFor({state:'hidden'});
              await field.fill(profileName);
              const row = page.getByRole('row').filter({hasText:profileName});
              await row.getByRole('button',{name:/edit/i}).click();
              await dialog.getByLabel('Status').selectOption('no');
              await dialog.getByRole('button',{name:'Save ' + kind}).click();
              await dialog.getByRole('button',{name:'Deactivate',exact:true}).click();
              await dialog.waitFor({state:'hidden'});
              await row.getByText('Inactive',{exact:true}).waitFor();
            }
            if (width === 1440 && hash === 'revenue analytics') {
              for (const period of ['daily','weekly','monthly','custom']) {
                const button = page.getByRole('button', {name:period,exact:true});
                await button.click();
                assert.equal(await button.getAttribute('aria-pressed'),'true');
              }
              for (const tab of ['Employee performance','Model performance','Company overview']) {
                const button = page.getByRole('button', {name:tab,exact:true});
                await button.click();
                assert.equal(await button.getAttribute('aria-pressed'),'true');
              }
              await page.getByLabel('Trend interval').selectOption('months');
              await page.getByLabel('Trend interval').selectOption('weeks');
              await page.getByLabel('Trend interval').selectOption('days');
              for (const format of ['csv','xlsx','pdf']) {
                await page.getByLabel('Export format').selectOption(format);
                const pending = page.waitForEvent('download');
                await page.getByRole('button',{name:'Export',exact:true}).click();
                const download = await pending;
                assert.ok(download.suggestedFilename().endsWith('.' + format));
                assert.equal(await download.failure(),null);
              }
            }
            const brokenImages = await page.locator('img').evaluateAll(images =>
              images.filter(img => img.complete && img.naturalWidth === 0).map(img => img.getAttribute('src')));
            assert.deepEqual(brokenImages, []);
            assert.deepEqual(errors, []);
            count++;
          } catch (e) {
            failures.push(role + ' / ' + hash + ' / ' + width + 'x' + height + ': ' + String(e).slice(0,450));
          } finally {
            await page.close();
          }
        }
        await context.close();
      }
    }
    console.log('Chromium route/viewport matrix: ' + count + '/56 passed, ' + failures.length + ' failed');
    for (const failure of failures) console.error(failure);
    assert.equal(failures.length,0);
  } finally {
    await browser.close();
    server.close();
  }
}

try {
  await nativeChecks();
} finally {
  await rm(temp, {recursive:true, force:true});
}
