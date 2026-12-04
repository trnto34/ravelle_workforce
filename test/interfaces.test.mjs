import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import worker from '../dist/server/index.js';
import { fixture, owner, staff } from './support.mjs';

const pause = () => new Promise((r) => setTimeout(r, 10));
async function waitFor(fn, description, attempts = 150) {
  for (let i = 0; i < attempts; i++) {
    const v = fn();
    if (v) return v;
    await pause();
  }
  throw Error(
    'Missing UI state: ' +
      (typeof description === 'function' ? description() : description),
  );
}
async function workspace(f, url, identity) {
  const html = await (await worker.fetch(new Request(url), {})).text();
  const dom = new JSDOM(html, {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const win = dom.window,
    doc = win.document;
  win.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  win.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  win.URL.createObjectURL = () => 'blob:https://ravelle.test/evidence';
  win.URL.revokeObjectURL = () => {};
  win.fetch = async (path, opts = {}) => {
    try {
      const d = await f.req(
        path.slice(5),
        opts.method || 'GET',
        opts.body ? JSON.parse(opts.body) : undefined,
        { ...identity, ...opts.headers },
      );
      return d instanceof Response ? d : Response.json(d);
    } catch (e) {
      return Response.json({ error: e.message }, { status: e.status || 500 });
    }
  };
  win.eval(
    await (await worker.fetch(new Request(new URL('/app.js', url)), {})).text(),
  );
  const heading = (name) =>
    waitFor(() => doc.querySelector('h1')?.textContent === name, name);
  const button = (name, within = doc) =>
    [...within.querySelectorAll('button')].find(
      (b) =>
        b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    );
  const click = async (name, within = doc) => {
    const b = await waitFor(() => button(name, within), name);
    assert.ok(!b.disabled, name + ' is enabled');
    b.click();
    await pause();
  };
  return { dom, doc, button, click, heading };
}

test('both compiled interfaces complete a correction and display the saved decision', async () => {
  const f = fixture();
  const { shift } = await f.prepare();
  f.set(f.base + 120 * 60000);
  const staffUI = await workspace(f, 'https://ravelle.test/', staff);
  let adminUI;
  try {
    await staffUI.heading('My workspace');
    assert.equal(staffUI.button('Employees'), undefined);
    await staffUI.click('My schedule', staffUI.doc.querySelector('nav'));
    await staffUI.heading('My schedule');
    await waitFor(
      () => staffUI.doc.querySelector('.shiftline'),
      'assigned shift',
    );
    await staffUI.click('Next week');
    await staffUI.click('This week');
    await staffUI.click('My attendance', staffUI.doc.querySelector('nav'));
    await staffUI.heading('My attendance');
    await staffUI.click('View Test employee shift');
    await staffUI.click('Request a correction');
    const form = staffUI.doc.querySelector('dialog form');
    form.querySelector('[name=inc]').value = '2026-12-01T12:00';
    form.querySelector('[name=out]').value = '2026-12-01T13:00';
    form.querySelector('textarea').value =
      'Worked an hour before the account was linked.';
    form.dispatchEvent(
      new staffUI.dom.window.Event('submit', {
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(
      () => !staffUI.doc.querySelector('dialog'),
      () =>
        'employee request saved: ' +
        staffUI.doc.querySelector('dialog')?.textContent,
    );
    assert.equal((await f.req('shifts/' + shift)).clock_in, null);
    adminUI = await workspace(f, 'https://ravelle.test/', owner);
    await adminUI.heading('Workforce overview');
    await waitFor(
      () => adminUI.doc.querySelector('.metric-button'),
      'metric filters',
    );
    adminUI.doc.querySelector('.metric-button').click();
    await waitFor(() => adminUI.button('Clear filter'), 'filtered attendance');
    await adminUI.click('Clear filter');
    await adminUI.click('Requests', adminUI.doc.querySelector('nav'));
    await adminUI.heading('Requests');
    (
      await waitFor(
        () => adminUI.doc.querySelector('.requestrow'),
        'request in admin queue',
      )
    ).click();
    await adminUI.click('Approve times');
    await waitFor(() => !adminUI.doc.querySelector('dialog'), 'approval saved');
    await staffUI.click('My requests', staffUI.doc.querySelector('nav'));
    await staffUI.heading('My requests');
    await waitFor(
      () => staffUI.doc.querySelector('.decision-approved'),
      'employee sees approved decision',
    );
    assert.equal((await f.req('shifts/' + shift)).actual, 3600000);
  } finally {
    staffUI.dom.window.close();
    adminUI?.dom.window.close();
    f.raw.close();
  }
});

test('administrator creates a shift and the employee clocks in and out of it', async () => {
  const f = fixture(),
    s = await f.req('state'),
    person = (
      await f.req('people', 'POST', {
        name: 'New hire',
        email: 'staff@example.test',
      })
    ).id;
  const admin = await workspace(f, 'https://ravelle.test/', owner);
  let employee;
  try {
    await admin.heading('Workforce overview');
    await admin.click('Create shift');
    const form = admin.doc.querySelector('dialog form');
    for (const [name, value] of Object.entries({
      person,
      model: s.models[0].id,
      date: s.today,
      start: '12:00',
      end: '16:00',
    }))
      form.elements.namedItem(name).value = value;
    await admin.click('Create shift', form);
    await waitFor(() => !admin.doc.querySelector('dialog'), 'saved assignment');
    employee = await workspace(f, 'https://ravelle.test/', staff);
    await employee.heading('My workspace');
    await employee.click('Clock in');
    await waitFor(
      () => employee.doc.querySelector('.elapsed'),
      'live shift timer',
    );
    f.set(f.base + 90 * 60000);
    await employee.click('Clock out');
    await employee.click('Confirm clock-out');
    await waitFor(
      () => !employee.doc.querySelector('dialog'),
      'saved clock-out',
    );
    await employee.click('My attendance', employee.doc.querySelector('nav'));
    await waitFor(
      () =>
        employee.doc
          .querySelector('.hours-total')
          ?.textContent.includes('1.5 h'),
      'employee worked hours',
    );
    const result = await f.req(
      'records?person=' + person + '&from=' + s.today + '&to=' + s.today,
    );
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].actual, 90 * 60000);
  } finally {
    admin.dom.window.close();
    employee?.dom.window.close();
    f.raw.close();
  }
});

test('revenue interfaces submit evidence, review it, update official totals, and route old Reports links', async () => {
  const images = new Map(),
    f = fixture({
      bindings: {
        EVIDENCE: {
          async put(key, bytes) {
            images.set(key, bytes);
          },
          async get(key) {
            return images.has(key) ? { body: images.get(key) } : null;
          },
          async delete(key) {
            images.delete(key);
          },
        },
      },
    });
  await f.prepare();
  await f.req(
    'clock/in',
    'POST',
    {},
    { ...owner, 'x-ravelle-view': 'employee' },
  );
  const employee = await workspace(f, 'https://ravelle.test/employee', owner);
  const admin = await workspace(f, 'https://ravelle.test/#reports', owner);
  const queue = await workspace(
    f,
    'https://ravelle.test/#revenue%20submissions',
    owner,
  );
  try {
    await admin.heading('Revenue Analytics');
    await queue.heading('Revenue Submissions');
    await waitFor(
      () => admin.doc.querySelector('.rev-kpis'),
      'initial analytics',
    );
    assert.equal(queue.button('Deny'), undefined);
    await employee.heading('My workspace');
    await employee.click('My Revenue');
    await employee.heading('My Revenue');
    await waitFor(
      () => !employee.button('Submit revenue')?.disabled,
      'eligible shift',
    );
    await employee.click('Submit revenue');
    const win = employee.dom.window;
    const dialog = employee.doc.querySelector('dialog'),
      input = dialog.querySelector('[type=file]'),
      bytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR42mPU0tZhYGAAAAKRAINa53p/AAAAAElFTkSuQmCC',
        'base64',
      );
    const dropped = new win.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(dropped, 'dataTransfer', {
      value: {
        files: [new win.File([bytes], 'receipt.png', { type: 'image/png' })],
      },
    });
    input.closest('.rev-upload').dispatchEvent(dropped);
    await waitFor(
      () => dialog.querySelector('img[alt="Screenshot preview"]'),
      'image preview',
    );
    dialog.querySelector('[name=amount]').value = '251.75';
    await employee.click('Submit for approval', dialog);
    await waitFor(
      () => !employee.doc.querySelector('dialog'),
      'employee submission',
    );
    assert.equal(images.size, 1);
    await waitFor(
      () =>
        admin.doc.querySelector('.rev-kpis').textContent.includes('1 pending'),
      'open dashboard updates without navigation',
      650,
    );
    await waitFor(
      () => queue.button('Deny'),
      'open queue automatically receives sample submission',
      650,
    );
    await queue.click('Deny');
    const denial = queue.doc.querySelector('dialog');
    await queue.click('Confirm denial', denial);
    assert.ok(denial.open);
    denial.querySelector('[name=reason]').value = 'Please correct the amount.';
    await queue.click('Confirm denial', denial);
    await waitFor(() => !queue.doc.querySelector('dialog'), 'denial saved');
    await waitFor(
      () =>
        employee.doc.body.textContent.includes('Please correct the amount.'),
      'employee receives denial reason',
      650,
    );
    assert.equal((await f.req('revenue-report')).kpis.total, 0);
    await employee.click('Edit');
    await employee.click(
      'Submit for approval',
      employee.doc.querySelector('dialog'),
    );
    await waitFor(
      () => !employee.doc.querySelector('dialog'),
      'corrected submission saved',
    );
    await admin.heading('Revenue Analytics');
    await waitFor(() => admin.doc.querySelector('.rev-kpis'), 'revenue cards');
    assert.equal(admin.button('Reports'), undefined);
    assert.equal(
      admin.doc.querySelector('.rev-kpi strong').textContent,
      '$0.00',
    );
    await waitFor(() => queue.button('Approve'), 'pending again', 650);
    await queue.click('Approve');
    await queue.click('Open screenshot');
    await waitFor(
      () => queue.doc.querySelector('a[download]'),
      'screenshot download',
    );
    assert.equal(
      queue.doc.querySelector('a[download]').getAttribute('href'),
      'blob:https://ravelle.test/evidence',
    );
    const layers = queue.doc.querySelectorAll('dialog');
    await queue.click('Close dialog', layers[layers.length - 1]);
    await queue.click('Confirm approval');
    await waitFor(() => !queue.doc.querySelector('dialog'), 'review saved');
    await waitFor(
      () =>
        admin.doc.querySelector('.rev-kpi strong')?.textContent === '$251.75',
      'official dollars',
      650,
    );
    await admin.click('Attendance');
    await admin.heading('Attendance');
    assert.equal(admin.doc.querySelector('.rev-kpis'), null);
  } finally {
    employee.dom.window.close();
    admin.dom.window.close();
    queue.dom.window.close();
    f.raw.close();
  }
});

test('redesigned navigation, record sorting, drawer dismissal and shift creation remain accessible', async () => {
  const f = fixture();
  await f.prepare();
  const ui = await workspace(f, 'https://ravelle.test/', owner);
  try {
    await ui.heading('Workforce overview');
    assert.match(
      ui.doc.querySelector('.overview-hero p').textContent,
      /Good (morning|afternoon|evening), Administrator/,
    );
    await ui.click('Collapse sidebar');
    assert.ok(ui.doc.querySelector('.shell.compact'));
    assert.equal(ui.dom.window.localStorage.getItem('ravelle:compact'), 'true');
    await ui.click('Revenue Analytics');
    await ui.heading('Revenue Analytics');
    await ui.click('Expand sidebar');
    await ui.click('Open menu');
    assert.equal(
      ui.doc.querySelector('.sidebar').getAttribute('aria-modal'),
      'true',
    );
    ui.doc.dispatchEvent(
      new ui.dom.window.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
      }),
    );
    await waitFor(
      () => !ui.doc.querySelector('.sidebar.open'),
      'drawer dismissed',
    );
    await ui.click('Attendance');
    await ui.heading('Attendance');
    await ui.click('Sort by employee');
    assert.ok(ui.doc.querySelector('th[aria-sort="ascending"]'));
    await ui.click('Sort by employee');
    assert.ok(ui.doc.querySelector('th[aria-sort="descending"]'));
    for (const [label, heading] of [
      ['Schedule', 'Schedule'],
      ['Employees', 'Employees'],
      ['Models', 'Social media models'],
      ['Settings', 'Settings'],
    ]) {
      await ui.click(label);
      await ui.heading(heading);
      assert.ok(ui.doc.querySelector('.page .panel'));
    }
    await ui.click('Overview');
    await ui.click('Create shift');
    assert.equal(
      ui.doc.querySelector('dialog').getAttribute('aria-label'),
      'Create shift',
    );
    await ui.click('Close dialog');
    await waitFor(() => !ui.doc.querySelector('dialog'), 'dialog closes');
  } finally {
    ui.dom.window.close();
    f.raw.close();
  }
});

test('refresh closes an employee workspace when the session gateway returns an HTML denial', async (t) => {
  const f = fixture();
  t.after(() => f.raw.close());
  await f.prepare();
  const ui = await workspace(f, 'https://ravelle.test/employee', staff);
  t.after(() => ui.dom.window.close());
  await ui.heading('My workspace');
  const win = ui.dom.window;
  win.fetch = async () => new Response('<p>Sign in again</p>', {
    status: 403, headers: { 'Content-Type': 'text/html' },
  });
  ui.doc.querySelector('footer button').click();
  await ui.heading('Private workspace');
  assert.equal(ui.doc.querySelector('#workspace-content'), null);
  assert.ok(ui.doc.querySelector('a[href^="/signin-with-chatgpt"]'));
});

test('administrator can retry a temporary state failure and reach the managed sign-out link', async (t) => {
  const f = fixture();
  t.after(() => f.raw.close());
  let first = true;
  const req = async (...args) => {
    if (args[0] === 'state' && first) {
      first = false;
      throw Object.assign(Error('Temporarily unavailable'), {status:503});
    }
    return f.req(...args);
  };
  const ui = await workspace({req}, 'https://ravelle.test/', owner);
  t.after(() => ui.dom.window.close());
  await ui.heading('Connection interrupted');
  const retry = ui.doc.querySelector('.gatebox button');
  assert.ok(retry);
  retry.click();
  await ui.heading('Workforce overview');
  const logout = ui.doc.querySelector('a[href^="/signout-with-chatgpt"]');
  assert.ok(logout);
  assert.equal(logout.target, '_top');
});
