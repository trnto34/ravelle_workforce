import { createHmac, randomUUID } from 'node:crypto';

export async function enqueue(db, recipient, kind, link = null) {
  await db
    .prepare(
      'INSERT INTO mail_jobs(id,recipient,kind,link,due) VALUES(?,?,?,?,?)',
    )
    .run(randomUUID(), recipient, kind, link, Date.now());
}
export function signature(secret, id, purpose = 'password') {
  return createHmac('sha256', secret)
    .update(purpose + '-link:' + id)
    .digest('hex');
}
export async function issueLink(db, account, kind) {
  const id = randomUUID();
  await db
    .prepare(
      'INSERT INTO password_links VALUES(?,?,?) ON CONFLICT(account) DO UPDATE SET id=excluded.id,expires=excluded.expires',
    )
    .run(id, account.id, Date.now() + 3600000);
  await enqueue(db, account.email, kind, id);
}
export async function deliverOne(db, config, send = fetch) {
  const job = await db
    .prepare(
      'UPDATE mail_jobs SET due=? WHERE id=(SELECT id FROM mail_jobs WHERE due<=? ORDER BY due,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *',
    )
    .get(Date.now() + 60000, Date.now());
  if (!job) return false;
  const subjects = {
    verify: 'Verify your registration email',
    application: 'Registration awaiting approval',
    approved: 'Your registration was approved',
    rejected: 'Your registration was declined',
    reset: 'Reset your password',
    owner: 'Set up your owner account',
  };
  const message = [subjects[job.kind] + '.'];
  if (job.kind === 'application')
    message.push(
      'Sign in as owner to review requests: ' +
        config.origin +
        '/account/approvals',
    );
  if (job.kind === 'verify') {
    const active = await db
      .prepare(
        'SELECT a.role FROM verification_links v JOIN accounts a ON a.id=v.account WHERE v.id=? AND v.expires>?',
      )
      .get(job.link, Date.now());
    if (!active) {
      await db.prepare('DELETE FROM mail_jobs WHERE id=?').run(job.id);
      return true;
    }
    message.push(
      'Requested role: ' +
        active.role +
        '. If you requested this access, confirm within one hour: ' +
        config.origin +
        '/account/verify?token=' +
        job.link +
        '.' +
        signature(config.secret, job.link, 'verify'),
    );
  } else if (job.link) {
    const active = await db
      .prepare('SELECT id FROM password_links WHERE id=? AND expires>?')
      .get(job.link, Date.now());
    if (!active && job.kind === 'reset') {
      await db.prepare('DELETE FROM mail_jobs WHERE id=?').run(job.id);
      return true;
    }
    if (active)
      message.push(
        'Set your password within one hour: ' +
          config.origin +
          '/account/password?token=' +
          job.link +
          '.' +
          signature(config.secret, job.link),
      );
    else
      message.push(
        'Request a new password link at ' + config.origin + '/account/forgot',
      );
  }
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + config.mailKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': job.id,
      },
      body: JSON.stringify({
        from: config.sender,
        to: [job.recipient],
        subject: 'RAVELLE · ' + subjects[job.kind],
        text: message.join('\n\n'),
      }),
    });
    if (!response.ok) throw Error('delivery rejected');
    await db.prepare('DELETE FROM mail_jobs WHERE id=?').run(job.id);
  } catch {
    await db
      .prepare('UPDATE mail_jobs SET attempts=attempts+1,due=? WHERE id=?')
      .run(
        Date.now() + Math.min(3600000, 10000 * 2 ** Math.min(9, job.attempts)),
        job.id,
      );
    console.error('Transactional email delivery deferred');
  }
  return true;
}
