// Server-side only. The provider-specific adapter must be implemented from
// official documentation before constructing or scheduling a synchronizer.
import { setTimeout as sleep } from 'node:timers/promises';
const maxResponse = 2 * 1024 * 1024;
const validId = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= 512;
async function readJson(response) {
  const chunks = [];
  let length = 0;
  if (!response.body) throw Error('InFloww response body missing');
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > maxResponse) throw Error('InFloww response exceeds limit');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Error('InFloww returned invalid JSON');
  }
}
export function integration({
  enabled = false,
  origin,
  credentials,
  adapter,
  db,
  send = fetch,
  wait = sleep,
  log = console.info,
} = {}) {
  if (!enabled) return { sync: async () => ({ status: 'disabled', pages: 0 }) };
  const base = new URL(origin);
  if (
    base.protocol !== 'https:' ||
    base.origin !== origin ||
    typeof credentials !== 'function' ||
    typeof adapter?.page !== 'function' ||
    typeof adapter?.normalize !== 'function'
  )
    throw Error('InFloww adapter configuration incomplete');
  // This interface supports read-only GET requests. Extend when the documented
  // provider protocol requires another safe method.
  async function request(path) {
    const url = new URL(path, base);
    if (url.origin !== base.origin || url.username || url.password)
      throw Error('InFloww request origin refused');
    for (let attempt = 0; attempt < 3; attempt++) {
      const headers = await credentials();
      let response;
      try {
        response = await send(url, {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        if (attempt === 2) throw Error('InFloww network unavailable');
        await wait(500 * 2 ** attempt);
        continue;
      }
      if (response.ok) return readJson(response);
      await response.body?.cancel();
      if (response.status !== 429 && response.status < 500)
        throw Error('InFloww request rejected (' + response.status + ')');
      const retry = response.headers.get('Retry-After');
      const delay =
        retry === null
          ? 500 * 2 ** attempt
          : /^\d+$/.test(retry)
            ? Number(retry) * 1000
            : Math.max(0, Date.parse(retry) - Date.now());
      if (attempt === 2 || !Number.isFinite(delay) || delay > 15000)
        throw Error(
          'InFloww temporarily unavailable. Resume after the provider retry window.',
        );
      await wait(delay);
    }
  }
  return {
    async sync(stream, { maxPages = 10 } = {}) {
      if (
        !validId(stream) ||
        !Number.isInteger(maxPages) ||
        maxPages < 1 ||
        maxPages > 100
      )
        throw Error('Invalid synchronization bounds');
      let pages = 0;
      while (pages < maxPages) {
        const previous = await db
          .prepare('SELECT cursor,synced FROM infloww_cursor WHERE stream=?')
          .get(stream);
        const page = await adapter.page({
          stream,
          cursor: previous?.cursor ?? null,
          request,
        });
        if (
          !Array.isArray(page?.items) ||
          page.items.length > 1000 ||
          !validId(page.checkpoint) ||
          typeof page.done !== 'boolean' ||
          (!page.done && page.checkpoint === previous?.cursor)
        )
          throw Error('Invalid InFloww page or checkpoint');
        const records = page.items.map((item) => {
          const row = adapter.normalize(stream, item);
          if (
            !validId(row?.externalId) ||
            !row.fields ||
            Object.getPrototypeOf(row.fields) !== Object.prototype
          )
            throw Error('Invalid normalized InFloww record');
          const payload = JSON.stringify(row.fields);
          if (Buffer.byteLength(payload) > 32768)
            throw Error('InFloww record exceeds limit');
          return [row.externalId, payload];
        });
        await db.transaction(async () => {
          const latest = await db
            .prepare('SELECT cursor,synced FROM infloww_cursor WHERE stream=?')
            .get(stream);
          if (
            latest?.cursor !== previous?.cursor ||
            latest?.synced !== previous?.synced
          )
            throw Error('Concurrent InFloww synchronization. Retry.');
          const at = Math.max(Date.now(), (previous?.synced || 0) + 1);
          for (const [id, payload] of records)
            await db
              .prepare(
                'INSERT INTO infloww_records VALUES(?,?,?::jsonb,?) ON CONFLICT(stream,external_id) DO UPDATE SET payload=excluded.payload,synced=excluded.synced',
              )
              .run(stream, id, payload, at);
          await db
            .prepare(
              'INSERT INTO infloww_cursor VALUES(?,?,?) ON CONFLICT(stream) DO UPDATE SET cursor=excluded.cursor,synced=excluded.synced',
            )
            .run(stream, page.checkpoint, at);
        });
        pages++;
        log({ integration: 'infloww', records: records.length, pages });
        if (page.done) return { status: 'complete', pages };
      }
      return { status: 'paused', pages };
    },
  };
}
