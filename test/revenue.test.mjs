import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture, owner, staff } from './support.mjs';
import { localTime, minute } from '../src/time.js';

const png = {
  type: 'image/png',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR42mPU0tZhYGAAAAKRAINa53p/AAAAAElFTkSuQmCC',
};
const jpeg = {
  type: 'image/jpeg',
  data: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJUAQ//Z',
};
const coworker = {
  'oai-authenticated-user-id': 'coworker-sub',
  'oai-authenticated-user-email': 'coworker@example.test',
};

function evidenceBucket() {
  const objects = new Map();
  return {
    get size() {
      return objects.size;
    },
    async put(key, value, options = {}) {
      const bytes = await new Response(value).arrayBuffer();
      objects.set(key, { bytes, httpMetadata: options.httpMetadata || {} });
    },
    async get(key) {
      const o = objects.get(key);
      if (!o) return null;
      return {
        key,
        size: o.bytes.byteLength,
        httpMetadata: o.httpMetadata,
        body: new Response(o.bytes).body,
        arrayBuffer: () => Promise.resolve(o.bytes.slice(0)),
        writeHttpMetadata(headers) {
          if (o.httpMetadata.contentType)
            headers.set('Content-Type', o.httpMetadata.contentType);
        },
      };
    },
    async delete(key) {
      for (const k of Array.isArray(key) ? key : [key]) objects.delete(k);
    },
  };
}
function createWorkspace(t) {
  const f = fixture({ bindings: { EVIDENCE: evidenceBucket() } });
  t.after(() => f.raw.close());
  return f;
}
function submit(f, shift, amount = '123.45', identity = staff, overrides = {}) {
  return f.req(
    'revenue',
    'POST',
    {
      shift,
      amount,
      description: 'Shift receipts',
      screenshot: png,
      ...overrides,
    },
    identity,
  );
}
async function getRow(f, id, identity = owner) {
  const { rows } = await f.req('revenue', 'GET', null, identity);
  const row = rows.find((r) => r.id === id);
  assert.ok(row, 'submission exists on the authenticated listing');
  return row;
}
async function review(f, id, action, extra = {}) {
  const { revision } = await getRow(f, id);
  return f.req('revenue/' + id, 'PUT', { revision, action, ...extra });
}
async function registerCoworker(f) {
  return (
    await f.req('people', 'POST', {
      name: 'Second employee',
      email: coworker['oai-authenticated-user-email'],
    })
  ).id;
}
async function assertEvidence(f, id, identity, file, download = false) {
  const res = await f.req(
    'revenue/' + id + '/evidence' + (download ? '?download=1' : ''),
    'GET',
    null,
    identity,
  );
  assert.ok(res instanceof Response);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), file.type);
  assert.match(res.headers.get('cache-control') || '', /private|no-store/i);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  if (download)
    assert.match(res.headers.get('content-disposition') || '', /attachment/i);
  assert.deepEqual(
    Buffer.from(await res.arrayBuffer()),
    Buffer.from(file.data, 'base64'),
  );
}
const denied = (e) => [401, 403, 404].includes(e.status);
const invalid = (e) => [400, 413, 415, 422].includes(e.status);

test('shift ownership, worked-shift eligibility, duplicate protection and private screenshot replacement', async (t) => {
  const f = createWorkspace(t);
  const { person, model, shift } = await f.prepare();
  await registerCoworker(f);
  assert.ok(
    !(await f.req('revenue', 'GET', null, staff)).shifts.some(
      (r) => r.id === shift,
    ),
  );
  await assert.rejects(submit(f, shift), (e) =>
    [404, 409, 422].includes(e.status),
  );
  await f.req('clock/in', 'POST', { shift_id: shift }, staff);
  const mine = await f.req('revenue', 'GET', null, staff);
  assert.ok(mine.shifts.some((r) => r.id === shift));
  assert.ok(
    !(await f.req('revenue', 'GET', null, coworker)).shifts.some(
      (r) => r.id === shift,
    ),
  );
  await assert.rejects(submit(f, shift, '123.45', coworker), denied);
  const { id } = await submit(f, shift);
  const row = await getRow(f, id, staff);
  assert.equal(row.person, person);
  assert.equal(row.model, model);
  assert.equal(row.cents, 12345);
  assert.equal(row.status, 'pending');
  assert.ok(row.has_evidence);
  await assert.rejects(
    submit(f, shift),
    (e) => e.status === 409 || /unique|valid_write/i.test(e.message),
  );
  assert.equal((await f.req('revenue', 'GET', null, staff)).rows.length, 1);
  assert.equal(
    (await f.req('revenue?person=' + person, 'GET', null, coworker)).rows
      .length,
    0,
  );
  for (const viewer of [coworker, {}]) {
    await assert.rejects(
      f.req('revenue/' + id + '/evidence', 'GET', null, viewer),
      denied,
    );
    await assert.rejects(
      f.req('revenue/' + id + '/audit', 'GET', null, viewer),
      denied,
    );
  }
  await assert.rejects(
    f.req('revenue-report?from=2026-12-01&to=2026-12-01', 'GET', null, staff),
    denied,
  );
  await assert.rejects(
    f.req(
      'revenue/' + id,
      'PUT',
      { revision: row.revision, action: 'approve' },
      staff,
    ),
  );
  assert.equal((await getRow(f, id)).status, 'pending');
  await assertEvidence(f, id, staff, png);
  await assertEvidence(f, id, owner, png, true);

  await f.req(
    'revenue/' + id,
    'PUT',
    {
      revision: row.revision,
      amount: '10.01',
      description: 'Replaced the receipt',
      screenshot: jpeg,
    },
    staff,
  );
  assert.equal((await getRow(f, id, staff)).cents, 1001);
  await assertEvidence(f, id, owner, jpeg);
  await assert.rejects(
    f.req(
      'revenue/' + id,
      'PUT',
      {
        revision: row.revision,
        amount: '99.99',
        description: 'Old browser tab',
      },
      staff,
    ),
    (e) => e.status === 409 || /valid_write/i.test(e.message),
  );
  assert.equal((await getRow(f, id)).cents, 1001);
});

test('invalid monetary values and images are rejected before any submission becomes visible', async (t) => {
  const f = createWorkspace(t);
  const { shift } = await f.prepare();
  await f.req('clock/in', 'POST', { shift_id: shift }, staff);
  for (const amount of ['-1.00', '1.234', 'USD 5', 'NaN', 'Infinity']) {
    await assert.rejects(submit(f, shift, amount), invalid);
  }
  const badImages = [
    null,
    { type: 'image/svg+xml', data: Buffer.from('<svg/>').toString('base64') },
    { type: 'image/png', data: 'not*base64' },
    { type: 'image/jpeg', data: png.data },
    { type: 'image/png', data: Buffer.from('not an image').toString('base64') },
    {
      type: 'image/png',
      data: Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64'),
    },
  ];
  for (const screenshot of badImages) {
    await assert.rejects(
      submit(f, shift, '1.01', staff, { screenshot }),
      invalid,
    );
  }
  assert.equal((await f.req('revenue', 'GET', null, staff)).rows.length, 0);
  await assert.rejects(submit(f, shift, '1.01', {}), denied);
});

test('rejection explanations, private review notes, approval lock, authorized reopening and audit history', async (t) => {
  const f = createWorkspace(t);
  const { shift } = await f.prepare();
  await f.req('clock/in', 'POST', {}, staff);
  f.set(f.base + 120 * minute);
  await f.req('clock/out', 'POST', {}, staff);
  const { id } = await submit(f, shift);
  await assert.rejects(review(f, id, 'reject', { reason: ' ' }), invalid);
  await review(f, id, 'note', { note: 'Internal reconciliation 628451' });
  assert.ok(
    !JSON.stringify(await getRow(f, id, staff)).includes(
      'Internal reconciliation 628451',
    ),
  );
  await review(f, id, 'reject', {
    reason: 'Receipt does not match the amount',
  });
  const rejected = await getRow(f, id, staff);
  assert.equal(rejected.status, 'rejected');
  assert.match(JSON.stringify(rejected), /Receipt does not match/);
  await f.req(
    'revenue/' + id,
    'PUT',
    {
      revision: rejected.revision,
      amount: '89.95',
      description: 'Corrected the total',
    },
    staff,
  );
  assert.equal((await getRow(f, id)).status, 'pending');
  await review(f, id, 'approve');
  const approved = await getRow(f, id, staff);
  assert.equal(approved.status, 'approved');
  await assert.rejects(
    f.req(
      'revenue/' + id,
      'PUT',
      {
        revision: approved.revision,
        amount: '0.01',
        description: 'Attempt to change locked total',
      },
      staff,
    ),
    (e) => [403, 409].includes(e.status),
  );
  await review(f, id, 'correct', {
    amount: '80.01',
    note: 'Reconciled cash total',
  });
  assert.equal((await getRow(f, id)).cents, 8001);
  const { events } = await f.req('revenue/' + id + '/audit');
  assert.ok(events.length >= 5);
  assert.match(JSON.stringify(events), /owner@example.test|owner-sub/);
  assert.match(JSON.stringify(events), /Reconciled cash total/);
  assert.match(
    JSON.stringify(events),
    new RegExp(String(f.base + 120 * minute)),
  );
  await assert.rejects(
    f.req('revenue/' + id + '/audit', 'GET', null, staff),
    denied,
  );
  await review(f, id, 'reopen', { note: 'Employee may update again' });
  const reopened = await getRow(f, id, staff);
  assert.equal(reopened.status, 'pending');
  await f.req(
    'revenue/' + id,
    'PUT',
    {
      revision: reopened.revision,
      amount: '93.11',
      description: 'Updated after authorization',
    },
    staff,
  );
  assert.equal((await getRow(f, id)).cents, 9311);
});

test('approved amount and screenshot survive a fresh database connection and application requests', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ravelle-revenue-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const options = {
    database: join(directory, 'db.sqlite'),
    bindings: { EVIDENCE: evidenceBucket() },
  };
  const first = fixture(options);
  let id;
  try {
    const { shift } = await first.prepare();
    await first.req('clock/in', 'POST', {}, staff);
    ({ id } = await submit(first, shift, '19.99'));
    await review(first, id, 'approve');
  } finally {
    first.raw.close();
  }
  const next = fixture({ ...options, migrate: false });
  t.after(() => next.raw.close());
  const row = await getRow(next, id, staff);
  assert.equal(row.status, 'approved');
  assert.equal(row.cents, 1999);
  await assertEvidence(next, id, staff, png, true);
  const report = await next.req('revenue-report?from=2026-12-01&to=2026-12-01');
  assert.equal(report.totals.cents, 1999);
});

async function populatedReport(t) {
  const f = createWorkspace(t);
  const sampleModel = (await f.req()).models[0].id;
  const person = (
    await f.req('people', 'POST', {
      name: 'Test employee',
      email: 'staff@example.test',
    })
  ).id;
  const secondPerson = await registerCoworker(f);
  const otherModel = (await f.req('models', 'POST', { name: 'Second model' }))
    .id;
  async function worked(
    date,
    identity,
    employee,
    model,
    amount,
    decision,
    time = '10:00',
  ) {
    f.set(localTime(date, time));
    const shift = (
      await f.req('shifts', 'POST', {
        date,
        person: employee,
        model,
        start: time,
        end: '19:00',
      })
    ).id;
    await f.req('clock/in', 'POST', { shift_id: shift }, identity);
    f.set(localTime(date, '19:00'));
    await f.req('clock/out', 'POST', { shift_id: shift }, identity);
    if (!amount) return;
    const { id } = await submit(f, shift, amount, identity);
    if (decision)
      await review(
        f,
        id,
        decision,
        decision === 'reject'
          ? { reason: 'Duplicate receipt outside this shift' }
          : {},
      );
  }
  await worked('2026-11-29', staff, person, sampleModel, '100.01', 'approve');
  await worked('2026-11-30', staff, person, otherModel, '59.99');
  await worked(
    '2026-11-30',
    coworker,
    secondPerson,
    sampleModel,
    '49.96',
    'approve',
  );
  await worked(
    '2026-12-01',
    staff,
    person,
    otherModel,
    '100.03',
    'approve',
    '00:30',
  );
  await worked(
    '2026-12-01',
    coworker,
    secondPerson,
    otherModel,
    '666.66',
    'reject',
  );
  return { f, person, secondPerson, sampleModel, otherModel };
}
test('official reports group approved cents by Sarajevo shift date, employee, model, week and month', async (t) => {
  const { f, person, secondPerson, sampleModel, otherModel } =
    await populatedReport(t);
  const base = 'revenue-report?from=2026-11-29&to=2026-12-01';
  const report = await f.req(base);
  assert.equal(report.totals.cents, 25000);
  assert.equal(report.totals.count, 5);
  assert.equal(report.totals.pending, 5999);
  assert.equal(report.totals.rejected, 66666);
  assert.equal(report.kpis.total, 25000);
  assert.equal(report.kpis.today, 10003);
  assert.equal(report.kpis.week, 14999);
  assert.equal(report.kpis.month, 10003);
  assert.equal(report.kpis.pending, 5999);
  assert.equal(report.kpis.count, 5);
  assert.equal(report.kpis.changes.today, 100.2);
  assert.equal(report.kpis.changes.week, null);
  assert.equal(report.kpis.changes.month, null);
  assert.equal(report.totals.worked, 5);
  assert.equal(report.totals.completed, 5);
  assert.equal(report.totals.average, 5000);
  assert.deepEqual(
    Object.fromEntries(report.people.map((r) => [r.id, r.cents])),
    {
      [person]: 20004,
      [secondPerson]: 4996,
    },
  );
  assert.deepEqual(
    Object.fromEntries(report.models.map((r) => [r.id, r.cents])),
    {
      [sampleModel]: 14997,
      [otherModel]: 10003,
    },
  );
  assert.deepEqual(
    Object.fromEntries(report.days.map((r) => [r.date, r.cents])),
    {
      '2026-11-29': 10001,
      '2026-11-30': 4996,
      '2026-12-01': 10003,
    },
  );
  assert.deepEqual(
    report.weeks.map((r) => r.cents).sort((a, b) => a - b),
    [10001, 14999],
  );
  assert.deepEqual(
    report.months.map((r) => r.cents).sort((a, b) => a - b),
    [10003, 14997],
  );
  for (const [filter, expected] of [
    ['person=' + person, 20004],
    ['model=' + sampleModel, 14997],
    ['person=' + person + '&model=' + otherModel, 10003],
    ['status=approved', 25000],
    ['status=pending', 0],
    ['status=rejected', 0],
  ]) {
    assert.equal(
      (await f.req(base + '&' + filter)).totals.cents,
      expected,
      filter,
    );
  }
  assert.equal(
    (await f.req('revenue-report?from=2026-12-01&to=2026-12-01')).totals.cents,
    10003,
  );
  assert.equal(
    (await f.req('revenue-report?from=2026-11-30&to=2026-11-30')).totals.cents,
    4996,
  );
  assert.equal(
    (await f.req('revenue-report?from=2025-01-01&to=2025-01-01')).totals.cents,
    0,
  );
  await assert.rejects(
    f.req('revenue-report?from=2026-12-29&to=2026-12-01'),
    invalid,
  );
  assert.deepEqual(
    (
      await f.req(
        'revenue?from=2026-11-29&to=2026-12-01&status=pending&person=' +
          person +
          '&model=' +
          otherModel,
      )
    ).rows.map((r) => r.cents),
    [5999],
  );
  assert.equal(
    (await f.req('records?from=2026-11-29&to=2026-12-01&person=' + person)).rows
      .length,
    3,
  );
});

test('large photographic evidence is accepted and a failed database transaction leaves no dangling receipt', async (t) => {
  const bucket = evidenceBucket();
  const f = fixture({ bindings: { EVIDENCE: bucket } });
  t.after(() => f.raw.close());
  const { shift } = await f.prepare();
  await f.req('clock/in', 'POST', {}, staff);
  // Insert five legal JPEG comment segments to exercise payloads over the normal API JSON cap.
  const image = Buffer.from(jpeg.data, 'base64');
  const comment = Buffer.concat([
    Buffer.from([255, 254, 255, 255]),
    Buffer.alloc(65533, 65),
  ]);
  const screenshot = {
    type: 'image/jpeg',
    data: Buffer.concat([
      image.subarray(0, 2),
      ...Array(5).fill(comment),
      image.subarray(2),
    ]).toString('base64'),
  };
  f.raw.exec(
    "CREATE TRIGGER audit_failure BEFORE INSERT ON revenue_audit BEGIN SELECT RAISE(ABORT, 'test transaction failure'); END",
  );
  await assert.rejects(
    submit(f, shift, '0.10', staff, { screenshot }),
    /test transaction failure/,
  );
  assert.equal(bucket.size, 0);
  assert.deepEqual((await f.req('revenue', 'GET', null, staff)).rows, []);
  f.raw.exec('DROP TRIGGER audit_failure');
  const { id } = await submit(f, shift, '0.10', staff, { screenshot });
  assert.equal(bucket.size, 1);
  assert.equal((await getRow(f, id)).cents, 10);
  await assertEvidence(f, id, owner, screenshot);
});

test('sample submissions move from the pending queue into every approved breakdown exactly once', async (t) => {
  const f = createWorkspace(t),
    employee = { ...owner, 'x-ravelle-view': 'employee' };
  await f.req('state');
  const { id: shift } = await f.req('clock/in', 'POST', {}, employee);
  const { id } = await submit(f, shift, '999.99', employee);
  const row = await getRow(f, id, owner);
  assert.equal(row.status, 'pending');
  assert.equal(row.shift, shift);
  assert.ok(row.sample);
  await assertEvidence(f, id, owner, png);
  const path = 'revenue-report?from=2026-12-01&to=2026-12-01';
  const pending = await f.req(path);
  assert.equal(pending.kpis.pendingCount, 1);
  assert.equal(pending.kpis.pending, 99999);
  assert.equal(pending.kpis.total, 0);
  const outside = await f.req('revenue-report?from=2026-11-01&to=2026-11-30');
  assert.equal(outside.kpis.pendingCount, 1);
  assert.equal(outside.totals.count, 0);
  await review(f, id, 'approve');
  const report = await f.req(path);
  assert.equal(report.kpis.pendingCount, 0);
  for (const field of ['total', 'today', 'week', 'month'])
    assert.equal(report.kpis[field], 99999, field);
  for (const key of ['people', 'models', 'days', 'weeks', 'months'])
    assert.deepEqual(
      report[key].map((r) => r.cents),
      [99999],
      key,
    );
  assert.equal(report.totals.count, 1);
  assert.equal(report.totals.worked, 1);
  assert.equal(report.totals.cents, 99999);
  assert.equal(
    (await f.req(path + '&person=' + row.person + '&model=' + row.model)).totals
      .cents,
    99999,
  );
});

test('filtered CSV, XLSX and PDF reports contain management-ready USD results', async (t) => {
  const { f, person, sampleModel } = await populatedReport(t);
  const report = await f.req(
    'revenue-report?from=2026-11-29&to=2026-12-01&status=approved&person=' +
      person +
      '&model=' +
      sampleModel,
  );
  const { makeRevenueExport } = await import('../ui/revenue-export.js');
  const { parseCSV } = await import('../ui/sheets.js');
  const { default: ExcelJS } = await import('exceljs');
  const filters = {
    employee: 'Test employee (selected)',
    model: report.models[0].name + ' (selected)',
  };
  function verifyGrid(rows) {
    const text = rows.map((row) => row.join(' | ')).join('\n');
    for (const value of [
      '2026-11-29',
      '2026-12-01',
      filters.employee,
      filters.model,
      '100.01',
    ]) {
      assert.ok(text.includes(value), 'export includes ' + value);
    }
    assert.match(text, /approved/i);
    assert.match(text, /USD|\$/);
    assert.ok(
      rows.some(
        (row) =>
          row.some((cell) => String(cell).includes('Test employee')) &&
          row.some((cell) => String(cell).includes('100.01')),
      ),
      'employee breakdown contains its attributed amount',
    );
  }
  const csv = await makeRevenueExport(report, 'csv', filters);
  verifyGrid(parseCSV(await csv.text()));

  const xlsx = await makeRevenueExport(report, 'xlsx', filters);
  assert.match(xlsx.type, /spreadsheetml/);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await xlsx.arrayBuffer());
  const rows = [];
  for (const sheet of workbook.worksheets)
    sheet.eachRow((row) => rows.push(row.values.slice(1)));
  verifyGrid(rows);

  const pdf = await makeRevenueExport(report, 'pdf', filters);
  assert.equal(pdf.type, 'application/pdf');
  const binary = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.match(binary, /^%PDF-/);
  assert.match(binary, /\/Type\s*\/Page\b/);
  assert.match(binary, /%%EOF\s*$/);
});

test('large submission registers page without duplicating amounts or leaking employees',async t=>{
 const f=createWorkspace(t);const {person,model}=await f.prepare();
 const shift=f.raw.prepare('INSERT INTO shifts(id,person,model,start,end,clock_in,clock_out) VALUES(?,?,?,?,?,?,?)');
 const revenue=f.raw.prepare("INSERT INTO revenue_submissions(id,shift,person,model,shift_start,cents,description,evidence_key,mime,created,updated,status) VALUES(?,?,?,?,?,100,'','fixture','image/png',?,?,'approved')");
 f.raw.exec('BEGIN');
 for(let i=0;i<1200;i++){const start=f.base+i*60000;shift.run('large-'+i,person,model,start,start+60000,start,start+60000);revenue.run('receipt-'+i,'large-'+i,person,model,start,start,start)}
 f.raw.exec('COMMIT');
 const first=await f.req('revenue?page=0'),last=await f.req('revenue?page=39');
 assert.equal(first.rows.length,30);assert.ok(first.hasMore);assert.equal(last.rows.length,30);assert.equal(last.hasMore,false);
 assert.equal(first.rows[0].id,'receipt-1199');assert.equal(last.rows.at(-1).id,'receipt-0');
 assert.equal((await f.req('revenue-report?from=2026-12-01&to=2026-12-03')).totals.cents,120000);
 await registerCoworker(f);assert.equal((await f.req('revenue?page=0','GET',null,coworker)).rows.length,0);
});

test('upload attempts are bounded per employee before body processing and recover next minute',async t=>{
 const f=createWorkspace(t);const {shift}=await f.prepare();
 for(let i=0;i<30;i++)await assert.rejects(f.req('revenue','POST',{},staff),e=>e.status===422);
 await assert.rejects(submit(f,shift,'10.00'),e=>e.status===429);
 f.set(f.base+60000);await f.req('clock/in','POST',{},staff);
 const { id } = await submit(f,shift,'10.00');
 assert.ok(id);
 f.set(f.base);
 await assert.rejects(f.req('revenue','POST',{},staff),e=>e.status===429);
 f.set(f.base+60000);
 assert.equal(f.raw.prepare('SELECT attempts FROM revenue_write_windows').get().attempts, 1);
});


test('an unconfirmed commit preserves uploaded bytes and the audit reference after a later revision', async (t) => {
  const bucket = evidenceBucket();
  let afterCommit;
  const f = fixture({ bindings: { EVIDENCE: bucket }, afterBatch: async () => {
    const run = afterCommit;
    afterCommit = undefined;
    await run?.();
  } });
  t.after(() => f.raw.close());
  const { shift } = await f.prepare();
  await f.req('clock/in', 'POST', {}, staff);
  let id;
  afterCommit = async () => {
    const committed = f.raw.prepare('SELECT id,revision FROM revenue_submissions WHERE shift=?').get(shift);
    id = committed.id;
    await f.req('revenue/' + id, 'PUT', {
      revision: committed.revision, amount: '11.25', screenshot: jpeg,
    }, staff);
    throw Error('Database commit acknowledgment was lost');
  };
  await assert.rejects(submit(f, shift), /commit acknowledgment was lost/);
  const { events } = await f.req('revenue/' + id + '/audit');
  const first = events.find((event) => event.action === 'submitted');
  const historical = await bucket.get(first.after.attachment);
  assert.ok(historical);
  assert.deepEqual(Buffer.from(await historical.arrayBuffer()), Buffer.from(png.data, 'base64'));
  await assertEvidence(f, id, staff, jpeg);
});
