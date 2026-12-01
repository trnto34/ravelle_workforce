import React, { useState, useId } from 'react';
import { money } from './revenue-common.jsx';
import { pretty, Empty } from './shared.jsx';
const colors = [
  '#b891ff',
  '#7a63df',
  '#eb9bc4',
  '#83cbbb',
  '#dbba85',
  '#8ebaf3',
  '#ce9ee2',
  '#a9b57a',
];
const compact = (c) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(c / 100);
export function Trend({ rows, bar = false, title }) {
  const [selected, show] = useState(null),
    uid = useId().replaceAll(':', ''),
    n = rows.length;
  const w = 660,
    h = 182,
    left = 62,
    right = 20,
    top = 18,
    bottom = 32,
    inner = w - left - right,
    chartH = h - top - bottom,
    peak = Math.max(1, ...rows.map((r) => r.cents)),
    x = (i) =>
      left +
      (n === 1 ? inner / 2 : (bar ? (i + 0.5) / n : i / (n - 1)) * inner),
    y = (c) => h - bottom - (c / peak) * chartH;
  const i = selected == null || !n ? null : Math.min(selected, n - 1),
    point = i == null ? null : rows[i],
    points = rows.map((d, i) => x(i) + ',' + y(d.cents)).join(' '),
    date = (s) => pretty(s, { month: 'short', day: 'numeric' });
  function move(e) {
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const t = Math.min(
      1,
      Math.max(0, (((e.clientX - box.left) * w) / box.width - left) / inner),
    );
    show(bar ? Math.min(n - 1, Math.floor(t * n)) : Math.round(t * (n - 1)));
  }
  return (
    <section className="panel rev-chart">
      <h2>{title}</h2>
      <div className="chart-readout" aria-live="polite">
        {point ? (
          <>
            <b>{date(point.date)}</b>
            <span>{money(point.cents)}</span>
          </>
        ) : (
          <small>Hover or focus the chart to inspect values.</small>
        )}
      </div>
      <svg
        viewBox={'0 0 ' + w + ' ' + h}
        role="slider"
        aria-label={title}
        aria-valuemin={1}
        aria-valuemax={n || 1}
        aria-valuenow={(i ?? 0) + 1}
        aria-valuetext={
          point
            ? point.date + ' ' + money(point.cents)
            : 'Use arrow keys to inspect revenue'
        }
        tabIndex="0"
        onFocus={() => show(i ?? 0)}
        onBlur={() => show(null)}
        onPointerMove={move}
        onPointerLeave={() => show(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            show(
              Math.max(
                0,
                Math.min(n - 1, (i ?? 0) + (e.key === 'ArrowRight' ? 1 : -1)),
              ),
            );
          }
        }}
      >
        <defs>
          <linearGradient id={uid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#ac80ff" stopOpacity=".44" />
            <stop offset="100%" stopColor="#9d75ff" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line
              x1={left}
              x2={w - right}
              y1={y(v * peak)}
              y2={y(v * peak)}
              stroke="#42364e"
              strokeDasharray="3 5"
            />
            <text x={left - 9} y={y(v * peak) + 4} textAnchor="end">
              {compact(v * peak)}
            </text>
          </g>
        ))}
        {n > 0 &&
          (bar ? (
            rows.map((d, i) => (
              <rect
                key={d.date}
                x={x(i) - (inner / n) * 0.32}
                y={y(d.cents)}
                width={Math.max(0.5, (inner / n) * 0.64)}
                height={Math.max(0, h - bottom - y(d.cents))}
                fill={i === selected ? '#e8d5ff' : '#a980ed'}
                rx="1"
              >
                <title>{d.date + ' · ' + money(d.cents)}</title>
              </rect>
            ))
          ) : (
            <>
              <polygon
                fill={'url(#' + uid + ')'}
                points={
                  x(0) +
                  ',' +
                  (h - bottom) +
                  ' ' +
                  points +
                  ' ' +
                  x(n - 1) +
                  ',' +
                  (h - bottom)
                }
              />
              <polyline
                fill="none"
                stroke="#c19aff"
                strokeWidth="3"
                points={points}
              />
              {n === 1 && (
                <circle cx={x(0)} cy={y(rows[0].cents)} r="4" fill="#c19aff" />
              )}
            </>
          ))}
        {point && (
          <g>
            <line
              x1={x(i)}
              x2={x(i)}
              y1={top}
              y2={h - bottom}
              stroke="#c5b5d0"
              strokeDasharray="3 3"
            />
            <circle cx={x(i)} cy={y(point.cents)} r="4" fill="#f5eaff" />
          </g>
        )}
        {Array.from(new Set([0, Math.floor((n - 1) / 2), n - 1]))
          .filter((i) => rows[i])
          .map((i) => (
            <text
              key={i}
              x={x(i)}
              y={h - 7}
              textAnchor={
                n === 1
                  ? 'middle'
                  : i === 0
                    ? 'start'
                    : i === n - 1
                      ? 'end'
                      : 'middle'
              }
            >
              {date(rows[i].date)}
            </text>
          ))}
      </svg>
    </section>
  );
}
export function Ranking({ rows, title, onPick }) {
  const max = rows[0]?.cents || 1;
  return (
    <section className="panel rev-chart">
      <h2>{title}</h2>
      {!rows.length ? (
        <Empty title="No shifts in this period" />
      ) : (
        <div className="ranklist">
          {rows.map((r) => (
            <button
              key={r.id}
              onClick={() => onPick(r.id)}
              title={r.name + ' · ' + money(r.cents)}
            >
              <span>{r.name}</span>
              <b>{money(r.cents)}</b>
              <i>
                <em style={{ width: (100 * r.cents) / max + '%' }} />
              </i>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
export function Contribution({ rows, title }) {
  const [active, select] = useState(null),
    positive = rows.filter((r) => r.cents > 0),
    total = positive.reduce((s, r) => s + r.cents, 0),
    parts = positive.slice(0, 6);
  if (positive.length > 6)
    parts.push({
      id: 'other-revenue',
      name: 'Others',
      cents: positive.slice(6).reduce((s, r) => s + r.cents, 0),
    });
  let used = 0;
  const current = parts.find((r) => r.id === active);
  return (
    <section className="panel rev-chart">
      <h2>{title}</h2>
      {!total ? (
        <Empty title="No approved revenue in this period" />
      ) : (
        <div className="rev-donut-wrap">
          <div className="rev-donut">
            <svg viewBox="0 0 100 100" role="img" aria-label={title}>
              {parts.map((r, i) => {
                const pct = (r.cents / total) * 100,
                  offset = used;
                used += pct;
                return (
                  <circle
                    key={r.id}
                    cx="50"
                    cy="50"
                    r="39"
                    pathLength="100"
                    fill="none"
                    stroke={colors[i]}
                    strokeWidth={active === r.id ? 13 : 10}
                    strokeDasharray={pct + ' ' + (100 - pct)}
                    strokeDashoffset={-offset}
                    transform="rotate(-90 50 50)"
                    onPointerEnter={() => select(r.id)}
                    onPointerLeave={() => select(null)}
                  >
                    <title>{r.name + ' · ' + money(r.cents)}</title>
                  </circle>
                );
              })}
            </svg>
            <span>
              {current
                ? Math.round((1000 * current.cents) / total) / 10 + '%'
                : '100%'}
            </span>
          </div>
          <div className="rev-legend">
            {parts.map((r, i) => (
              <button
                key={r.id}
                onClick={() => select(active === r.id ? null : r.id)}
                onFocus={() => select(r.id)}
                onPointerEnter={() => select(r.id)}
                onPointerLeave={() => select(null)}
                onBlur={() => select(null)}
                title={money(r.cents)}
              >
                <i style={{ background: colors[i] }} />
                {r.name}
                <b>
                  {current?.id === r.id
                    ? money(r.cents)
                    : ((100 * r.cents) / total).toFixed(1) + '%'}
                </b>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
