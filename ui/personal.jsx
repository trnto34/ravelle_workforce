import React, { useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  LogIn,
  LogOut,
  Timer,
} from 'lucide-react';
import {
  Badge,
  Dialog,
  Field,
  Empty,
  ErrorMsg,
  Load,
  RowsTable,
  PanelHead,
  api,
  useAction,
  useRead,
  add,
  datestr,
  tm,
  stamp,
  hrs,
  pretty,
  weekStart,
} from './shared.jsx';
import { RecordDetails } from './forms.jsx';

function ShiftList({ rows, onOpen }) {
  return rows.length ? (
    <div className="personal-shifts">
      {rows.map((r) => (
        <button className="shiftline" key={r.id} onClick={() => onOpen(r)}>
          <div className="datebox">
            <small>{pretty(datestr(r.start), { month: 'short' })}</small>
            <b>{Number(datestr(r.start).slice(-2))}</b>
          </div>
          <span className="sl-text">
            <b>{r.model_name}</b>
            <small>
              {tm(r.start)} – {tm(r.end)}
              {datestr(r.start) !== datestr(r.end) ? ' (+1 day)' : ''}
            </small>
          </span>
          <Badge value={r.status} />
          <ChevronRight size={14} />
        </button>
      ))}
    </div>
  ) : (
    <Empty title="No shifts in this period" />
  );
}
function Elapsed({ since, serverNow }) {
  const [elapsed, set] = useState(Math.max(0, serverNow - since));
  useEffect(() => {
    const sync = Date.now(),
      update = () => set(Math.max(0, serverNow - since + Date.now() - sync));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [since, serverNow]);
  const n = Math.floor(elapsed / 1000);
  return (
    <div className="elapsed">
      <Timer size={16} />
      <span>Time on shift</span>
      <b>
        {[Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
          .map((v) => String(v).padStart(2, '0'))
          .join(':')}
      </b>
    </div>
  );
}
export function PersonalHome(p) {
  const s = p.state,
    shift = s.active || s.next,
    ready = !!s.next && s.now >= s.next.start - 1800000,
    a = useAction();
  const [detail, open] = useState(null),
    [ending, end] = useState(null);
  function punch(action, target) {
    a.run(async () => {
      await api('clock/' + action, 'POST', { shift_id: target });
      end(null);
      await p.changed(
        action === 'in' ? 'You are clocked in' : 'Clock-out recorded',
      );
    });
  }
  const future = s.rows.filter((r) => r.clock_in == null && r.end > s.now);
  const closedWindow = s.rows.find(
    (r) => r.clock_out != null && r.start <= s.now && r.end > s.now,
  );
  return (
    <>
      <div className="portalgrid">
        <section className="panel clockcard shift-focus">
          <div className="focus-inner">
            <div className="focus-top">
              <span className="focus-label">
                <Clock3 size={15} />
                {s.active ? 'Current shift' : 'Next shift'}
              </span>
              <Badge
                value={s.active ? 'WORKING' : shift ? 'SCHEDULED' : 'OFF SHIFT'}
              />
            </div>
            <h2>{shift?.model_name || 'No upcoming shift'}</h2>
            {shift && (
              <p>
                {pretty(datestr(shift.start), {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'short',
                })}{' '}
                · {tm(shift.start)} – {tm(shift.end)}
              </p>
            )}
            {s.active ? (
              <Elapsed since={s.active.clock_in} serverNow={s.now} />
            ) : (
              <p className="clockhint">
                {!shift
                  ? 'Your assignments will appear here.'
                  : ready
                    ? 'Clock-in is open.'
                    : 'Clock-in opens at ' + stamp(shift.start - 1800000) + '.'}
              </p>
            )}
            <div className="clockbtns">
              <button
                disabled={!!s.active || !ready || a.busy}
                className="primary"
                onClick={() => punch('in', s.next.id)}
              >
                <LogIn size={17} /> Clock in
              </button>
              <button
                disabled={!s.active || a.busy}
                onClick={() => end(s.active)}
              >
                <LogOut size={17} /> Clock out
              </button>
            </div>
            <ErrorMsg>{a.err}</ErrorMsg>
            {s.me.owner &&
              !s.active &&
              !ready &&
              (closedWindow ? (
                <small>
                  Sample shift completed. Another practice slot opens at{' '}
                  {tm(closedWindow.end)}.
                </small>
              ) : (
                <button
                  className="link"
                  onClick={() =>
                    a.run(async () => {
                      await api('sample-shift', 'POST', {});
                      await p.changed('Sample shift ready');
                    })
                  }
                >
                  Prepare a sample shift to test clock-in
                </button>
              ))}
          </div>
        </section>
        <section className="panel">
          <PanelHead title="Upcoming assignments">
            <button className="link" onClick={() => p.nav('My schedule')}>
              View schedule
            </button>
          </PanelHead>
          <ShiftList rows={future.slice(0, 3)} onOpen={open} />
        </section>
      </div>
      <section className="panel">
        <PanelHead title="Recent attendance">
          <button className="link" onClick={() => p.nav('My attendance')}>
            View history
          </button>
        </PanelHead>
        <RowsTable full noPerson rows={s.history.slice(0, 5)} open={open} />
      </section>
      {detail && <RecordDetails {...p} row={detail} close={() => open(null)} />}
      {ending && (
        <Dialog title="Finish this shift?" close={() => end(null)}>
          <p>
            Your clock-out will be recorded for{' '}
            <strong>{ending.model_name}</strong>.
          </p>
          <ErrorMsg>{a.err}</ErrorMsg>
          <div className="formfoot">
            <button onClick={() => end(null)}>Keep working</button>
            <button
              className="primary"
              disabled={a.busy}
              onClick={() => punch('out', ending.id)}
            >
              Confirm clock-out
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
export function PersonalRecords(p) {
  const s = p.state,
    schedule = p.page === 'My schedule',
    today = s.today,
    [start, setStart] = useState(schedule ? weekStart(today) : add(today, -29)),
    [end, setEnd] = useState(schedule ? add(weekStart(today), 6) : today),
    [detail, open] = useState(null);
  const period = useRead(
    'records?' + new URLSearchParams({ from: start, to: end }),
    p.tick,
  );
  const data = period.data;
  const rows = (data?.rows || []).filter(
    (r) => schedule || r.start <= s.now || r.clock_in != null,
  );
  function move(n) {
    const d = add(weekStart(start || today), 7 * n);
    setStart(d);
    setEnd(add(d, 6));
  }
  return (
    <>
      <section className="panel">
        <div className="filters personalfilters">
          {schedule ? (
            <>
              <button
                className="icon"
                aria-label="Previous week"
                onClick={() => move(-1)}
              >
                <ChevronLeft size={17} />
              </button>
              <strong>
                {pretty(start)} – {pretty(end)}
              </strong>
              <button
                className="icon"
                aria-label="Next week"
                onClick={() => move(1)}
              >
                <ChevronRight size={17} />
              </button>
              <button
                onClick={() => {
                  setStart(weekStart(today));
                  setEnd(add(weekStart(today), 6));
                }}
              >
                This week
              </button>
              <Field label="Week containing">
                <input
                  type="date"
                  value={start}
                  onChange={(e) => {
                    if (e.target.value) {
                      const w = weekStart(e.target.value);
                      setStart(w);
                      setEnd(add(w, 6));
                    }
                  }}
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="From">
                <input
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </Field>
              <Field label="Through">
                <input
                  type="date"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </Field>
              {data && (
                <span className="hours-total">
                  <Clock3 size={15} /> {hrs(data.totals.actual)} worked
                </span>
              )}
            </>
          )}
        </div>
        <ErrorMsg>{period.error}</ErrorMsg>
        {data ? (
          schedule ? (
            <ShiftList rows={rows} onOpen={open} />
          ) : (
            <RowsTable noPerson full rows={[...rows].reverse()} open={open} />
          )
        ) : (
          !period.error && <Load />
        )}
      </section>
      {detail && <RecordDetails {...p} row={detail} close={() => open(null)} />}
    </>
  );
}
