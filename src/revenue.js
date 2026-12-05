import {readJSON} from './body.js';
import { all, one, stmt, guard, fail, required, bounds } from './db.js';
import { revenueReport } from './revenue-report.js';
export const imageLimit = 4 * 1024 * 1024;
const maxBody = Math.ceil(imageLimit / 3) * 4 + 10000;
const states = ['pending', 'approved', 'rejected'];
const baseSelect = `SELECT r.id,r.shift,r.person,r.model,r.shift_start,r.cents,r.description,r.created,r.updated,r.status,r.reason,r.revision,r.reviewed,r.reviewer,1 AS has_evidence,p.name AS employee,m.name AS model_name,CASE WHEN p.sample=1 OR s.sample=1 THEN 1 ELSE 0 END AS sample FROM revenue_submissions r JOIN people p ON p.id=r.person JOIN models m ON m.id=r.model JOIN shifts s ON s.id=r.shift`;

function amount(input) {
  const s = String(input ?? '').trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s))
    fail(422, 'Enter a non-negative USD amount with up to two decimal places.');
  const [d, c = ''] = s.split('.');
  return Number(d) * 100 + Number(c.padEnd(2, '0'));
}
function optionalText(v, length = 1400) {
  if (v == null) return '';
  if (typeof v !== 'string' || v.length > length)
    fail(422, 'The note is too long.');
  return v.trim();
}
function imageStructure(bytes, type) {
  const match = (at, values) => values.every((n, i) => bytes[at + i] === n);
  if (type === 'image/png') {
    if (bytes.length < 45 || !match(0, [137, 80, 78, 71, 13, 10, 26, 10]))
      return false;
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 8,
      hasData = false;
    while (pos + 12 <= bytes.length) {
      const len = data.getUint32(pos),
        kind = data.getUint32(pos + 4),
        end = pos + len + 12;
      if (end > bytes.length) return false;
      if (
        pos === 8 &&
        (kind !== 0x49484452 ||
          len !== 13 ||
          !data.getUint32(16) ||
          !data.getUint32(20))
      )
        return false;
      if (kind === 0x49444154 && len > 0) hasData = true;
      if (kind === 0x49454e44)
        return hasData && len === 0 && end === bytes.length;
      pos = end;
    }
    return false;
  }
  if (!match(0, [255, 216]) || !match(bytes.length - 2, [255, 217]))
    return false;
  let p = 2,
    frame = false;
  while (p + 4 < bytes.length) {
    if (bytes[p++] !== 255) return false;
    while (bytes[p] === 255) p++;
    const marker = bytes[p++],
      len = (bytes[p] << 8) | bytes[p + 1];
    if (len < 2 || p + len > bytes.length) return false;
    if (
      [
        192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207,
      ].includes(marker)
    ) {
      if (
        len < 8 ||
        !(bytes[p + 3] || bytes[p + 4]) ||
        !(bytes[p + 5] || bytes[p + 6])
      )
        return false;
      frame = true;
    }
    if (marker === 218) return frame && len >= 6 && p + len < bytes.length - 2;
    p += len;
  }
  return false;
}

function decodeImage(file) {
  if (
    !file ||
    typeof file.data !== 'string' ||
    !['image/png', 'image/jpeg'].includes(file.type)
  )
    fail(422, 'Attach a PNG or JPEG screenshot.');
  if (file.data.length > Math.ceil(imageLimit / 3) * 4)
    fail(413, 'Choose a screenshot of up to 4 MiB.');
  let bytes;
  try {
    bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  } catch {
    fail(422, 'The screenshot could not be decoded.');
  }
  if (bytes.length > imageLimit)
    fail(413, 'Choose a screenshot of up to 4 MiB.');
  if (!imageStructure(bytes, file.type))
    fail(422, 'The file does not match its PNG or JPEG image type.');
  return bytes;
}
const viewOf = (r) => ({
  cents: r.cents,
  status: r.status,
  description: r.description,
  reason: r.reason,
  attachment: r.evidence_key,
});
function audit(db, id, old, next, actor, actorId, now, action, note = '') {
  return stmt(
    db,
    'INSERT INTO revenue_audit(id,submission,at,actor,actor_id,action,before_json,after_json,note) VALUES(?,?,?,?,?,?,?,?,?)',
    crypto.randomUUID(),
    id,
    now,
    actor,
    actorId,
    action,
    old ? JSON.stringify(viewOf(old)) : null,
    JSON.stringify(viewOf(next)),
    note,
  );
}
function filterList(me, q) {
  const filters = [],
    args = [];
  function add(sql, v) {
    filters.push(sql);
    args.push(v);
  }
  if (me.role === 'employee') add('r.person=?', me.person);
  else if (q.get('person')) add('r.person=?', q.get('person'));
  if (q.get('model')) add('r.model=?', q.get('model'));
  const status = q.get('status');
  if (status && status !== 'all') {
    if (!states.includes(status)) fail(422, 'Choose a valid status.');
    add('r.status=?', status);
  }
  if (q.get('from') || q.get('to')) {
    const start = q.get('from'),
      end = q.get('to'),
      range = bounds(start || end, end || start);
    if (start) add('r.shift_start>=?', range.from);
    if (end) add('r.shift_start<?', range.to);
  }
  return [filters.length ? ' WHERE ' + filters.join(' AND ') : '', args];
}
async function updateEmployee({ db, env, req, me, now, id, row, actorId }) {
  // Reserve the attempt before decoding a potentially large screenshot.
  const slot=Math.floor(now/60000);
  const budget=await one(db,`INSERT INTO revenue_write_windows(person,minute,attempts) VALUES(?,?,1)
    ON CONFLICT(person) DO UPDATE SET minute=excluded.minute,
      attempts=CASE WHEN revenue_write_windows.minute=excluded.minute THEN revenue_write_windows.attempts+1 ELSE 1 END
    WHERE revenue_write_windows.minute<excluded.minute OR (revenue_write_windows.minute=excluded.minute AND revenue_write_windows.attempts<30)
    RETURNING attempts`,me.person,slot);
  if(!budget)fail(429,'Too many revenue submissions. Try again in a minute.');
  const f = await readJSON(req,maxBody);
  if (row?.status === 'approved')
    fail(
      409,
      'This submission is approved. Ask an administrator to reopen it.',
    );
  if (row && row.revision !== f.revision)
    fail(409, 'This submission changed. Reopen it to continue.');
  const shiftId = row?.shift || required(f.shift, 'shift');
  const s = await one(
    db,
    'SELECT * FROM shifts WHERE id=? AND person=? AND cancelled=0 AND clock_in IS NOT NULL',
    shiftId,
    me.person,
  );
  if (!s) fail(404, 'Choose one of your ongoing or completed shifts.');
  if (
    !row &&
    (await one(db, 'SELECT id FROM revenue_submissions WHERE shift=?', shiftId))
  )
    fail(409, 'Revenue was already submitted for this shift.');
  const next = {
    cents: amount(f.amount),
    description: optionalText(f.description),
    status: 'pending',
    reason: null,
    evidence_key: row?.evidence_key,
    mime: row?.mime,
  };
  const bytes = f.screenshot || !row ? decodeImage(f.screenshot) : null;
  if (!row) id = crypto.randomUUID();
  if (bytes) {
    if (!env.EVIDENCE) fail(503, 'Screenshot storage is unavailable.');
    next.evidence_key = 'revenue/' + id + '/' + crypto.randomUUID();
    next.mime = f.screenshot.type;
    if(!env.EVIDENCE.insertStatement)await env.EVIDENCE.put(next.evidence_key, bytes, {
      httpMetadata: { contentType: next.mime },
    });
  }
  const statements = [
    guard(
      db,
      'EXISTS(SELECT 1 FROM shifts WHERE id=? AND person=? AND model=? AND clock_in IS NOT NULL AND cancelled=0)',
      shiftId,
      me.person,
      s.model,
    ),
  ];
  if(bytes && env.EVIDENCE.insertStatement)statements.push(env.EVIDENCE.insertStatement(next.evidence_key,bytes,next.mime));
  if (row) {
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM revenue_submissions WHERE id=? AND person=? AND revision=? AND status<>'approved')",
        id,
        me.person,
        f.revision,
      ),
      stmt(
        db,
        "UPDATE revenue_submissions SET cents=?,description=?,evidence_key=?,mime=?,status='pending',reason=NULL,reviewed=NULL,reviewer=NULL,reviewer_id=NULL,updated=?,revision=revision+1 WHERE id=?",
        next.cents,
        next.description,
        next.evidence_key,
        next.mime,
        now,
        id,
      ),
    );
  } else
    statements.push(
      stmt(
        db,
        'INSERT INTO revenue_submissions(id,shift,person,model,shift_start,cents,description,evidence_key,mime,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        id,
        s.id,
        me.person,
        s.model,
        s.start,
        next.cents,
        next.description,
        next.evidence_key,
        next.mime,
        now,
        now,
      ),
    );
  statements.push(
    audit(
      db,
      id,
      row,
      next,
      me.actor,
      actorId,
      now,
      row ? 'resubmitted' : 'submitted',
    ),
  );
  try {
    await db.batch(statements);
  } catch (e) {
    if (bytes && !env.EVIDENCE.insertStatement) {
      // A constraint error confirms the atomic batch failed. A transport error
      // can leave the commit outcome unknown, including after a later revision.
      const rolledBack = /^23/.test(e?.code || "") || (Number.isInteger(e?.errcode) && (e.errcode & 255) === 19) ||
        /\bSQLITE_CONSTRAINT(?:_[A-Z]+)*\b/.test(e?.cause?.message ?? e?.message ?? '');
      if (rolledBack) {
        try {
          await env.EVIDENCE.delete(next.evidence_key);
        } catch {
          console.error('Ravelle could not clean up an uncommitted evidence upload');
        }
      } else {
        console.error('Ravelle preserved an evidence upload after an unconfirmed database write');
      }
    }
    throw e;
  }
  return { id };
}
async function review({ db, req, row, me, actorId, now }) {
  const f = await readJSON(req),
    action = f.action,
    note = optionalText(f.note);
  if (!['approve', 'reject', 'correct', 'reopen', 'note'].includes(action))
    fail(422, 'Choose a review action.');
  if (f.revision !== row.revision)
    fail(409, 'This submission changed. Reopen it to continue.');
  if (['approve', 'reject'].includes(action) && row.status !== 'pending')
    fail(409, 'Only pending submissions can be reviewed.');
  if (action === 'reopen' && row.status === 'pending')
    fail(409, 'The submission is already open for editing.');
  if (action === 'note' && !note) fail(422, 'Enter an internal note.');
  const cents =
    f.amount != null && ['approve', 'correct', 'reject'].includes(action)
      ? amount(f.amount)
      : row.cents;
  const status =
    { approve: 'approved', reject: 'rejected', reopen: 'pending' }[action] ||
    row.status;
  const reason =
    action === 'reject'
      ? required(f.reason, 'rejection explanation', 1400)
      : action === 'reopen'
        ? null
        : row.reason;
  const deciding = action === 'approve' || action === 'reject',
    reopen = action === 'reopen';
  const next = { ...row, cents, status, reason };
  await db.batch([
    guard(
      db,
      'EXISTS(SELECT 1 FROM revenue_submissions WHERE id=? AND revision=?)',
      row.id,
      f.revision,
    ),
    stmt(
      db,
      'UPDATE revenue_submissions SET cents=?,status=?,reason=?,reviewed=?,reviewer=?,reviewer_id=?,updated=?,revision=revision+1 WHERE id=?',
      cents,
      status,
      reason,
      deciding ? now : reopen ? null : row.reviewed,
      deciding ? me.actor : reopen ? null : row.reviewer,
      deciding ? actorId : reopen ? null : row.reviewer_id,
      now,
      row.id,
    ),
    audit(db, row.id, row, next, me.actor, actorId, now, action, note),
  ]);
  return { id: row.id };
}
export async function revenueRoute(req, env, me, now, [area, id, tail]) {
  const db = env.DB,
    q = new URL(req.url).searchParams,
    admin = me.role === 'admin',
    actorId = req.headers.get('oai-authenticated-user-id') || me.actor,
    method = req.method;
  if (area === 'revenue-report') {
    if (!admin) fail(403, 'Administrator access required.');
    if (method !== 'GET') fail(405, 'Read-only report.');
    return revenueReport(db, q, now);
  }
  if (!id && method === 'GET') {
    const paged=q.has('page'),page=Number(q.get('page'));
    if(paged&&(!Number.isSafeInteger(page)||page<0||page>1000000))fail(422,'Choose a valid page.');
    const [where, args] = filterList(me, q),
      rows = await all(
        db,
        baseSelect + where + ' ORDER BY r.created DESC,r.rowid DESC'+(paged?' LIMIT 31 OFFSET ?':''),
        ...args,...(paged?[page*30]:[]),
      );
    const shifts = admin
      ? []
      : await all(
          db,
          `SELECT s.id,s.start,s.end,s.model,m.name AS model_name FROM shifts s JOIN models m ON s.model=m.id WHERE s.person=? AND s.clock_in IS NOT NULL AND s.cancelled=0 AND NOT EXISTS(SELECT 1 FROM revenue_submissions r WHERE r.shift=s.id) ORDER BY s.start DESC`,
          me.person,
        );
    return paged?{rows:rows.slice(0,30),hasMore:rows.length>30,shifts}:{rows,shifts};
  }
  const row = id
    ? await one(
        db,
        'SELECT * FROM revenue_submissions WHERE id=?' +
          (admin ? '' : ' AND person=?'),
        id,
        ...(admin ? [] : [me.person]),
      )
    : null;
  if (id && !row) fail(404, 'Submission not found.');
  if (id && tail === 'evidence' && method === 'GET') {
    const object = await env.EVIDENCE?.get(row.evidence_key);
    if (!object) fail(404, 'Screenshot unavailable.');
    const name =
      'ravelle-evidence-' + id + (row.mime === 'image/png' ? '.png' : '.jpg');
    return new Response(object.body, {
      headers: {
        'Content-Type': row.mime,
        'Content-Disposition':
          (q.get('download') === '1' ? 'attachment' : 'inline') +
          '; filename="' +
          name +
          '"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  }
  if (id && tail === 'audit' && method === 'GET') {
    if (!admin) fail(403, 'Administrator access required.');
    const events = await all(
      db,
      'SELECT at,actor,action,before_json,after_json,note FROM revenue_audit WHERE submission=? ORDER BY at DESC,rowid DESC',
      id,
    );
    return {
      events: events.map((e) => ({
        ...e,
        before_json: undefined,
        after_json: undefined,
        before: e.before_json ? JSON.parse(e.before_json) : null,
        after: JSON.parse(e.after_json),
      })),
    };
  }
  if (!tail && ((!id && method === 'POST') || (id && method === 'PUT'))) {
    if (!admin)
      return updateEmployee({ db, env, req, me, now, id, row, actorId });
    if (!row) fail(403, 'Submit from an employee account.');
    return review({ db, req, row, me, actorId, now });
  }
  fail(405, 'Unsupported revenue action.');
}
