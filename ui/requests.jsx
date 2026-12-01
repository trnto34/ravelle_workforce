import React, { useState } from 'react';
import { Check } from 'lucide-react';
import {
  api,
  Dialog,
  Empty,
  ErrorMsg,
  Field,
  Load,
  PanelHead,
  Employee,
  stamp,
  useAction,
  useRead,
} from './shared.jsx';

const names = {
  pending: 'Awaiting review',
  approved: 'Approved',
  declined: 'Declined',
};
export function RequestBadge({ value }) {
  return (
    <span className={'badge decision-' + value}>
      <i />
      {names[value]}
    </span>
  );
}
function Times({ label, inc, out }) {
  return (
    <div className="timecompare">
      <small>{label}</small>
      <strong>
        {stamp(inc)} <span>–</span> {stamp(out)}
      </strong>
    </div>
  );
}
export function RequestsPage(p) {
  const admin = p.state.me.role === 'admin',
    [filter, setFilter] = useState(admin ? 'pending' : 'all'),
    [chosen, select] = useState(null);
  const { data, error } = useRead('requests?status=' + filter, p.tick);
  return (
    <>
      <section className="panel">
        <PanelHead title={admin ? 'Attendance requests' : 'My requests'}>
          <select
            aria-label="Request status"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {Object.entries({ all: 'All decisions', ...names }).map(
              ([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ),
            )}
          </select>
        </PanelHead>
        <ErrorMsg>{error}</ErrorMsg>
        {!data && !error ? (
          <Load />
        ) : data?.requests.length ? (
          <div className="requestlist">
            {data.requests.map((r) => (
              <button
                className="requestrow"
                key={r.id}
                onClick={() => select(r)}
              >
                <Employee
                  name={r.employee}
                  sub={r.model_name || 'Previous assignment'}
                />
                <span>{r.reason}</span>
                <small>{stamp(r.created)}</small>
                <RequestBadge value={r.status} />
              </button>
            ))}
          </div>
        ) : (
          <Empty
            title={
              filter === 'pending'
                ? 'No requests awaiting review'
                : 'No matching requests'
            }
          >
            {admin
              ? 'Employee correction requests appear here.'
              : 'Open a shift in My attendance to request a time correction.'}
          </Empty>
        )}
      </section>
      {chosen && <Review {...p} request={chosen} close={() => select(null)} />}
    </>
  );
}
function Review({ state, request: r, changed, close }) {
  const a = useAction(),
    [note, setNote] = useState('');
  const stale = r.cancelled || r.current_revision !== r.revision,
    canReview = r.status === 'pending' && state.me.role === 'admin';
  function decide(status) {
    a.run(async () => {
      await api('requests/' + r.id, 'PUT', { status, note });
      await changed(
        status === 'approved'
          ? 'Correction approved and applied'
          : 'Request declined',
      );
      close();
    });
  }
  return (
    <Dialog title="Correction request" close={close}>
      <div className="between">
        <Employee
          name={r.employee}
          sub={r.model_name || 'Previous assignment'}
        />
        <RequestBadge value={r.status} />
      </div>
      <div className="comparegrid">
        <Times
          label="Recorded at submission"
          inc={r.original_in}
          out={r.original_out}
        />
        <Times
          label="Requested times"
          inc={r.proposed_in}
          out={r.proposed_out}
        />
      </div>
      <small>Employee’s reason</small>
      <p className="reason">{r.reason}</p>
      <small>Submitted {stamp(r.created)}</small>
      {r.reviewed && (
        <div className="decisionnote">
          <b>{names[r.status]}</b>
          <small>
            {stamp(r.reviewed)} · {r.reviewer}
          </small>
          {r.note && <p>{r.note}</p>}
        </div>
      )}
      {canReview && (
        <>
          <Field label="Note for employee (optional)">
            <textarea
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          {stale && (
            <p className="hint">
              The record has changed since this request. You can decline it and
              ask for a new request.
            </p>
          )}
          <ErrorMsg>{a.err}</ErrorMsg>
          <div className="formfoot">
            <button
              disabled={a.busy}
              className="danger"
              onClick={() => decide('declined')}
            >
              Decline
            </button>
            <button
              className="primary"
              disabled={a.busy || stale}
              onClick={() => decide('approved')}
            >
              <Check size={16} /> Approve times
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
