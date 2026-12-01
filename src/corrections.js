import {
  all,
  one,
  stmt,
  guard,
  event,
  noShowStmt,
  required,
  fail,
} from './db.js';

export function validateTimes(inc, out, now) {
  if (inc !== null && (!Number.isSafeInteger(inc) || inc <= 0 || inc > now))
    fail(422, 'Clock-in must be a valid time in the past.');
  if (
    out !== null &&
    (!Number.isSafeInteger(out) || inc === null || out < inc || out > now)
  )
    fail(422, 'Clock-out must follow clock-in and cannot be in the future.');
}

export function correctionStatements(
  db,
  shift,
  revision,
  inc,
  out,
  reason,
  actor,
  now,
  threshold,
) {
  validateTimes(inc, out, now);
  const statements = [
    guard(
      db,
      'EXISTS(SELECT 1 FROM shifts WHERE id=? AND revision=? AND cancelled=0)',
      shift.id,
      revision,
    ),
    noShowStmt(db, now, threshold, shift.person),
  ];
  if (inc !== null)
    statements.push(
      guard(
        db,
        'NOT EXISTS(SELECT 1 FROM shifts WHERE person=? AND id<>? AND clock_in IS NOT NULL AND clock_in<? AND (clock_out IS NULL OR clock_out>?))',
        shift.person,
        shift.id,
        out ?? Number.MAX_SAFE_INTEGER,
        inc,
      ),
    );
  statements.push(
    stmt(
      db,
      'UPDATE shifts SET clock_in=?,clock_out=?,revision=revision+1 WHERE id=?',
      inc,
      out,
      shift.id,
    ),
    event(
      db,
      shift.id,
      'Correction',
      now,
      actor,
      JSON.stringify({
        reason,
        before: [shift.clock_in, shift.clock_out],
        after: [inc, out],
      }),
    ),
  );
  return statements;
}

export async function requests(db, me, status, shiftId = null) {
  const clauses = [],
    params = [];
  if (me.role !== 'admin') {
    clauses.push('r.person=?');
    params.push(me.person);
  }
  if (shiftId) {
    clauses.push('r.shift=?');
    params.push(shiftId);
  }
  if (status && status !== 'all') {
    if (!['pending', 'approved', 'declined'].includes(status))
      fail(422, 'Choose a valid request status.');
    clauses.push('r.status=?');
    params.push(status);
  }
  const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
  return all(
    db,
    `SELECT r.*,p.name AS employee,m.name AS model_name,s.start,s.end,s.revision AS current_revision,
    s.cancelled,s.clock_in AS current_in,s.clock_out AS current_out
    FROM correction_requests r LEFT JOIN shifts s ON s.id=r.shift AND s.person=r.person JOIN people p ON p.id=r.person LEFT JOIN models m ON m.id=s.model` +
      where +
      ' ORDER BY r.created DESC,r.id DESC',
    ...params,
  );
}

export async function submitRequest(db, me, shiftId, form, now) {
  if (me.role !== 'employee') fail(403, 'Only employees can submit a request.');
  const s = await one(
    db,
    'SELECT * FROM shifts WHERE id=? AND person=? AND cancelled=0',
    shiftId,
    me.person,
  );
  if (!s) fail(404, 'Shift not found.');
  if (s.start > now && s.clock_in === null)
    fail(422, 'This shift has not started.');
  const reason = required(form.reason, 'reason', 500),
    { clock_in: inc, clock_out: out } = form;
  validateTimes(inc, out, now);
  if (inc === null) fail(422, 'Include the requested clock-in time.');
  if (inc === s.clock_in && out === s.clock_out)
    fail(422, 'Change a clock time before submitting.');
  if (form.revision !== s.revision)
    fail(409, 'The record has changed. Reopen it and check the times.');
  const pending = await one(
    db,
    "SELECT id FROM correction_requests WHERE shift=? AND status='pending'",
    s.id,
  );
  if (pending)
    fail(409, 'A request for this shift is already awaiting review.');
  const id = crypto.randomUUID();
  await db.batch([
    guard(
      db,
      'EXISTS(SELECT 1 FROM shifts WHERE id=? AND person=? AND revision=? AND cancelled=0)',
      s.id,
      me.person,
      s.revision,
    ),
    stmt(
      db,
      `INSERT INTO correction_requests(id,shift,person,revision,original_in,original_out,proposed_in,proposed_out,reason,created,status)
    VALUES(?,?,?,?,?,?,?,?,?,?,'pending')`,
      id,
      s.id,
      me.person,
      s.revision,
      s.clock_in,
      s.clock_out,
      inc,
      out,
      reason,
      now,
    ),
  ]);
  return { id };
}

export async function decideRequest(db, me, id, form, now, threshold) {
  if (me.role !== 'admin') fail(403, 'Administrator access required.');
  if (!['approved', 'declined'].includes(form.status))
    fail(422, 'Choose approve or decline.');
  const r = await one(db, 'SELECT * FROM correction_requests WHERE id=?', id);
  if (!r) fail(404, 'Request not found.');
  if (r.status !== 'pending')
    fail(409, 'This request has already been reviewed.');
  const s = await one(db, 'SELECT * FROM shifts WHERE id=?', r.shift);
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM correction_requests WHERE id=? AND status='pending')",
      id,
    ),
  ];
  const note = String(form.note ?? '').trim();
  if (note.length > 500)
    fail(422, 'Keep the review note under 500 characters.');
  if (form.status === 'approved') {
    if (s.cancelled || s.revision !== r.revision)
      fail(
        409,
        'This shift changed after the request. Decline it and review the current record.',
      );
    statements.push(
      ...correctionStatements(
        db,
        s,
        r.revision,
        r.proposed_in,
        r.proposed_out,
        r.reason,
        me.actor,
        now,
        threshold,
      ),
    );
  }
  statements.push(
    stmt(
      db,
      'UPDATE correction_requests SET status=?,reviewed=?,reviewer=?,note=? WHERE id=?',
      form.status,
      now,
      me.actor,
      note,
      id,
    ),
    event(
      db,
      r.shift,
      form.status === 'approved' ? 'Request approved' : 'Request declined',
      now,
      me.actor,
      note || r.reason,
    ),
  );
  await db.batch(statements);
  return { ok: true };
}
