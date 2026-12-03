import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  LayoutDashboard,
  Wallet,
  ReceiptText,
  CalendarDays,
  Clock3,
  CircleAlert,
  UsersRound,
  Layers3,
  ChartNoAxesColumn,
  Settings2,
  ChevronRight,
  Menu,
  Plus,
  RefreshCw,
  PanelLeftClose,
  PanelLeftOpen,
  FlaskConical,
  Check,
  BookOpen,
  History,
  LockKeyhole,
} from 'lucide-react';
import { api, Avatar, Brand, Load, ErrorMsg, tm, pretty } from './shared.jsx';
import { Schedule, Records, Directory, Settings } from './pages.jsx';
import { ShiftForm, RecordDetails } from './forms.jsx';
import { Overview } from './overview.jsx';
import { PersonalHome, PersonalRecords } from './personal.jsx';
import { RequestsPage } from './requests.jsx';
import { Navigation } from './navigation.jsx';
import { RevenueLedger } from './revenue-ledger.jsx';
import { RevenueAnalytics } from './revenue-analytics.jsx';
const personalMenu = [
  ['My workspace', LayoutDashboard],
  ['My schedule', CalendarDays],
  ['My attendance', History],
  ['My requests', BookOpen],
  ['My Revenue', Wallet],
];
const menu = [
  ['Overview', LayoutDashboard],
  ['Schedule', CalendarDays],
  ['Attendance', Clock3],
  ['Employees', UsersRound],
  ['Models', Layers3],
  ['Requests', BookOpen],
  ['Revenue Analytics', ChartNoAxesColumn],
  ['Revenue Submissions', ReceiptText],
  ['Settings', Settings2],
];
const copy = {
  'Revenue Analytics':
    'Track approved revenue across employees, models and shifts.',
  'Revenue Submissions': 'Review shift revenue and its supporting evidence.',
  'My Revenue':
    'Report shift revenue and follow each submission through review.',
  Requests: 'Review employee requests and apply approved clock times.',
  'My schedule': 'Browse your assigned shifts by week.',
  'My attendance': 'Review your recorded hours or request a correction.',
  'My requests': 'Track the status of your attendance corrections.',
  Overview: 'A live view of your team’s shifts and attendance.',
  Schedule: 'Plan employee shifts and assign a model to each one.',
  Attendance: 'Review clock times, shift outcomes and corrections.',
  Employees: 'Manage employee profiles and sign-in access.',
  Models: 'Manage the social media models your team works with.',
  Settings: 'Set the timing rules used across your workspace.',
};
function App() {
  const [state, setState] = useState(null),
    [tick, bump] = useState(0),
    [err, error] = useState(''),
    [status, setStatus] = useState(0),
    [page, show] = useState('Overview'),
    [mobile, openMenu] = useState(false),
    [editor, edit] = useState(false),
    [toast, notify] = useState(''),
    [sync, syncing] = useState(false);
  const [compact, setCompact] = useState(() => {
    try {
      return localStorage.getItem('ravelle:compact') === 'true';
    } catch {
      return false;
    }
  });
  const closeDrawer = useCallback(() => openMenu(false), []);
  useEffect(() => {
    try {
      localStorage.setItem('ravelle:compact', String(compact));
    } catch {}
  }, [compact]);
  useEffect(() => {
    const viewport = window.matchMedia?.('(min-width: 741px)');
    const resize = () => {
      if (viewport.matches) openMenu(false);
    };
    viewport?.addEventListener('change', resize);
    return () => viewport?.removeEventListener('change', resize);
  }, []);
  const lastDenial = useRef(0);
  const load = useCallback(async () => {
    const generation = lastDenial.current;
    try {
      const d = await api('state');
      if (generation !== lastDenial.current) return;
      setState(d);
      error('');
      setStatus(0);
      bump((v) => v + 1);
    } catch (e) {
      const denied = e.status === 401 || e.status === 403;
      if (denied) {
        lastDenial.current++;
        setState(null);
      }
      if (denied || generation === lastDenial.current) {
        error(e.message);
        setStatus(e.status || 500);
      }
      throw e;
    }
  }, []);
  useEffect(() => {
    const go = () => {
      const hash = location.hash.slice(1).toLowerCase();
      let item;
      try {
        item = decodeURIComponent(hash);
      } catch {
        item = 'overview';
      }
      if (item === 'reports') item = 'revenue analytics';
      show(
        [...menu, ...personalMenu].find(
          ([v]) => v.toLowerCase() === item,
        )?.[0] || 'Overview',
      );
      openMenu(false);
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
  }, []);
  useEffect(() => {
    // load records failures in the UI. Polling continues after a transient error.
    const update = () => { void load().catch(() => {}); };
    update();
    const i = setInterval(update, 15000);
    return () => clearInterval(i);
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => notify(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const report = (e) => notify({ message: e.detail, error: true });
    window.addEventListener('ravelle:error', report);
    return () => window.removeEventListener('ravelle:error', report);
  }, []);
  const nav = (v) => {
      location.hash = v.toLowerCase();
      show(v);
      openMenu(false);
    },
    changed = async (msg) => {
      await load();
      if (msg) notify({ message: msg });
    };
  if (!state)
    return (
      <main className="gate">
        <Brand />
        {err ? (
          <div className="gatebox">
            <LockKeyhole size={27} />
            <h1>
              {[401, 403].includes(status)
                ? 'Private workspace'
                : 'Connection interrupted'}
            </h1>
            <p>{err}</p>
            {[401, 403].includes(status) ? (
              <a
                className="primary btn"
                href={
                  '/signin-with-chatgpt?return_to=' +
                  encodeURIComponent(location.pathname)
                }
                target="_top"
              >
                Sign in with ChatGPT
              </a>
            ) : (
              <button onClick={() => load().catch((e) => error(e.message))}>
                Try again
              </button>
            )}
          </div>
        ) : (
          <Load />
        )}
      </main>
    );
  const emp = state.me.role === 'employee',
    p = { state, tick, changed, nav };
  const items = emp ? personalMenu : menu;
  const name = items.some(([v]) => v === page) ? page : items[0][0];
  p.page = name;
  const hour = Number(tm(state.now).slice(0, 2));
  const salutation =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const greeting =
    salutation +
    ', ' +
    (emp ? state.me.name.split(' ')[0] : state.me.name) +
    '.';
  return (
    <div className={'shell' + (compact ? ' compact' : '')}>
      <a
        className="skip-content"
        href="#workspace-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('workspace-content')?.focus();
        }}
      >
        Skip to content
      </a>
      <Navigation
        {...{ items, name, mobile, nav }}
        me={state.me}
        pending={state.pending}
        close={closeDrawer}
      />
      {mobile && (
        <button
          className="scrim"
          aria-label="Close menu"
          onClick={() => openMenu(false)}
        />
      )}
      <div className="main" inert={mobile || undefined}>
        <header className="top">
          <button
            className="icon menubtn"
            aria-label="Open menu"
            aria-controls="workspace-navigation"
            aria-expanded={mobile}
            onClick={() => openMenu(true)}
          >
            <Menu size={19} />
          </button>
          <button
            className="icon rail-toggle"
            aria-controls="workspace-navigation"
            aria-expanded={!compact}
            aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCompact((v) => !v)}
          >
            {compact ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
          <span>Workspace</span>
          <ChevronRight size={13} />
          <b>{name}</b>
          <div className="topright">
            <span className="tz">
              <Clock3 size={14} /> Sarajevo
            </span>
            <i />
            <span className="usericon">
              <Avatar name={emp ? state.me.name : 'Administrator'} />
            </span>
          </div>
        </header>
        <main id="workspace-content" tabIndex="-1" className="content">
          <div
            className={
              name === 'Overview' ? 'pagehead overview-hero' : 'pagehead'
            }
          >
            <div>
              <div className="dateline">
                <CalendarDays size={14} />
                {pretty(state.today, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </div>
              <h1>
                {name === 'Overview'
                  ? 'Workforce overview'
                  : name === 'Models'
                    ? 'Social media models'
                    : name}
              </h1>
              <p>
                {name === 'Overview'
                  ? greeting + ' Here’s your team’s shift activity.'
                  : name === 'My workspace'
                    ? greeting + ' Here are your shifts and attendance.'
                    : copy[name]}
              </p>
            </div>
            {!emp && name === 'Overview' && (
              <button className="primary" onClick={() => edit(true)}>
                <Plus size={17} /> Create shift
              </button>
            )}
          </div>
          <ErrorMsg>{err}</ErrorMsg>
          {emp && state.me.owner && (
            <div className="samplenote">
              <FlaskConical size={15} /> Sample employee account · Clock actions
              update Lena’s sample records.
            </div>
          )}
          <div className="page" key={name}>
            {name === 'Revenue Analytics' ? (
              <RevenueAnalytics {...p} />
            ) : ['Revenue Submissions', 'My Revenue'].includes(name) ? (
              <RevenueLedger {...p} />
            ) : ['Requests', 'My requests'].includes(name) ? (
              <RequestsPage {...p} />
            ) : emp ? (
              name === 'My workspace' ? (
                <PersonalHome {...p} />
              ) : (
                <PersonalRecords {...p} />
              )
            ) : name === 'Overview' ? (
              <Overview {...p} />
            ) : name === 'Schedule' ? (
              <Schedule {...p} />
            ) : name === 'Attendance' ? (
              <Records {...p} />
            ) : name === 'Settings' ? (
              <Settings {...p} />
            ) : (
              <Directory
                {...p}
                kind={page === 'Employees' ? 'people' : 'models'}
              />
            )}
          </div>
          <footer>
            <span>
              {(emp ? state.rows : state.people).some((r) => r.sample) ? (
                <>
                  <FlaskConical size={13} /> Includes sample data
                </>
              ) : null}
            </span>
            <button
              className="plain"
              disabled={sync}
              onClick={async () => {
                syncing(true);
                try {
                  await load();
                } catch (e) {
                  error(e.message);
                } finally {
                  syncing(false);
                }
              }}
            >
              <RefreshCw size={13} className={sync ? 'spin' : ''} />
              Updated {tm(state.now)}
            </button>
          </footer>
        </main>
      </div>
      {editor && (
        <ShiftForm
          {...p}
          entry={{ date: state.today }}
          close={() => edit(false)}
        />
      )}{' '}
      {toast && (
        <div
          className={toast.error ? 'toast toast-error' : 'toast'}
          role="status"
        >
          {toast.error ? <CircleAlert size={16} /> : <Check size={16} />}
          {toast.message}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
