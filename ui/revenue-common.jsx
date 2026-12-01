import React, { useEffect, useState } from 'react';
import { Field, Dialog, ErrorMsg, employeePath } from './shared.jsx';
export const money = (c) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    (c || 0) / 100,
  );
export function Status({ value }) {
  return (
    <span
      className={
        'badge rev-status ' +
        (value === 'rejected' ? 'decision-declined' : 'decision-' + value)
      }
    >
      <i />
      {value || 'Unreported'}
    </span>
  );
}
export function Evidence({ row, close }) {
  const [src, setSrc] = useState(''),
    [err, setErr] = useState('');
  useEffect(() => {
    let url,
      live = true;
    const abort = new AbortController();
    (async () => {
      const res = await fetch('/api/revenue/' + row.id + '/evidence', {
        headers: employeePath() ? { 'X-Ravelle-View': 'employee' } : {},
        signal: abort.signal,
      });
      if (!res.ok) throw Error('Screenshot could not be loaded.');
      const blob = await res.blob();
      if (live) {
        url = URL.createObjectURL(blob);
        setSrc({ url, ext: blob.type === 'image/png' ? 'png' : 'jpg' });
      }
    })().catch((e) => live && setErr(e.message));
    return () => {
      live = false;
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [row.id]);
  return (
    <Dialog title="Screenshot evidence" close={close} wide>
      <ErrorMsg>{err}</ErrorMsg>
      {src ? (
        <>
          <img
            className="rev-image"
            src={src.url}
            alt={
              'Revenue screenshot for ' + row.employee + ' · ' + row.model_name
            }
          />
          <div className="formfoot">
            <a
              className="primary btn"
              download={'ravelle-' + row.id + '.' + src.ext}
              href={src.url}
            >
              Download screenshot
            </a>
          </div>
        </>
      ) : (
        !err && <p>Loading screenshot…</p>
      )}
    </Dialog>
  );
}
export function Filters({ state, f, set, dates = true }) {
  const apply = (key, value) => set({ ...f, [key]: value });
  return (
    <div className="rev-filters">
      {dates && (
        <>
          <Field label="From">
            <input
              type="date"
              value={f.from}
              onChange={(e) => apply('from', e.target.value)}
            />
          </Field>
          <Field label="Through">
            <input
              type="date"
              value={f.to}
              onChange={(e) => apply('to', e.target.value)}
            />
          </Field>
        </>
      )}
      <Field label="Employee">
        <select
          value={f.person}
          onChange={(e) => apply('person', e.target.value)}
        >
          <option value="">All employees</option>
          {state.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.sample ? ' · Sample' : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Model">
        <select
          value={f.model}
          onChange={(e) => apply('model', e.target.value)}
        >
          <option value="">All models</option>
          {state.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Approval status">
        <select
          value={f.status}
          onChange={(e) => apply('status', e.target.value)}
        >
          {['all', 'pending', 'approved', 'rejected'].map((v) => (
            <option key={v} value={v}>
              {v === 'all' ? 'All statuses' : v[0].toUpperCase() + v.slice(1)}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}
