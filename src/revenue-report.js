import { Temporal } from '@js-temporal/polyfill';
import { all, one, bounds, fail } from './db.js';
import { localDate, localTime, addDay } from './time.js';
const plain = (s) => Temporal.PlainDate.from(s);
const week = (s) => addDay(s, 1 - plain(s).dayOfWeek);
const month = (s) => s.slice(0, 7) + '-01';
function blank() {
  return {
    cents: 0,
    worked: 0,
    completed: 0,
    count: 0,
    approved: 0,
    pendingCount: 0,
    pending: 0,
    rejected: 0,
    average: 0,
  };
}
function addEntry(group, r, include) {
  if (r.clock_in != null) group.worked++;
  if (r.clock_out != null) group.completed++;
  if (!include || !r.submission) return;
  group.count++;
  if (r.status === 'approved') {
    group.cents += r.cents;
    group.approved++;
  }
  if (r.status === 'pending') {
    group.pending += r.cents;
    group.pendingCount++;
  }
  if (r.status === 'rejected') group.rejected += r.cents;
}
function finish(g) {
  return { ...g, average: g.worked ? Math.round(g.cents / g.worked) : 0 };
}
const delta = (n, b) => (b > 0 ? Math.round(((n - b) * 1000) / b) / 10 : null);
function rangeBefore(from, to, period) {
  const a = plain(from),
    z = plain(to);
  if (
    period === 'monthly' &&
    from === month(from) &&
    to === z.with({ day: z.daysInMonth }).toString()
  )
    return [a.subtract({ months: 1 }).toString(), addDay(from, -1)];
  const n = a.until(z).days + 1;
  return [addDay(from, -n), addDay(from, -1)];
}
export async function revenueReport(db, q, now) {
  const today = localDate(now),
    from = q.get('from') || month(today),
    to = q.get('to') || today,
    status = q.get('status') || 'all',
    period = q.get('period') || 'custom';
  const range = bounds(from, to),
    [priorFrom, priorEnd] = rangeBefore(from, to, period);
  const elapsedEnd =
    from <= today && today < to
      ? addDay(priorFrom, plain(from).until(plain(today)).days)
      : priorEnd;
  const priorTo = elapsedEnd < priorEnd ? elapsedEnd : priorEnd;
  const previousStop = localTime(addDay(priorTo, 1), '00:00');
  if (!['all', 'pending', 'approved', 'rejected'].includes(status))
    fail(422, 'Choose a valid approval status.');
  const conditions = [
      's.cancelled=0',
      '(r.id IS NOT NULL OR (s.sample=0 AND p.sample=0))',
      '(s.clock_in IS NOT NULL OR r.id IS NOT NULL)',
    ],
    params = [];
  for (const [name, column] of [
    ['person', 's.person'],
    ['model', 's.model'],
  ])
    if (q.get(name)) {
      conditions.push(column + '=?');
      params.push(q.get(name));
    }
  const joins =
    ' FROM shifts s JOIN people p ON p.id=s.person JOIN models m ON m.id=s.model LEFT JOIN revenue_submissions r ON r.shift=s.id WHERE ' +
    conditions.join(' AND ');
  const lo = localTime(priorFrom, '00:00');
  const rows = await all(
    db,
    'SELECT s.id,s.person,s.model,s.start,s.clock_in,s.clock_out,p.name AS employee,m.name AS model_name,r.id AS submission,r.cents,r.status' +
      joins +
      ' AND s.start>=? AND s.start<? ORDER BY s.start,s.id',
    ...params,
    lo,
    range.to,
  );
  const totals = blank(),
    previous = blank(),
    people = new Map(),
    models = new Map(),
    days = new Map(),
    weeks = new Map(),
    months = new Map(),
    shifts = [];
  const group = (map, key, identity) => {
    if (!map.has(key)) map.set(key, { ...identity, ...blank() });
    return map.get(key);
  };
  for (let d = from; d <= to; d = addDay(d, 1)) {
    group(days, d, { date: d });
    group(weeks, week(d), { date: week(d) });
    group(months, month(d), { date: month(d) });
  }
  for (const r of rows) {
    const included = status === 'all' || r.status === status;
    if (r.start < range.from) {
      if (r.start < previousStop) addEntry(previous, r, included);
      continue;
    }
    const date = localDate(r.start);
    for (const g of [
      totals,
      days.get(date),
      weeks.get(week(date)),
      months.get(month(date)),
      group(people, r.person, { id: r.person, name: r.employee }),
      group(models, r.model, { id: r.model, name: r.model_name }),
    ])
      addEntry(g, r, included);
    if (included)
      shifts.push({
        ...r,
        date,
        cents: r.cents ?? 0,
        official: r.status === 'approved' ? r.cents : 0,
      });
  }
  const approvedScope = status === 'all' || status === 'approved';
  const currentWeek = week(today),
    currentMonth = month(today),
    yesterday = addDay(today, -1),
    previousMonth = plain(today).subtract({ months: 1 }).toString();
  const windows = {
    all: null,
    today: [today, today],
    lastDay: [yesterday, yesterday],
    week: [currentWeek, today],
    lastWeek: [addDay(currentWeek, -7), addDay(today, -7)],
    month: [currentMonth, today],
    lastMonth: [month(previousMonth), previousMonth],
  };
  const columns = [],
    args = [];
  for (const [key, dates] of Object.entries(windows)) {
    let condition = "r.status='approved'";
    if (dates) {
      condition += ' AND s.start>=? AND s.start<?';
      args.push(
        localTime(dates[0], '00:00'),
        localTime(addDay(dates[1], 1), '00:00'),
      );
    }
    columns.push(
      'SUM(CASE WHEN ' +
        condition +
        ' THEN r.cents ELSE 0 END) AS ' +
        key +
        'Cents',
    );
  }
  const sums = await one(
    db,
    "SELECT MIN(CASE WHEN r.status='approved' THEN s.start END) AS firstApproved, COUNT(CASE WHEN r.status='pending' THEN 1 END) AS pendingCount, SUM(CASE WHEN r.status='pending' THEN r.cents ELSE 0 END) AS pendingCents," +
      columns.join(',') +
      joins,
    ...args,
    ...params,
  );
  const val = (k) => (approvedScope ? sums[k + 'Cents'] || 0 : 0);
  const comparison = (current, baseline) =>
    sums.firstApproved != null &&
    localDate(sums.firstApproved) <= windows[baseline][0] &&
    val(current) > 0
      ? delta(val(current), val(baseline))
      : null;
  const kpis = {
    total: val('all'),
    today: val('today'),
    week: val('week'),
    month: val('month'),
    pending: sums.pendingCents || 0,
    pendingCount: sums.pendingCount,
    count: totals.count,
    changes: {
      today: comparison('today', 'lastDay'),
      week: comparison('week', 'lastWeek'),
      month: comparison('month', 'lastMonth'),
    },
  };
  const values = (m) => Array.from(m.values(), finish),
    rank = (m) =>
      values(m).sort(
        (a, b) => b.cents - a.cents || a.name.localeCompare(b.name),
      );
  return {
    from,
    to,
    status,
    period,
    totals: finish(totals),
    previous: { from: priorFrom, to: priorTo, ...finish(previous) },
    change:
      totals.approved &&
      sums.firstApproved != null &&
      localDate(sums.firstApproved) <= priorFrom
        ? delta(totals.cents, previous.cents)
        : null,
    people: rank(people),
    models: rank(models),
    days: values(days),
    weeks: values(weeks),
    months: values(months),
    shifts,
    kpis,
  };
}
