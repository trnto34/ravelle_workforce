import React, { useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import {
  api,
  Dialog,
  Field,
  ErrorMsg,
  Sample,
  Badge,
  Employee,
  stamp,
  tm,
  hrs,
  datestr,
  useAction,
  useRead,
} from './shared.jsx';
import { localTime } from '../src/time.js';
export function ShiftForm({ state, entry, close, changed }) {
  const r = entry.row,
    edit = r && !entry.copy,
    readOnly = edit && r.clock_in != null,
    a = useAction(),
    [del, setDel] = useState(false);
  const save = (e) => {
    e.preventDefault();
    const vals = Object.fromEntries(new FormData(e.currentTarget));
    a.run(async () => {
      await api('shifts' + (edit ? '/' + r.id : ''), edit ? 'PUT' : 'POST', {
        ...vals,
        revision: r?.revision,
      });
      await changed(edit ? 'Shift updated' : 'Shift created');
      close();
    });
  };
  return (
    <Dialog
      title={
        edit ? 'Shift details' : entry.copy ? 'Copy shift' : 'Create shift'
      }
      close={close}
    >
      <form onSubmit={save}>
        <fieldset disabled={readOnly || a.busy}>
          <Field label="Employee">
            <select
              required
              name="person"
              defaultValue={r?.person || entry.person || ''}
            >
              <option value="">Choose employee</option>
              {state.people
                .filter((x) => x.active || x.id === r?.person)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.sample ? ' · Sample' : ''}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Social media model">
            <select
              required
              name="model"
              defaultValue={r?.model || entry.model || ''}
            >
              <option value="">Choose model</option>
              {state.models
                .filter((x) => x.active || x.id === r?.model)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Date">
            <input
              required
              type="date"
              name="date"
              defaultValue={entry.date || state.today}
            />
          </Field>
          <div className="formgrid">
            <Field label="Start time">
              <input
                required
                type="time"
                name="start"
                defaultValue={r ? tm(r.start) : '09:00'}
              />
            </Field>
            <Field label="End time">
              <input
                required
                type="time"
                name="end"
                defaultValue={r ? tm(r.end) : '17:00'}
              />
            </Field>
          </div>
        </fieldset>
        <p className="hint">
          Times are in Europe/Sarajevo. An earlier end time finishes the
          following day.
        </p>
        {readOnly && (
          <p className="hint">
            Attendance is recorded. Open the attendance record to correct clock
            times.
          </p>
        )}
        <ErrorMsg>{a.err}</ErrorMsg>
        <div className="formfoot">
          {edit && !readOnly && (
            <button
              type="button"
              className="danger"
              onClick={() => setDel(true)}
            >
              <Trash2 size={15} /> Delete
            </button>
          )}
          <button type="button" onClick={close}>
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {!readOnly && (
            <button className="primary" disabled={a.busy}>
              {edit ? 'Save changes' : 'Create shift'}
            </button>
          )}
        </div>
      </form>
      {del && (
        <div className="confirm">
          <p>Delete this shift for {r.employee}?</p>
          <button onClick={() => setDel(false)}>Keep shift</button>{' '}
          <button
            className="danger"
            disabled={a.busy}
            onClick={() =>
              a.run(async () => {
                await api('shifts/' + r.id, 'DELETE', { revision: r.revision });
                await changed('Shift deleted');
                close();
              })
            }
          >
            Confirm deletion
          </button>
        </div>
      )}
    </Dialog>
  );
}
export function RecordDetails({ row: r, state, close, changed, tick }) {
  const [editing, edit] = useState(false),
    a = useAction(),
    history = useRead('shifts/' + r.id + '/history', tick),
    admin = state.me.role === 'admin';
  const asLocal = (n) => (n == null ? '' : datestr(n) + 'T' + tm(n)),
    parse = (v) => (v ? localTime(v.slice(0, 10), v.slice(11, 16)) : null);
  async function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    a.run(async () => {
      await api(
        admin ? 'shifts/' + r.id + '/correct' : 'requests',
        admin ? 'PUT' : 'POST',
        {
          shift: r.id,
          revision: r.revision,
          reason: f.reason,
          clock_in: f.inc === asLocal(r.clock_in) ? r.clock_in : parse(f.inc),
          clock_out:
            f.out === asLocal(r.clock_out) ? r.clock_out : parse(f.out),
        },
      );
      await changed(
        admin ? 'Attendance corrected' : 'Correction sent for review',
      );
      close();
    });
  }
  return (
    <Dialog title="Attendance record" close={close}>
      <div className="between">
        <Employee name={r.employee} sub={r.model_name} />
        <Badge value={r.status} />
      </div>
      <dl className="facts">
        {Object.entries({
          'Scheduled start': stamp(r.start),
          'Scheduled end': stamp(r.end),
          'Clock-in': stamp(r.clock_in),
          'Clock-out': stamp(r.clock_out),
          Worked: hrs(r.actual),
          Arrival: r.arrival
            ? r.late
              ? r.late + ' min late'
              : 'On time'
            : 'Awaiting clock-in',
        }).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {!admin && history.data?.pending && (
        <p className="hint">Your correction request is awaiting review.</p>
      )}
      {!editing &&
        (admin ||
          (history.data &&
            !history.data.pending &&
            (r.start <= state.now || r.clock_in != null))) && (
          <button onClick={() => edit(true)}>
            {admin ? 'Correct attendance' : 'Request a correction'}
          </button>
        )}
      {editing && (
        <form onSubmit={submit}>
          <div className="formgrid">
            <Field label="Clock-in · Sarajevo">
              <input
                type="datetime-local"
                name="inc"
                defaultValue={asLocal(r.clock_in)}
              />
            </Field>
            <Field label="Clock-out · Sarajevo">
              <input
                type="datetime-local"
                name="out"
                defaultValue={asLocal(r.clock_out)}
              />
            </Field>
          </div>
          <Field label="Reason for correction">
            <textarea name="reason" required maxLength={500} />
          </Field>
          <ErrorMsg>{a.err}</ErrorMsg>
          <button disabled={a.busy} className="primary">
            {admin ? 'Save correction' : 'Send request'}
          </button>
        </form>
      )}
      <h3 className="sectiontitle">Attendance history</h3>
      <ErrorMsg>{history.error}</ErrorMsg>
      {history.data?.events?.length ? (
        history.data.events.map((e, i) => {
          let detail = e.detail;
          if (e.kind === 'Correction') {
            try {
              const v = JSON.parse(e.detail);
              detail =
                v.reason +
                ' · ' +
                v.before.map(stamp).join(' / ') +
                ' → ' +
                v.after.map(stamp).join(' / ');
            } catch {}
          }
          return (
            <div className="timeline" key={i}>
              <i />
              <div>
                <strong>{e.kind}</strong>
                <small>
                  {stamp(e.at)} · {e.actor}
                </small>
                <p>{detail}</p>
              </div>
            </div>
          );
        })
      ) : (
        <small>No events recorded yet.</small>
      )}
    </Dialog>
  );
}
export function ProfileForm({ state, kind, record: r, close, changed }) {
  const person = kind === 'people',
    a = useAction(),
    [confirm, setConfirm] = useState(null);
  async function save(values) {
    await api(kind + (r ? '/' + r.id : ''), r ? 'PUT' : 'POST', values);
    await changed(person ? 'Employee saved' : 'Model saved');
    close();
  }
  return (
    <Dialog
      title={(r ? 'Edit ' : 'Add ') + (person ? 'employee' : 'model')}
      close={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(e.currentTarget));
          v.active = v.active === 'yes';
          v.revision = r?.revision;
          if (r?.active && !v.active) {
            setConfirm(v);
            return;
          }
          a.run(() => save(v));
        }}
      >
        <Field label={person ? 'Full name' : 'Model name'}>
          <input required name="name" maxLength={80} defaultValue={r?.name} />
        </Field>
        {person && (
          <>
            <Field label="Sign-in email">
              <input
                type="email"
                name="email"
                defaultValue={r?.email || ''}
                placeholder="name@company.com"
              />
            </Field>
            <p className="hint">
              Use the email on their private Site invitation.
            </p>
            <Field label="Discord username">
              <input
                name="discord"
                defaultValue={r?.discord || ''}
                placeholder="@username"
              />
            </Field>
            <Field label="Discord user ID (optional)">
              <input
                name="discord_id"
                pattern="[0-9]{15,20}"
                defaultValue={r?.discord_id || ''}
              />
            </Field>
          </>
        )}
        <Field label="Status">
          <select name="active" defaultValue={r && !r.active ? 'no' : 'yes'}>
            <option value="yes">Active</option>
            <option value="no">Inactive</option>
          </select>
        </Field>
        <ErrorMsg>{a.err}</ErrorMsg>
        <div className="formfoot">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={a.busy}>
            Save {person ? 'employee' : 'model'}
          </button>
        </div>
      </form>
      {confirm && (
        <div className="confirm">
          <p>Deactivate {r.name}? Historical records will remain available.</p>
          <button onClick={() => setConfirm(null)}>Keep active</button>{' '}
          <button
            className="danger"
            disabled={a.busy}
            onClick={() => a.run(() => save(confirm))}
          >
            Deactivate
          </button>
        </div>
      )}
    </Dialog>
  );
}
