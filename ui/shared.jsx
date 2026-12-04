import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  ChevronsUpDown,
  Inbox,
} from 'lucide-react';
export const zone = 'Europe/Sarajevo',
  day = 86400000,
  minute = 60000;
export const employeePath = () => location.pathname.startsWith('/employee');
export async function api(path, method = 'GET', data) {
  const res = await fetch('/api/' + path, {
    method,
    cache: 'no-store',
    headers: {
      'X-Ravelle-Request': '1',
      ...(employeePath() ? { 'X-Ravelle-View': 'employee' } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  let json;
  try {
    json = await res.json();
  } catch {
    throw Object.assign(
      Error('Your session could not reach the workspace. Reload and sign in again.'),
      { status: res.status },
    );
  }
  if (!res.ok)
    throw Object.assign(Error(json.error || 'Request failed.'), {
      status: res.status,
    });
  if (method !== 'GET' && (path === 'revenue' || path.startsWith('revenue/'))) {
    window.dispatchEvent(new Event('ravelle:revenue'));
    try {
      localStorage.setItem('ravelle:revenue', crypto.randomUUID());
    } catch {}
  }
  return json;
}
export function useRead(path, tick, { liveRevenue = false } = {}) {
  const [result, set] = useState({ data: null, error: '' }),
    ref = useRef('');
  useEffect(() => {
    let live = true,
      busy = false,
      queued = false,
      timer;
    if (ref.current !== path) {
      set({ data: null, error: '' });
      ref.current = path;
    }
    async function refresh() {
      if (!live) return;
      if (busy) {
        queued = true;
        return;
      }
      clearTimeout(timer);
      busy = true;
      try {
        const data = await api(path);
        if (live) set({ data, error: '' });
      } catch (e) {
        if (live) set({ data: null, error: e.message });
      } finally {
        busy = false;
        if (live && queued) {
          queued = false;
          void refresh();
        } else if (live && liveRevenue && !document.hidden)
          timer = setTimeout(refresh, 4000);
      }
    }
    function visible() {
      if (!document.hidden) void refresh();
      else clearTimeout(timer);
    }
    function storage(e) {
      if (e.key === 'ravelle:revenue') visible();
    }
    if (liveRevenue) {
      window.addEventListener('storage', storage);
      window.addEventListener('ravelle:revenue', visible);
      window.addEventListener('focus', visible);
      document.addEventListener('visibilitychange', visible);
    }
    void refresh();
    return () => {
      live = false;
      clearTimeout(timer);
      if (liveRevenue) {
        window.removeEventListener('storage', storage);
        window.removeEventListener('ravelle:revenue', visible);
        window.removeEventListener('focus', visible);
        document.removeEventListener('visibilitychange', visible);
      }
    };
  }, [path, tick, liveRevenue]);
  return result;
}
export const datestr = (n) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(n);
export const tm = (n) =>
  n == null
    ? '—'
    : new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(n);
export const pretty = (d, opt = { day: 'numeric', month: 'short' }) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    ...opt,
  });
export const stamp = (n) =>
  n == null ? '—' : pretty(datestr(n)) + ' · ' + tm(n);
export const add = (d, n) =>
  new Date(Date.parse(d + 'T12:00:00Z') + n * day).toISOString().slice(0, 10);
export const weekStart = (d) =>
  add(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
export const monthStart = (d) => d.slice(0, 7) + '-01';
export function monthMove(d, n) {
  const t = new Date(monthStart(d) + 'T12:00:00Z');
  t.setUTCMonth(t.getUTCMonth() + n);
  return t.toISOString().slice(0, 10);
}
export const hrs = (ms) =>
  (Math.round(ms / 360000) / 10).toLocaleString('en-GB') + ' h';
export const initials = (s) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase();
export function Avatar({ name }) {
  let n = 0;
  for (const c of name) n += c.charCodeAt(0);
  return <span className={'avatar c' + (n % 6)}>{initials(name)}</span>;
}
const labels = {
  'OFF SHIFT': 'Off shift',
  WORKING: 'Working',
  'ON TIME': 'On time',
  LATE: 'Late',
  'NO SHOW': 'No show',
  'EARLY DEPARTURE': 'Early departure',
  COMPLETED: 'Completed',
  SCHEDULED: 'Scheduled',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
};
export function Badge({ value }) {
  return (
    <span className={'badge b-' + value.replaceAll(' ', '-').toLowerCase()}>
      <i />
      {labels[value] || value}
    </span>
  );
}
export function Sample({ show = true }) {
  return show ? <span className="sample">Sample</span> : null;
}
export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function ErrorMsg({ children }) {
  return children ? (
    <div role="alert" className="error">
      {children}
    </div>
  ) : null;
}
export function Empty({ title, children }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Inbox size={23} />
      </span>
      <strong>{title}</strong>
      {children && <small>{children}</small>}
    </div>
  );
}
export function Load() {
  return (
    <div className="loading skeleton" role="status">
      <span>Loading workspace…</span>
      <i />
      <i />
      <i />
    </div>
  );
}
export function Dialog({ title, close, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  function dismiss() {
    const d = ref.current;
    if (
      !d.animate ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      close();
      return;
    }
    const animation = d.animate(
      [
        { opacity: 1, transform: 'translateY(0)' },
        { opacity: 0, transform: 'translateY(3px)' },
      ],
      { duration: 150, easing: 'ease-in', fill: 'forwards' },
    );
    animation.onfinish = () => {
      if (d.isConnected) close();
    };
  }
  return (
    <dialog
      aria-label={title}
      className={wide ? 'wide' : ''}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div className="dialoghead">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon"
          onClick={dismiss}
          aria-label="Close dialog"
        >
          <X size={18} />
        </button>
      </div>
      <div className="dialogbody">{children}</div>
    </dialog>
  );
}
export function PanelHead({ title, children, icon: Icon }) {
  return (
    <div className="panelhead">
      <h2>
        {Icon && <Icon size={17} />} {title}
      </h2>
      {children}
    </div>
  );
}
export function Employee({ name, sample, sub }) {
  return (
    <div className="identity">
      <Avatar name={name} />
      <div>
        <strong>{name}</strong>
        {sub && <small>{sub}</small>}
      </div>
      {sample ? <Sample /> : null}
    </div>
  );
}
export function RowsTable({
  rows = [],
  open,
  full = false,
  noPerson = false,
  pageSize = 20,
}) {
  const [sort, setSort] = useState(null),
    [index, setIndex] = useState(0);
  if (!rows.length)
    return (
      <Empty title="No matching shifts">
        {noPerson
          ? 'Your assigned shifts will appear here.'
          : 'Try another date or add a shift to the schedule.'}
      </Empty>
    );
  const columns = [
    ...(noPerson ? [] : [['employee', 'Employee']]),
    ['model_name', 'Assigned model'],
    ['start', full ? 'Scheduled shift' : 'Scheduled start'],
    ['clock_in', 'Clock-in'],
    ...(full
      ? [
          ['clock_out', 'Clock-out'],
          ['actual', 'Worked'],
        ]
      : []),
    ['status', 'Status'],
  ];
  function change(key) {
    setIndex(0);
    setSort(
      sort?.key === key
        ? sort.desc
          ? null
          : { key, desc: true }
        : { key, desc: false },
    );
  }
  const sorted = sort
    ? [...rows].sort((a, b) => {
        const x = a[sort.key],
          y = b[sort.key];
        if (x == null || y == null)
          return Number(x == null) - Number(y == null);
        return (
          (sort.desc ? -1 : 1) *
          (typeof x === 'number' ? x - y : String(x).localeCompare(String(y)))
        );
      })
    : rows;
  const pages = Math.ceil(rows.length / pageSize),
    page = Math.min(index, pages - 1),
    start = page * pageSize;
  return (
    <>
      <div
        className="scroll"
        role="region"
        aria-label="Attendance table"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {columns.map(([key, label]) => {
                const active = sort?.key === key,
                  Icon = active
                    ? sort.desc
                      ? ArrowDown
                      : ArrowUp
                    : ChevronsUpDown;
                return (
                  <th
                    scope="col"
                    key={key}
                    aria-sort={
                      active ? (sort.desc ? 'descending' : 'ascending') : 'none'
                    }
                  >
                    <button
                      className="sorthead"
                      onClick={() => change(key)}
                      aria-label={'Sort by ' + label.toLowerCase()}
                    >
                      {label}
                      <Icon size={12} />
                    </button>
                  </th>
                );
              })}
              <th scope="col">
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.slice(start, start + pageSize).map((r) => (
              <tr key={r.id}>
                {!noPerson && (
                  <td>
                    <Employee
                      name={r.employee}
                      sub={[
                        r.discord ? '@' + r.discord : '',
                        r.sample ? 'Sample' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    />
                  </td>
                )}
                <td>
                  <span className="modelname">
                    <i />
                    {r.model_name}
                  </span>
                </td>
                <td>
                  {full ? (
                    <>
                      <small>{pretty(datestr(r.start))}</small>
                      {tm(r.start)} – {tm(r.end)}
                    </>
                  ) : (
                    tm(r.start)
                  )}
                </td>
                <td>{tm(r.clock_in)}</td>
                {full && (
                  <>
                    <td>{tm(r.clock_out)}</td>
                    <td>{hrs(r.actual)}</td>
                  </>
                )}
                <td>
                  <Badge value={r.status} />
                </td>
                <td>
                  <button
                    className="icon mini"
                    aria-label={'View ' + r.employee + ' shift'}
                    onClick={() => open(r)}
                  >
                    <ChevronRight size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="tablepager">
          <span aria-live="polite">
            {start + 1}–{Math.min(rows.length, start + pageSize)} of{' '}
            {rows.length}
          </span>
          <button
            className="icon border"
            aria-label="Previous page"
            disabled={!page}
            onClick={() => setIndex(page - 1)}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className="icon border"
            aria-label="Next page"
            disabled={page === pages - 1}
            onClick={() => setIndex(page + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
    </>
  );
}

export function useAction() {
  const [busy, pending] = useState(false),
    [err, error] = useState('');
  async function run(fn) {
    if (busy) return;
    pending(true);
    error('');
    try {
      await fn();
    } catch (e) {
      error(e.message);
      if (!document.querySelector('dialog[open]'))
        window.dispatchEvent(
          new CustomEvent('ravelle:error', { detail: e.message }),
        );
    } finally {
      pending(false);
    }
  }
  return { busy, err, run, error };
}
export function Brand() {
  return (
    <div className="brand">
      <img
        className="ravelle-symbol"
        src="/ravelle-mark.svg"
        alt=""
        width="44"
        height="44"
      />
      <div>
        <b>Ravelle</b>
        <small>Workforce</small>
      </div>
    </div>
  );
}
