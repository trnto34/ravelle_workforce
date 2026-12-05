import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import worker from '../dist/server/index.js';
import { accounts, session } from './accounts.mjs';
import { deliverOne } from './mail.mjs';
import { openStore } from './storage.mjs';

export function configuration(env) {
  const origin = new URL(env.APP_ORIGIN);
  if (
    origin.origin !== env.APP_ORIGIN ||
    !(
      origin.protocol === 'https:' ||
      (origin.protocol === 'http:' &&
        !env.RAILWAY_ENVIRONMENT_ID &&
        ['127.0.0.1', 'localhost'].includes(origin.hostname))
    )
  )
    throw Error('APP_ORIGIN must be a canonical HTTPS origin');
  const owner = env.RAVELLE_OWNER_EMAIL?.trim().toLowerCase();
  if (!owner || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner))
    throw Error('Valid RAVELLE_OWNER_EMAIL required');
  if (!env.DATABASE_URL || !/^postgres(ql)?:\/\//.test(env.DATABASE_URL))
    throw Error('PostgreSQL DATABASE_URL required');
  if (!env.APP_SECRET || env.APP_SECRET.length < 32)
    throw Error('APP_SECRET must have at least 32 characters');
  const paused = env.MAIL_PAUSED === 'true';
  if (!paused && (!env.RESEND_API_KEY || !env.MAIL_FROM))
    throw Error('Configure RESEND_API_KEY and MAIL_FROM');
  return {
    origin: origin.origin,
    owner,
    secret: env.APP_SECRET,
    database: env.DATABASE_URL,
    paused,
    sender: env.MAIL_FROM,
    mailKey: env.RESEND_API_KEY,
  };
}
const redirect = (target) =>
  new Response(null, {
    status: 303,
    headers: { Location: target, 'Cache-Control': 'no-store' },
  });
export async function application(cfg, { log = console.info } = {}) {
  const store = await openStore(cfg.database);
  const existing = await store.raw
    .prepare("SELECT email FROM accounts WHERE role='owner'")
    .get();
  if (existing && existing.email !== cfg.owner) {
    await store.close();
    throw Error('Owner configuration differs from database');
  }
  async function dispatch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/healthz') {
      await store.raw.query('SELECT 1 FROM private_objects,accounts LIMIT 0');
      return Response.json(
        { status: 'ok' },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (path === '/signin-with-chatgpt') return redirect('/account/login');
    if (path === '/signout-with-chatgpt') return redirect('/account/logout');
    if (path.startsWith('/account/')) return accounts(request, store.raw, cfg);
    const api = path.startsWith('/api/');
    if (!api && !['/', '/index.html', '/employee', '/employee/'].includes(path))
      return worker.fetch(request, {});
    const user = await session(store.raw, request, cfg.secret);
    if (!user)
      return api
        ? Response.json(
            { error: 'Sign in to access RAVELLE.' },
            { status: 401, headers: { 'Cache-Control': 'no-store' } },
          )
        : redirect('/account/login');
    const headers = new Headers();
    for (const name of ['origin', 'content-type', 'x-ravelle-request'])
      if (request.headers.has(name))
        headers.set(name, request.headers.get(name));
    headers.set('oai-authenticated-user-id', user.id);
    headers.set('oai-authenticated-user-email', user.email);
    const trusted = new Request(request, { headers });
    return worker.fetch(trusted, {
      DB: store.DB,
      EVIDENCE: store.EVIDENCE,
      accountRole: user.role,
    });
  }
  const server = createServer(
    { requestTimeout: 30000, headersTimeout: 15000 },
    async (incoming, out) => {
      const method = incoming.method;
      let route = 'public',
        status = 500;
      try {
        if (
          !incoming.url.startsWith('/') ||
          incoming.url.startsWith('//') ||
          incoming.url.includes('\\')
        )
          throw Object.assign(Error(), { status: 400 });
        const url = new URL(incoming.url, cfg.origin);
        if (url.origin !== cfg.origin)
          throw Object.assign(Error(), { status: 400 });
        route = url.pathname.startsWith('/api/')
          ? 'api'
          : url.pathname.startsWith('/account/')
            ? 'account'
            : 'public';
        const headers = new Headers();
        for (const name of [
          'origin',
          'cookie',
          'content-type',
          'x-ravelle-request',
        ])
          if (incoming.headers[name]) headers.set(name, incoming.headers[name]);
        const writing = !['GET', 'HEAD'].includes(method);
        if (writing && headers.get('origin') !== cfg.origin)
          throw Object.assign(Error(), { status: 403 });
        const limit =
          route === 'account'
            ? 8192
            : url.pathname.startsWith('/api/revenue')
              ? 5610000
              : 260000;
        if (Number(incoming.headers['content-length']) > limit)
          throw Object.assign(Error(), { status: 413 });
        let body;
        if (writing) {
          const chunks = [];
          let size = 0;
          for await (const chunk of incoming.iterator({
            destroyOnReturn: false,
          })) {
            size += chunk.length;
            if (size > limit) throw Object.assign(Error(), { status: 413 });
            chunks.push(chunk);
          }
          if (size) body = Buffer.concat(chunks, size);
        }
        const response = await dispatch(
          new Request(url, { method, headers, body }),
        );
        status = response.status;
        out.writeHead(status, {
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
          ...Object.fromEntries(response.headers),
        });
        if (response.body && method !== 'HEAD')
          await pipeline(Readable.fromWeb(response.body), out);
        else out.end();
      } catch (error) {
        status = [400, 403, 413].includes(error.status) ? error.status : 500;
        if (!out.headersSent)
          out.writeHead(status, {
            'Cache-Control': 'no-store',
            'Content-Type': 'text/plain',
            Connection: 'close',
          });
        out.end(status === 500 ? 'Request unavailable' : 'Request refused');
      } finally {
        if (incoming.url !== '/healthz' || status >= 400)
          log(JSON.stringify({ method, route, status }));
      }
    },
  );
  let delivery;
  const timer = cfg.paused
    ? null
    : setInterval(() => {
        if (!delivery)
          delivery = deliverOne(store.raw, cfg)
            .catch(() => console.error('Email queue unavailable'))
            .finally(() => {
              delivery = null;
            });
      }, 1500);
  timer?.unref();
  return {
    server,
    store,
    async close() {
      clearInterval(timer);
      if (server.listening) await new Promise((r) => server.close(r));
      await delivery;
      await store.close();
    },
  };
}
