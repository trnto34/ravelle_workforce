import {fail} from './db.js';
export async function readJSON(req,limit=260000,optional=false) {
  if (Number(req.headers.get('content-length')) > limit)
    fail(413, 'This request is too large.');
  const reader = req.body?.getReader();
  if (!reader && optional)return {};
  if (!reader) fail(422, 'Submission details are missing.');
  const decoder = new TextDecoder();
  let size = 0,
    raw = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      fail(413, 'This request is too large.');
    }
    raw += decoder.decode(value, { stream: true });
  }
  if(!size && optional)return {};
  try {
    const v = JSON.parse(raw + decoder.decode());
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch {}
  fail(422, 'Enter valid submission details.');
}
