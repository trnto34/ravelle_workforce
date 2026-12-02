import React, { useState, useRef } from 'react';
import { Camera, FileImage, Plus, Wallet, ClipboardCheck } from 'lucide-react';
import {
  api,
  Dialog,
  Field,
  PanelHead,
  ErrorMsg,
  Empty,
  Load,
  stamp,
  Employee,
  useRead,
  useAction,
} from './shared.jsx';
import { money, Status, Evidence, Filters } from './revenue-common.jsx';
async function readImage(file) {
  if (
    !file ||
    !['image/png', 'image/jpeg'].includes(file.type) ||
    file.size > 4194304
  )
    throw Error('Choose a PNG or JPEG screenshot of up to 4 MiB.');
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () =>
      resolve({
        type: file.type,
        data: r.result.split(',')[1],
        preview: r.result,
      });
    r.onerror = () => reject(Error('The screenshot could not be read.'));
    r.readAsDataURL(file);
  });
}
function Entry({ row, shifts, changed, close }) {
  const [shift, setShift] = useState(row?.shift || shifts[0]?.id || ''),
    [image, setImage] = useState(null),
    [retained, retain] = useState(!!row),
    [fileError, setError] = useState(''),
    [reading, setReading] = useState(false),
    serial = useRef(0),
    file = useRef(null),
    a = useAction(),
    [view, setView] = useState(false);
  const [dragging, setDragging] = useState(false);
  const model =
    row?.model_name || shifts.find((s) => s.id === shift)?.model_name;
  async function choose(f) {
    const seq = ++serial.current;
    setError('');
    setReading(true);
    try {
      const img = await readImage(f);
      if (seq === serial.current) setImage(img);
    } catch (e) {
      if (seq === serial.current) setError(e.message);
    } finally {
      if (seq === serial.current) setReading(false);
    }
  }
  const submit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget));
    a.run(async () => {
      if (!image && !retained)
        throw Error('Attach a screenshot before submitting.');
      await api('revenue' + (row ? '/' + row.id : ''), row ? 'PUT' : 'POST', {
        shift,
        revision: row?.revision,
        amount: v.amount,
        description: v.description,
        ...(image
          ? { screenshot: { type: image.type, data: image.data } }
          : {}),
      });
      await changed('Revenue submitted for approval');
      close();
    });
  };
  return (
    <Dialog
      title={row ? 'Edit revenue submission' : 'Submit shift revenue'}
      close={close}
    >
      <form onSubmit={submit}>
        <Field label="Shift">
          {row ? (
            <input readOnly value={stamp(row.shift_start)} />
          ) : (
            <select
              required
              value={shift}
              onChange={(e) => setShift(e.target.value)}
            >
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {stamp(s.start)} · {s.model_name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="formgrid">
          <Field label="Assigned model">
            <input readOnly value={model || ''} />
          </Field>
          <Field label="Revenue (USD)">
            <input
              type="number"
              required
              name="amount"
              min="0"
              max="999999999.99"
              step=".01"
              inputMode="decimal"
              placeholder="0.00"
              defaultValue={row ? (row.cents / 100).toFixed(2) : ''}
            />
          </Field>
        </div>
        <Field label="Notes (optional)">
          <textarea
            name="description"
            maxLength={1400}
            defaultValue={row?.description}
          />
        </Field>
        <div
          className={'rev-upload' + (dragging ? ' dragging' : '')}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (
              !(e.relatedTarget instanceof Node) ||
              !e.currentTarget.contains(e.relatedTarget)
            )
              setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length === 1)
              choose(e.dataTransfer.files[0]);
            else setError('Choose one screenshot for this shift.');
          }}
        >
          <Camera size={20} />
          <strong>Drop your screenshot here</strong>
          <small>PNG or JPEG · up to 4 MiB</small>
          <input
            ref={file}
            type="file"
            aria-label="Screenshot evidence"
            accept="image/png,image/jpeg,.jpg,.jpeg,.png"
            onChange={(e) => {
              if (e.target.files[0]) choose(e.target.files[0]);
              e.target.value = '';
            }}
          />
          {image ? (
            <img src={image.preview} alt="Screenshot preview" />
          ) : (
            retained && (
              <button type="button" onClick={() => setView(true)}>
                Preview current screenshot
              </button>
            )
          )}
          <div>
            <button type="button" onClick={() => file.current.click()}>
              {image || retained ? 'Replace screenshot' : 'Choose screenshot'}
            </button>
            {(image || retained) && (
              <button
                type="button"
                onClick={() => {
                  ++serial.current;
                  setReading(false);
                  setImage(null);
                  retain(false);
                }}
              >
                Remove
              </button>
            )}
          </div>
        </div>
        <ErrorMsg>{fileError || a.err}</ErrorMsg>
        <div className="formfoot">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={a.busy || reading || !shift || (!image && !retained)}
          >
            {reading
              ? 'Reading screenshot…'
              : a.busy
                ? 'Submitting…'
                : 'Submit for approval'}
          </button>
        </div>
      </form>
      {view && <Evidence row={row} close={() => setView(false)} />}
    </Dialog>
  );
}
function Review({ row: r, initialAction, close, changed, tick }) {
  const audit = useRead('revenue/' + r.id + '/audit', tick),
    a = useAction(),
    [shot, setShot] = useState(false),
    [action, setAction] = useState(
      initialAction || (r.status === 'pending' ? 'approve' : 'note'),
    );
  const save = (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    a.run(async () => {
      await api('revenue/' + r.id, 'PUT', {
        ...form,
        revision: r.revision,
        action,
      });
      await changed(
        action === 'reject'
          ? 'Revenue denied'
          : action === 'approve'
            ? 'Revenue approved'
            : 'Revenue review saved',
      );
      close();
    });
  };
  return (
    <Dialog title="Review revenue submission" close={close}>
      <div className="between">
        <Employee name={r.employee} sub={r.model_name} />
        <Status value={r.status} />
      </div>
      <div className="rev-sum">
        <strong>{money(r.cents)}</strong>
        <small>
          Shift {stamp(r.shift_start)} · Submitted {stamp(r.created)}
        </small>
      </div>
      {r.description && <p>{r.description}</p>}
      {r.reason && <p>Rejection reason · {r.reason}</p>}
      <button onClick={() => setShot(true)}>
        <FileImage size={16} /> Open screenshot
      </button>
      <form onSubmit={save}>
        <fieldset className="revenue-review-actions" disabled={a.busy}>
          <legend>Review action</legend>
          {Object.entries({
            ...(r.status === 'pending'
              ? { approve: 'Approve', reject: 'Deny' }
              : { reopen: 'Reopen for employee edits' }),
            correct: 'Correct amount',
            note: 'Add internal note',
          }).map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={key === 'reject' ? 'danger' : ''}
              aria-pressed={action === key}
              onClick={() => setAction(key)}
            >
              {label}
            </button>
          ))}
        </fieldset>
        {['approve', 'correct', 'reject'].includes(action) && (
          <Field label="Revenue amount (USD)">
            <input
              name="amount"
              type="number"
              min="0"
              max="999999999.99"
              step=".01"
              required
              defaultValue={(r.cents / 100).toFixed(2)}
            />
          </Field>
        )}
        {action === 'reject' && (
          <Field label="Reason for denial (shared with employee)">
            <textarea required name="reason" maxLength={1400} />
          </Field>
        )}
        <Field label="Internal note">
          <textarea name="note" required={action === 'note'} maxLength={1400} />
        </Field>
        <ErrorMsg>{a.err}</ErrorMsg>
        <div className="formfoot">
          <button
            className={action === 'reject' ? 'danger' : 'primary'}
            disabled={a.busy}
          >
            {action === 'reject'
              ? 'Confirm denial'
              : action === 'approve'
                ? 'Confirm approval'
                : 'Save review'}
          </button>
        </div>
      </form>
      <h3>Audit history</h3>
      <ErrorMsg>{audit.error}</ErrorMsg>
      {audit.data?.events.map((e, i) => (
        <div className="timeline" key={i}>
          <i />
          <div>
            <strong>
              {
                {
                  approve: 'Approved',
                  reject: 'Rejected',
                  correct: 'Amount corrected',
                  reopen: 'Reopened',
                  note: 'Internal note',
                  submitted: 'Submitted',
                  resubmitted: 'Resubmitted',
                }[e.action]
              }
            </strong>
            <small>
              {stamp(e.at)} · {e.actor}
            </small>
            <p>
              {e.before && e.before.cents !== e.after.cents
                ? money(e.before.cents) + ' → '
                : ''}
              {money(e.after.cents)} · {e.after.status}
            </p>
            {e.before && e.before.status !== e.after.status && (
              <p>
                Status changed from {e.before.status} to {e.after.status}.
              </p>
            )}
            {e.before && e.before.attachment !== e.after.attachment && (
              <p>Screenshot replaced.</p>
            )}
            {e.before && e.before.description !== e.after.description && (
              <p>Employee notes updated · {e.after.description || 'Cleared'}</p>
            )}
            {e.after.reason && <p>{e.after.reason}</p>}
            {e.note && <p>{e.note}</p>}
          </div>
        </div>
      ))}
      {shot && <Evidence row={r} close={() => setShot(false)} />}
    </Dialog>
  );
}
export function RevenueLedger(p) {
  const admin = p.state.me.role === 'admin',
    [page,setPage]=useState(0),
    [f, setFilters] = useState({
      from: '',
      to: '',
      person: '',
      model: '',
      status: 'all',
    }),
    [entry, edit] = useState(null),
    [review, setReview] = useState(null),
    [shot, show] = useState(null);
  const params = new URLSearchParams(Object.entries(f).filter(([, v]) => v)),
    { data, error } = useRead('revenue?page='+page+'&' + params, p.tick, {
      liveRevenue: true,
    });
  return (
    <>
      {admin && (
        <section className="panel rev-controls">
          <Filters state={p.state} f={f} set={next=>{setFilters(next);setPage(0)}} />
        </section>
      )}
      <section className="panel">
        <PanelHead
          title={admin ? 'Submission register' : 'My submissions'}
          icon={admin ? ClipboardCheck : Wallet}
        >
          {!admin && (
            <button
              className="primary"
              disabled={!data?.shifts?.length}
              onClick={() => edit({})}
            >
              <Plus size={16} /> Submit revenue
            </button>
          )}
        </PanelHead>
        <ErrorMsg>{error}</ErrorMsg>
        {!data && !error ? (
          <Load />
        ) : data && !data.rows.length ? (
          <Empty
            title={
              admin ? 'No submissions in this view' : 'No revenue submitted yet'
            }
          >
            {admin
              ? 'Submitted shift revenue will appear here.'
              : data.shifts.length
                ? 'Choose Submit revenue to report a shift.'
                : 'Clock in to an assigned shift to submit its revenue.'}
          </Empty>
        ) : (
          data && (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {admin && <th>Employee</th>}
                    <th>Model</th>
                    <th>Shift date</th>
                    <th>Revenue (USD)</th>
                    <th>Submitted</th>
                    <th>Status</th>
                    <th>Evidence</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <React.Fragment key={r.id}>
                      <tr>
                        {admin && (
                          <td>
                            <Employee name={r.employee} sample={r.sample} />
                          </td>
                        )}
                        <td>{r.model_name}</td>
                        <td>{stamp(r.shift_start)}</td>
                        <td className="numeric">{money(r.cents)}</td>
                        <td>{stamp(r.created)}</td>
                        <td>
                          <Status value={r.status} />
                        </td>
                        <td>
                          <button
                            className="icon"
                            aria-label={
                              'Preview screenshot for ' + r.model_name
                            }
                            onClick={() => show(r)}
                          >
                            <FileImage size={16} />
                          </button>
                        </td>
                        <td>
                          {admin ? (
                            <div className="actions revenue-row-actions">
                              {r.status === 'pending' && (
                                <>
                                  <button
                                    className="primary"
                                    onClick={() =>
                                      setReview({
                                        row: r,
                                        initialAction: 'approve',
                                      })
                                    }
                                  >
                                    Approve
                                  </button>
                                  <button
                                    className="danger"
                                    onClick={() =>
                                      setReview({
                                        row: r,
                                        initialAction: 'reject',
                                      })
                                    }
                                  >
                                    Deny
                                  </button>
                                </>
                              )}
                              <button onClick={() => setReview({ row: r })}>
                                Review
                              </button>
                            </div>
                          ) : r.status !== 'approved' ? (
                            <button onClick={() => edit({ row: r })}>
                              Edit
                            </button>
                          ) : (
                            <small>Approved</small>
                          )}
                        </td>
                      </tr>
                      {!admin && r.reason && (
                        <tr>
                          <td colSpan="7">Rejection reason · {r.reason}</td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>
      {(page>0||data?.hasMore)&&<div className="tablepager"><button disabled={page===0} onClick={()=>setPage(page-1)}>Previous page</button><span>Page {page+1}</span><button disabled={!data?.hasMore} onClick={()=>setPage(page+1)}>Next page</button></div>}
      {entry && (
        <Entry
          {...p}
          row={entry.row}
          shifts={data.shifts}
          close={() => edit(null)}
        />
      )}{' '}
      {review && <Review {...p} {...review} close={() => setReview(null)} />}{' '}
      {shot && <Evidence row={shot} close={() => show(null)} />}
    </>
  );
}
