import React, { useEffect, useRef } from 'react';
import { FlaskConical, LogOut, X } from 'lucide-react';
import { Avatar, Brand } from './shared.jsx';

export function Navigation({ items, name, me, pending, nav, mobile, close }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!mobile) return;
    const previouslyFocused = document.activeElement;
    const buttons = () =>
      [...ref.current.querySelectorAll('button,a[href]')].filter(
        (el) => el.getClientRects().length,
      );
    (
      ref.current.querySelector('[aria-current="page"]') || buttons()[0]
    )?.focus();
    function key(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      const els = buttons(),
        first = els[0],
        last = els.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener('keydown', key);
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = old;
      previouslyFocused?.focus();
    };
  }, [mobile, close]);
  const employee = me.role === 'employee',
    account = employee ? me.name : 'Administrator';
  const group = employee
    ? { 'My workspace': 'Workspace', 'My Revenue': 'Finance' }
    : {
        Overview: 'Workspace',
        Employees: 'Management',
        'Revenue Analytics': 'Finance',
        Settings: 'Preferences',
      };
  return (
    <aside
      id="workspace-navigation"
      ref={ref}
      role={mobile ? 'dialog' : undefined}
      aria-modal={mobile || undefined}
      aria-label="Workspace navigation"
      className={'sidebar ' + (mobile ? 'open' : '')}
    >
      <div className="brandrow">
        <Brand />
        <button
          className="icon drawer-close"
          onClick={close}
          aria-label="Close navigation"
        >
          <X size={18} />
        </button>
      </div>
      <nav aria-label="Workspace">
        {items.map(([v, I]) => (
          <React.Fragment key={v}>
            {group[v] && (
              <div className="nav-group">
                <span>{group[v]}</span>
              </div>
            )}
            <button
              aria-label={v}
              aria-current={v === name ? 'page' : undefined}
              className={v === name ? 'chosen' : ''}
              title={v}
              onClick={() => nav(v)}
            >
              <I size={18} strokeWidth={1.65} />
              <span className="navlabel">{v}</span>
              {['Requests', 'My requests'].includes(v) && pending > 0 && (
                <span className="navcount">{pending}</span>
              )}
            </button>
          </React.Fragment>
        ))}
      </nav>
      <div className="sidebottom">
        {me.manageAccounts && <a className="rolelink" href="/account/approvals">Account approvals</a>}
        {me.owner && (employee || me.demoAccess) && (
          <a
            className="rolelink"
            href={employee ? '/' : '/employee'}
            title={employee ? 'Administrator workspace' : 'Test employee login'}
          >
            <FlaskConical size={16} />
            <span>
              {employee ? 'Administrator workspace' : 'Test employee login'}
            </span>
          </a>
        )}
        <div className="account">
          <Avatar name={account} />
          <div className="account-text">
            <strong>{account}</strong>
            <small>{employee ? 'Employee account' : me.owner ? 'Workspace owner' : 'Administrator'}</small>
          </div>
          <a
            className="icon logout"
            href="/signout-with-chatgpt?return_to=/"
            target="_top"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={16} />
          </a>
        </div>
      </div>
    </aside>
  );
}
