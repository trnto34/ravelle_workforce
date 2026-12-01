import React, { useState } from 'react';
import {
  Activity,
  CalendarCheck2,
  Timer,
  UserRoundX,
  CheckCheck,
  CalendarClock,
  ChevronRight,
} from 'lucide-react';
import {
  RowsTable,
  PanelHead,
  Empty,
  ErrorMsg,
  tm,
  pretty,
  datestr,
  hrs,
  api,
  useAction,
} from './shared.jsx';
import { RecordDetails, ShiftForm } from './forms.jsx';

const tiles = [
  ['working', 'Currently working', Activity, 'green', (r) => r.active],
  [
    'scheduled',
    'Scheduled today',
    CalendarCheck2,
    'purple',
    (r, s) => datestr(r.start) === s.today,
  ],
  [
    'late',
    'Late employees',
    Timer,
    'gold',
    (r) => r.late > 0 || r.status === 'LATE',
  ],
  ['absent', 'No-shows', UserRoundX, 'red', (r) => r.status === 'NO SHOW'],
  [
    'completed',
    'Completed shifts',
    CheckCheck,
    'aqua',
    (r, s) => r.clock_out != null && datestr(r.clock_out) === s.today,
  ],
  [
    'upcoming',
    'Upcoming today',
    CalendarClock,
    'blue',
    (r, s) => r.start > s.now && datestr(r.start) === s.today,
  ],
];
function Trend({ data }) {
  const max = Math.max(
    3600000,
    ...data.flatMap((v) => [v.actual, v.scheduled]),
  );
  return (
    <section className="panel">
      <PanelHead title="Workforce hours">
        <small>Last 7 days</small>
      </PanelHead>
      <div className="legend">
        <span>
          <i />
          Worked
        </span>
        <span>
          <i />
          Scheduled
        </span>
      </div>
      <div
        className="bars"
        role="img"
        aria-label={data
          .map(
            (v) =>
              pretty(v.date) +
              ': ' +
              hrs(v.actual) +
              ' worked, ' +
              hrs(v.scheduled) +
              ' scheduled',
          )
          .join('; ')}
      >
        {data.map((v) => (
          <div
            className="bargroup"
            key={v.date}
            title={
              pretty(v.date) +
              ' · ' +
              hrs(v.actual) +
              ' worked / ' +
              hrs(v.scheduled) +
              ' scheduled'
            }
          >
            <div className="barpair">
              <i style={{ height: (100 * v.actual) / max + '%' }} />
              <i style={{ height: (100 * v.scheduled) / max + '%' }} />
            </div>
            <small>{pretty(v.date, { weekday: 'short' })}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
export function Overview(p) {
  const s = p.state,
    [detail, select] = useState(null),
    [editor, edit] = useState(null),
    [filter, setFilter] = useState('all'),
    a = useAction();
  const selected = tiles.find((t) => t[0] === filter),
    matches = selected ? selected[4] : () => true;
  const weight = (r) =>
    r.active
      ? 0
      : ['LATE', 'NO SHOW'].includes(r.status)
        ? 1
        : r.status === 'SCHEDULED'
          ? 2
          : 3;
  const list = s.rows
    .filter((r) => matches(r, s))
    .sort((x, y) => weight(x) - weight(y) || x.start - y.start);
  function change(key) {
    setFilter(key);
  }
  return (
    <>
      <div className="metrics">
        {tiles.map(([key, label, Icon, tone]) => (
          <button
            aria-pressed={filter === key}
            onClick={() => change(filter === key ? 'all' : key)}
            className={
              'metric metric-button ' +
              (key === 'working' ? 'keymetric ' : '') +
              (filter === key ? 'metric-chosen' : '')
            }
            key={key}
          >
            <span className={'metricicon ' + tone}>
              <Icon size={17} />
            </span>
            <b>{s.metrics[key]}</b>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="overviewgrid">
        <section className="panel livepanel">
          <PanelHead title="Live attendance">
            <span className="livepill">
              <i /> Live
            </span>
          </PanelHead>
          <div className="focusfilter">
            <span>{selected ? selected[1] : 'All shifts today'}</span>
            {selected && (
              <button className="link" onClick={() => change('all')}>
                Clear filter
              </button>
            )}
          </div>
          {list.length ? (
            <RowsTable key={filter} rows={list} open={select} pageSize={8} />
          ) : (
            <Empty title="No shifts match this view" />
          )}
          <div className="panelfoot">
            <small>
              {list.length} {list.length === 1 ? 'shift' : 'shifts'} in view
            </small>
            <button className="link" onClick={() => p.nav('Attendance')}>
              View attendance
            </button>
          </div>
        </section>
        <aside className="panel upnext">
          <PanelHead title="Up next">
            <CalendarClock size={17} />
          </PanelHead>
          <ErrorMsg>{a.err}</ErrorMsg>
          {s.upcoming.length ? (
            s.upcoming.slice(0, 4).map((r) => (
              <button
                className="nextrow plain"
                key={r.id}
                onClick={() =>
                  a.run(async () => {
                    const row = await api('shifts/' + r.id);
                    edit({ date: datestr(row.start), row });
                  })
                }
              >
                <div className="datebox">
                  <small>{pretty(datestr(r.start), { month: 'short' })}</small>
                  <b>{Number(datestr(r.start).slice(-2))}</b>
                </div>
                <div className="nextinfo">
                  <b>{r.employee}</b>
                  <small>{r.model_name}</small>
                  <time>
                    {tm(r.start)} – {tm(r.end)}
                  </time>
                </div>
                <ChevronRight size={14} />
              </button>
            ))
          ) : (
            <Empty title="No upcoming shifts">
              New assignments will appear here.
            </Empty>
          )}
          <div className="panelfoot">
            <button className="link" onClick={() => p.nav('Schedule')}>
              Open schedule
            </button>
          </div>
        </aside>
      </div>
      <Trend data={s.trend} />
      {detail && (
        <RecordDetails {...p} row={detail} close={() => select(null)} />
      )}{' '}
      {editor && <ShiftForm {...p} entry={editor} close={() => edit(null)} />}
    </>
  );
}
