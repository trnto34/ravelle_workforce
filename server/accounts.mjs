import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import { enqueue, issueLink, signature } from './mail.mjs';
const derive = promisify(scrypt);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const cookie = '__Host-ravelle';
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
async function key(password, salt) {
  return derive(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  });
}
async function limit(db, id, max) {
  const now = Date.now();
  await db.prepare('DELETE FROM auth_limits WHERE expires<=?').run(now);
  const row = await db
    .prepare(
      'INSERT INTO auth_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=auth_limits.count+1 WHERE auth_limits.count<? RETURNING count',
    )
    .get(digest(id), now + 900000, max);
  if (!row) fail(429, 'Too many requests. Try again later.');
}
export async function session(db, req, secret) {
  const value = (req.headers.get('cookie') || '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  if (!value) return null;
  return db
    .prepare(
      "SELECT a.id,a.email,a.role FROM sessions s JOIN accounts a ON a.id=s.account WHERE s.hash=? AND s.expires>? AND a.status='approved'",
    )
    .get(signature(secret, value, 'session'), Date.now());
}
function page(title, body, status = 200) {
  return new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      escape(title) +
      ' · RAVELLE</title><link rel="stylesheet" href="/style.css"><main class="gate"><section class="panel pad"><h1>' +
      escape(title) +
      '</h1>' +
      body +
      '</section></main></html>',
    {
      status,
      headers: {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'strict-origin',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );
}
const home =
  '<p><a href="/account/login">Employee sign in</a> · <a href="/account/admin-login">Administrator sign in</a></p>';
const form = (path, fields, label) =>
  '<form method="post" action="/account/' +
  path +
  '">' +
  fields +
  '<button class="primary">' +
  label +
  '</button></form>';
const input = (name, label, type, attrs = '') =>
  '<p><label>' +
  label +
  ' <input required name="' +
  name +
  '" type="' +
  type +
  '" ' +
  attrs +
  '></label></p>';
const email = input(
  'email',
  'Email',
  'email',
  'maxlength="254" autocomplete="email"',
);
const password = input(
  'password',
  'Password',
  'password',
  'maxlength="128" autocomplete="current-password"',
);
const redirect = (path, setCookie) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: path,
      'Cache-Control': 'no-store',
      ...(setCookie ? { 'Set-Cookie': setCookie } : {}),
    },
  });
export async function bootstrap(db, email) {
  await db.transaction(async () => {
    let account = await db
      .prepare("SELECT * FROM accounts WHERE role='owner'")
      .get();
    if (account && (account.email !== email || account.password))
      throw Error(
        'An owner already exists. Use password reset for an activated owner.',
      );
    if (!account) {
      account = { id: randomUUID(), email };
      await db
        .prepare(
          "INSERT INTO accounts(id,email,name,role,status,created) VALUES(?,?,'Owner','owner','approved',?)",
        )
        .run(account.id, email, Date.now());
    }
    await issueLink(db, account, 'owner');
  });
}
export async function accounts(req, db, cfg) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/account\//, '');
  if (req.method === 'GET') {
    if (path === 'logout')
      return page('Sign out', form('logout', '', 'Confirm sign out'));
    if (path === 'login' || path === 'admin-login') {
      const admin = path === 'admin-login';
      return page(
        admin ? 'Administrator sign in' : 'Employee sign in',
        form(path, email + password, 'Sign in') +
          '<p><a href="/account/' +
          (admin ? 'admin-register' : 'register') +
          '">Request access</a> · <a href="/account/forgot">Forgot password?</a></p>' +
          home,
      );
    }
    if (path === 'register' || path === 'admin-register')
      return page(
        path === 'register'
          ? 'Request employee access'
          : 'Request administrator access',
        form(
          path,
          input('name', 'Full name', 'text', 'maxlength="80"') +
            email +
            (path === 'admin-register'
              ? input(
                  'reason',
                  'Why do you need administrator access?',
                  'text',
                  'maxlength="500"',
                )
              : '<p><label>Discord username (optional) <input name="discord" maxlength="32"></label></p>'),
          'Verify email and request access',
        ) + home,
      );
    if (path === 'verify')
      return page(
        'Verify your email',
        form(
          'verify',
          '<input type="hidden" name="token" value="' +
            escape(url.searchParams.get('token') || '') +
            '">',
          'Confirm registration',
        ),
      );
    if (path === 'forgot')
      return page(
        'Request a password reset',
        form(path, email, 'Email reset link') + home,
      );
    if (path === 'password')
      return page(
        'Set your password',
        form(
          path,
          '<input type="hidden" name="token" value="' +
            escape(url.searchParams.get('token') || '') +
            '">' +
            input(
              'password',
              'New password (12–128 characters)',
              'password',
              'minlength="12" maxlength="128" autocomplete="new-password"',
            ),
          'Save password',
        ),
      );
    if (path === 'approvals') {
      if ((await session(db, req, cfg.secret))?.role !== 'owner')
        return page('Owner sign-in required', home, 403);
      const list = await db
        .prepare(
          "SELECT id,email,name,role,reason,discord FROM accounts WHERE status='pending' AND verified IS NOT NULL ORDER BY created",
        )
        .all();
      const history = await db
        .prepare(
          'SELECT a.email,a.role,a.status,a.decided,o.email AS reviewer FROM accounts a JOIN accounts o ON o.id=a.decided_by ORDER BY a.decided DESC',
        )
        .all();
      return page(
        'Account approvals',
        list
          .map(
            (a) =>
              '<section><p>' +
              escape(a.name) +
              ' · ' +
              escape(a.email) +
              ' · requested ' +
              escape(a.role) +
              '</p><p>' +
              escape(a.reason || a.discord || '') +
              '</p><form method="post" action="/account/decision"><input type="hidden" name="id" value="' +
              escape(a.id) +
              '"><button name="decision" value="approve">Approve</button><button name="decision" value="reject">Reject</button></form></section>',
          )
          .join('') +
          (list.length ? '' : '<p>No pending verified registrations.</p>') +
          '<h2>Previous decisions</h2>' +
          history
            .map(
              (a) =>
                '<p>' +
                escape(a.email) +
                ' · ' +
                escape(a.role) +
                ' · ' +
                escape(a.status) +
                ' · ' +
                escape(new Date(a.decided).toISOString()) +
                ' · ' +
                escape(a.reviewer) +
                '</p>',
            )
            .join('') +
          '<a href="/">Return to workspace</a>',
      );
    }
    return page('Page unavailable', home, 404);
  }
  if (req.method !== 'POST' || req.headers.get('origin') !== cfg.origin)
    return page('Request refused', home, 403);
  if (
    !req.headers
      .get('content-type')
      ?.startsWith('application/x-www-form-urlencoded')
  )
    return page('Invalid form', home, 415);
  const f = new URLSearchParams(await req.text());
  const address = (f.get('email') || '').trim().toLowerCase();
  const byEmail = async () =>
    db.prepare('SELECT * FROM accounts WHERE email=?').get(address);
  try {
    if (path === 'decision') {
      const owner = await session(db, req, cfg.secret);
      if (owner?.role !== 'owner') fail(403, 'Owner access required');
      const approve = f.get('decision') === 'approve';
      if (!approve && f.get('decision') !== 'reject')
        fail(422, 'Choose a decision');
      await db.transaction(async () => {
        const a = await db
          .prepare(
            "SELECT * FROM accounts WHERE id=? AND status='pending' AND verified IS NOT NULL",
          )
          .get(f.get('id') || '');
        if (!a) fail(409, 'Request already decided or unavailable');
        if (approve && a.role === 'employee') {
          const p = await db
            .prepare('SELECT * FROM people WHERE email=?')
            .get(a.email);
          if (p && (!p.active || p.subject || p.sample))
            fail(409, 'Resolve the existing employee profile before approving');
          if (p)
            await db
              .prepare(
                'UPDATE people SET subject=?,revision=revision+1 WHERE id=?',
              )
              .run(a.id, p.id);
          else
            await db
              .prepare(
                'INSERT INTO people(id,name,email,subject,discord) VALUES(?,?,?,?,?)',
              )
              .run(randomUUID(), a.name, a.email, a.id, a.discord || '');
        }
        await db
          .prepare(
            'UPDATE accounts SET status=?,decided=?,decided_by=? WHERE id=?',
          )
          .run(approve ? 'approved' : 'rejected', Date.now(), owner.id, a.id);
        if (approve) await issueLink(db, a, 'approved');
        else await enqueue(db, a.email, 'rejected');
      });
      return redirect('/account/approvals');
    }
    if (path === 'logout') {
      const token = (req.headers.get('cookie') || '')
        .split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1);
      if (token)
        await db
          .prepare('DELETE FROM sessions WHERE hash=?')
          .run(signature(cfg.secret, token, 'session'));
      return redirect(
        '/account/login',
        cookie + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      );
    }
    if (
      ![
        'register',
        'admin-register',
        'forgot',
        'login',
        'admin-login',
        'password',
        'verify',
      ].includes(path)
    )
      return page('Page unavailable', home, 404);
    await limit(db, 'public:' + path, 240);
    if (
      ['register', 'admin-register', 'forgot', 'login', 'admin-login'].includes(
        path,
      )
    ) {
      if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
        fail(422, 'Enter a valid email address');
      await limit(db, path + ':' + address, 12);
    }
    if (path === 'register' || path === 'admin-register') {
      const name = (f.get('name') || '').trim();
      if (!name || name.length > 80)
        fail(422, 'Enter a name up to 80 characters');
      const admin = path === 'admin-register';
      const reason = admin ? (f.get('reason') || '').trim() : null;
      const discord = admin
        ? ''
        : (f.get('discord') || '').trim().replace(/^@/, '').toLowerCase();
      if (admin && (!reason || reason.length > 500))
        fail(422, 'Provide a reason of up to 500 characters');
      if (discord && !/^[a-z0-9_.]{2,32}$/.test(discord))
        fail(422, 'Check your Discord username');
      await db.transaction(async () => {
        if (address === cfg.owner) return;
        const prior = await byEmail();
        if (prior && (prior.verified || prior.status !== 'pending')) return;
        const id = prior?.id || randomUUID();
        if (!prior)
          await db
            .prepare(
              "INSERT INTO accounts(id,email,name,role,status,created,reason,discord) VALUES(?,?,?,?,'pending',?,?,?)",
            )
            .run(
              id,
              address,
              name,
              admin ? 'admin' : 'employee',
              Date.now(),
              reason,
              discord,
            );
        else
          await db
            .prepare(
              'UPDATE accounts SET name=?,role=?,reason=?,discord=? WHERE id=?',
            )
            .run(name, admin ? 'admin' : 'employee', reason, discord, id);
        const token = randomUUID();
        await db
          .prepare(
            'INSERT INTO verification_links VALUES(?,?,?) ON CONFLICT(account) DO UPDATE SET id=excluded.id,expires=excluded.expires',
          )
          .run(token, id, Date.now() + 3600000);
        await enqueue(db, address, 'verify', token);
      });
      return page(
        'Request received',
        '<p>Check your email to confirm your registration. Verified applications go to the owner for review.</p>' +
          home,
      );
    }
    if (path === 'verify') {
      const [id, sig] = (f.get('token') || '').split('.');
      if (
        !id ||
        !sig ||
        !same(
          Buffer.from(sig),
          Buffer.from(signature(cfg.secret, id, 'verify')),
        )
      )
        fail(400, 'Link invalid or expired');
      await db.transaction(async () => {
        const link = await db
          .prepare(
            'DELETE FROM verification_links WHERE id=? AND expires>? RETURNING account',
          )
          .get(id, Date.now());
        if (!link)
          fail(
            400,
            'Link invalid or expired. Register again to receive a new link.',
          );
        await db
          .prepare('UPDATE accounts SET verified=? WHERE id=?')
          .run(Date.now(), link.account);
        await enqueue(db, cfg.owner, 'application');
      });
      return page(
        'Email verified',
        '<p>The owner will review your request.</p>' + home,
      );
    }
    if (path === 'forgot') {
      const a = await byEmail();
      if (a?.status === 'approved')
        await db.transaction(async () => issueLink(db, a, 'reset'));
      return page(
        'Check your email',
        '<p>Eligible accounts will receive a reset link.</p>' + home,
      );
    }
    const pass = f.get('password') || '';
    if (pass.length > 128) fail(422, 'Password too long');
    if (path === 'password') {
      const token = f.get('token') || '';
      const [id, sig] = token.split('.');
      if (
        !id ||
        !sig ||
        !same(Buffer.from(sig), Buffer.from(signature(cfg.secret, id)))
      )
        fail(400, 'Link invalid or expired');
      if (pass.length < 12) fail(422, 'Choose at least 12 characters');
      const lookup = async () =>
        db
          .prepare(
            'SELECT account FROM password_links WHERE id=? AND expires>?',
          )
          .get(id, Date.now());
      if (!(await lookup())) fail(400, 'Link invalid or expired');
      const salt = randomBytes(16).toString('hex');
      const encoded = salt + ':' + (await key(pass, salt)).toString('hex');
      await db.transaction(async () => {
        const link = await lookup();
        if (!link) fail(400, 'Link invalid or expired');
        await db
          .prepare('UPDATE accounts SET password=? WHERE id=?')
          .run(encoded, link.account);
        await db
          .prepare('DELETE FROM sessions WHERE account=?')
          .run(link.account);
        await db.prepare('DELETE FROM password_links WHERE id=?').run(id);
      });
      return page('Password saved', home);
    }
    if (path === 'login' || path === 'admin-login') {
      const a = await byEmail();
      const [salt, hash] = (
        a?.password || '00000000000000000000000000000000:' + '00'.repeat(64)
      ).split(':');
      const matched = same(await key(pass, salt), Buffer.from(hash, 'hex'));
      if (
        !matched ||
        !a?.password ||
        a.status !== 'approved' ||
        (path === 'login') !== (a.role === 'employee')
      )
        fail(401, 'Sign-in details or account access unavailable');
      return await db.transaction(async () => {
        if ((await byEmail())?.password !== a.password)
          fail(401, 'Sign in again');
        if (
          a.role === 'employee' &&
          !(await db
            .prepare('SELECT id FROM people WHERE subject=? AND active=1')
            .get(a.id))
        )
          fail(403, 'Employee access is inactive');
        const token = randomBytes(32).toString('hex');
        await db
          .prepare('DELETE FROM sessions WHERE expires<=?')
          .run(Date.now());
        await db
          .prepare('INSERT INTO sessions VALUES(?,?,?)')
          .run(
            signature(cfg.secret, token, 'session'),
            a.id,
            Date.now() + 8 * 3600000,
          );
        return redirect(
          '/',
          cookie +
            '=' +
            token +
            '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800',
        );
      });
    }
    return page('Page unavailable', home, 404);
  } catch (error) {
    if (error.status) return page(error.message, home, error.status);
    throw error;
  }
}
