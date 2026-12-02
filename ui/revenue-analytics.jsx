import React, { useState } from 'react';
import {
  Banknote,
  TrendingUp,
  CalendarDays,
  CalendarRange,
  Clock3,
  ReceiptText,
  Download,
} from 'lucide-react';
import {
  add,
  weekStart,
  monthStart,
  monthMove,
  Field,
  PanelHead,
  ErrorMsg,
  Load,
  Empty,
  useRead,
  useAction,
} from './shared.jsx';
import { money, Status, Filters } from './revenue-common.jsx';
import { Trend, Ranking, Contribution } from './revenue-charts.jsx';
import { sheets } from './files.jsx';
function dates(d, period) {
  if (period === 'daily') return { from: d, to: d };
  if (period === 'weekly') {
    const from = weekStart(d);
    return { from, to: add(from, 6) };
  }
  return { from: monthStart(d), to: add(monthMove(d, 1), -1) };
}
const pct = (n) =>
  n == null ? '' : (n > 0 ? '+' : '') + n.toLocaleString('en-US') + '%';
const tabs = ['Company', 'Employee', 'Model'];
export function RevenueAnalytics(p) {
  const today = p.state.today,
    [tab, setTab] = useState('Company'),
    [period, setPeriod] = useState('monthly'),
    [anchor, setAnchor] = useState(today),
    [resolution, setResolution] = useState('days'),
    [format, setFormat] = useState('xlsx'),
    [f, set] = useState({
      ...dates(today, 'monthly'),
      person: '',
      model: '',
      status: 'all',
    }),
    [limit, more] = useState(20),
    a = useAction();
  const { data: r, error } = useRead(
    'revenue-report?' + new URLSearchParams({ ...f, period }),
    p.tick,
    { liveRevenue: true },
  );
  const names = {
    employee:
      p.state.people.find((x) => x.id === f.person)?.name || 'All employees',
    model: p.state.models.find((x) => x.id === f.model)?.name || 'All models',
  };
  function focus(type, id) {
    setTab(type);
    set({ ...f, [type === 'Employee' ? 'person' : 'model']: id });
    more(20);
  }
  function preset(next, d) {
    setPeriod(next);
    setAnchor(d);
    if (next !== 'custom') set({ ...f, ...dates(d, next) });
    more(20);
  }
  async function download() {
    a.run(async () => {
      const blob = await (await sheets()).makeRevenueExport(r, format, names),
        url = URL.createObjectURL(blob),
        el = document.createElement('a');
      el.href = url;
      el.download = 'Ravelle-revenue-' + r.from + '-' + r.to + '.' + format;
      el.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    });
  }
  const k = r?.kpis;
  return (
    <>
      <div className="rev-tabs" aria-label="Revenue report view">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            className={t === tab ? 'chosen' : ''}
            onClick={() => {
              setTab(t);
              set({
                ...f,
                person: t === 'Employee' ? f.person : '',
                model: t === 'Model' ? f.model : '',
              });
              more(20);
            }}
          >
            {t === 'Company' ? 'Company overview' : t + ' performance'}
          </button>
        ))}
      </div>
      <section className="panel rev-controls">
        <div className="rev-period">
          <div className="rev-tabs">
            {['daily', 'weekly', 'monthly', 'custom'].map((k) => (
              <button
                key={k}
                aria-pressed={k === period}
                className={k === period ? 'chosen' : ''}
                onClick={() => preset(k, anchor)}
              >
                {k}
              </button>
            ))}
          </div>
          {period !== 'custom' && (
            <Field label="Reporting date">
              <input
                type="date"
                value={anchor}
                onChange={(e) =>
                  e.target.value && preset(period, e.target.value)
                }
              />
            </Field>
          )}
        </div>
        <Filters
          state={p.state}
          f={f}
          dates={period === 'custom'}
          set={(v) => {
            set(v);
            more(20);
          }}
        />
        {tab !== 'Company' && !f[tab === 'Employee' ? 'person' : 'model'] && (
          <small>
            Select {tab === 'Employee' ? 'an employee' : 'a model'} above or
            choose one in the performance ranking.
          </small>
        )}
      </section>
      <ErrorMsg>{error}</ErrorMsg>
      {!r && !error ? (
        <Load />
      ) : (
        r && (
          <>
            <div className="rev-kpis">
              {[
                ['Total revenue', money(k.total), Banknote, 'All time'],
                [
                  'Today’s revenue',
                  money(k.today),
                  TrendingUp,
                  'Today',
                  k.changes.today,
                ],
                [
                  'This week’s revenue',
                  money(k.week),
                  CalendarDays,
                  'Week to date',
                  k.changes.week,
                ],
                [
                  'This month’s revenue',
                  money(k.month),
                  CalendarRange,
                  'Month to date',
                  k.changes.month,
                ],
                [
                  'Pending revenue approvals',
                  money(k.pending),
                  Clock3,
                  k.pendingCount + ' pending · All dates',
                ],
                ['Total submissions', k.count, ReceiptText, 'Selected period'],
              ].map(([title, value, Icon, scope, change]) => (
                <section className="panel rev-kpi" key={title}>
                  <div>
                    <span>{title}</span>
                    <Icon size={17} />
                  </div>
                  <strong>{value}</strong>
                  <small>
                    {scope}
                    {change != null && (
                      <b title="Compared with the previous equivalent period">
                        {' '}
                        · {pct(change)}
                      </b>
                    )}
                  </small>
                </section>
              ))}
            </div>
            <section className="panel rev-report-head">
              <div>
                <small>
                  {r.from} — {r.to}
                </small>
                <h2>
                  {tab === 'Company'
                    ? 'Company revenue'
                    : tab === 'Employee'
                      ? names.employee
                      : names.model}
                </h2>
                <p>
                  Approved revenue by shift start date in Sarajevo, including
                  approved sample-account submissions.
                </p>
              </div>
              <div className="rev-export">
                <select
                  aria-label="Export format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                >
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="csv">CSV</option>
                  <option value="pdf">PDF</option>
                </select>
                <button disabled={a.busy} onClick={download}>
                  <Download size={15} /> Export
                </button>
              </div>
              <ErrorMsg>{a.err}</ErrorMsg>
            </section>
            <div className="rev-summary">
              {[
                ['Approved revenue', money(r.totals.cents)],
                ['Shifts worked', r.totals.worked],
                ['Completed shifts', r.totals.completed],
                ['Average per worked shift', money(r.totals.average)],
              ].map(([l, v]) => (
                <div key={l}>
                  <small>{l}</small>
                  <b>{v}</b>
                </div>
              ))}
            </div>
            <div className="rev-comparison">
              <span>
                Previous period · {r.previous.from} – {r.previous.to}
              </span>
              <b>
                {money(r.previous.cents)}
                {r.change != null ? ' · ' + pct(r.change) : ''}
              </b>
            </div>
            <div className="rev-resolution">
              <Field label="Trend interval">
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                >
                  <option value="days">Daily</option>
                  <option value="weeks">Weekly</option>
                  <option value="months">Monthly</option>
                </select>
              </Field>
            </div>
            <Trend title="Approved revenue over time" rows={r[resolution]} />
            <div className="rev-grid">
              <Ranking
                title="Revenue by employee"
                rows={r.people}
                onPick={(id) => focus('Employee', id)}
              />
              <Ranking
                title="Revenue by model"
                rows={r.models}
                onPick={(id) => focus('Model', id)}
              />
              <Contribution title="Employee contribution" rows={r.people} />
              <Contribution title="Model contribution" rows={r.models} />
            </div>
            <Trend title="Daily revenue comparison" rows={r.days} bar />
            <section className="panel">
              <PanelHead title="Revenue per shift" />
              {r.shifts.length ? (
                <>
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          {[
                            'Shift date',
                            'Employee',
                            'Model',
                            'Status',
                            'Reported (USD)',
                            'Approved (USD)',
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[...r.shifts]
                          .reverse()
                          .slice(0, limit)
                          .map((s) => (
                            <tr key={s.id}>
                              <td>{s.date}</td>
                              <td>{s.employee}</td>
                              <td>{s.model_name}</td>
                              <td>
                                <Status value={s.status} />
                              </td>
                              <td>{s.submission ? money(s.cents) : '—'}</td>
                              <td>{money(s.official)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  {limit < r.shifts.length && (
                    <button onClick={() => more(limit + 30)}>
                      Show more shifts
                    </button>
                  )}
                </>
              ) : (
                <Empty title="No matching shifts" />
              )}
            </section>
          </>
        )
      )}
    </>
  );
}
