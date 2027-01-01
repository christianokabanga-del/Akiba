import { useState } from 'react';
import type { CategorySlice, TrendPoint } from '../types';
import { money, monthLabel } from '../utils';

export function TrendChart({ data, currency = 'KES' }: { data: TrendPoint[]; currency?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <div className="empty-inline">No trend data yet</div>;
  const w = 640, h = 210, padL = 12, padR = 12, padT = 18, padB = 30;
  const max = Math.max(1, ...data.flatMap((d) => [d.incomeCents, d.expenseCents]));
  const groupW = (w - padL - padR) / data.length;
  const barW = Math.min(22, groupW * 0.3);
  const chartH = h - padT - padB;

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg" role="img" aria-label="Monthly income and expense trend">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={padL} x2={w - padR} y1={padT + chartH * (1 - f)} y2={padT + chartH * (1 - f)} className="grid-line" />
        ))}
        <line x1={padL} x2={w - padR} y1={padT + chartH} y2={padT + chartH} className="axis-line" />
        {data.map((d, i) => {
          const cx = padL + groupW * i + groupW / 2;
          const inH = (d.incomeCents / max) * chartH;
          const exH = (d.expenseCents / max) * chartH;
          const active = hover === i;
          return (
            <g key={d.period} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className="chart-group">
              <rect x={padL + groupW * i} y={0} width={groupW} height={h} fill="transparent" />
              <rect x={cx - barW - 3} y={padT + chartH - inH} width={barW} height={Math.max(2, inH)} rx={4} className="bar-income" opacity={hover === null || active ? 1 : 0.55} />
              <rect x={cx + 3} y={padT + chartH - exH} width={barW} height={Math.max(2, exH)} rx={4} className="bar-expense" opacity={hover === null || active ? 1 : 0.55} />
              <text x={cx} y={h - 8} textAnchor="middle" className="chart-label">{monthLabel(d.period)}</text>
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">
        <span><i className="dot dot-income" /> Income</span>
        <span><i className="dot dot-expense" /> Expenses</span>
        {hover !== null && (
          <span className="chart-hover-readout">
            {monthLabel(data[hover].period)} · In {money(data[hover].incomeCents, currency, true)} · Out {money(data[hover].expenseCents, currency, true)}
          </span>
        )}
      </div>
    </div>
  );
}

export function BalanceAreaChart({ points, currency = 'KES' }: { points: Array<{ date: string; balanceCents: number }>; currency?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <div className="empty-inline">Not enough balance history yet</div>;
  const w = 640, h = 180, pad = 14;
  const values = points.map((p) => p.balanceCents);
  const min = Math.min(...values, 0), max = Math.max(...values, 1);
  const span = Math.max(1, max - min);
  const x = (i: number) => pad + (i / (points.length - 1)) * (w - pad * 2);
  const y = (v: number) => pad + (h - pad * 2) * (1 - (v - min) / span);
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(p.balanceCents).toFixed(1)}`).join(' ');
  const area = `${line} L ${x(points.length - 1).toFixed(1)} ${h - pad} L ${pad} ${h - pad} Z`;
  const active = hover !== null ? points[hover] : null;

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg" role="img" aria-label="Balance over time">
        <defs>
          <linearGradient id="akibaArea" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={pad} x2={w - pad} y1={pad + (h - pad * 2) * f} y2={pad + (h - pad * 2) * f} className="grid-line" />
        ))}
        <path d={area} fill="url(#akibaArea)" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        {active && (
          <g>
            <line x1={x(hover!)} x2={x(hover!)} y1={pad} y2={h - pad} className="hover-line" />
            <circle cx={x(hover!)} cy={y(active.balanceCents)} r="5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
          </g>
        )}
        {points.map((p, i) => (
          <rect key={p.date} x={x(i) - (w / points.length) / 2} y={0} width={w / points.length} height={h}
            fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
      </svg>
      <div className="chart-legend">
        <span className="chart-hover-readout">
          {active ? `${active.date} · ${money(active.balanceCents, currency)}` : `${points[0].date} → ${points[points.length - 1].date}`}
        </span>
      </div>
    </div>
  );
}

export function DonutChart({ slices, currency = 'KES', size = 176 }: { slices: CategorySlice[]; currency?: string; size?: number }) {
  const top = slices.slice(0, 6);
  const total = slices.reduce((s, c) => s + c.amountCents, 0);
  if (total <= 0) return <div className="empty-inline">No spending recorded this month</div>;
  const radius = 62, circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="donut-layout">
      <svg width={size} height={size} viewBox="0 0 160 160" className="donut-svg" role="img" aria-label="Spending by category">
        <circle cx="80" cy="80" r={radius} fill="none" stroke="var(--border-soft)" strokeWidth="18" />
        {top.map((s) => {
          const len = (s.amountCents / total) * circumference;
          const el = (
            <circle key={s.categoryId ?? 'none'} cx="80" cy="80" r={radius} fill="none"
              stroke={s.color} strokeWidth="18" strokeDasharray={`${Math.max(0, len - 2)} ${circumference}`}
              strokeDashoffset={-offset} transform="rotate(-90 80 80)" />
          );
          offset += len;
          return el;
        })}
        <text x="80" y="75" textAnchor="middle" className="donut-total">{money(total, currency, true)}</text>
        <text x="80" y="93" textAnchor="middle" className="donut-caption">total spent</text>
      </svg>
      <div className="donut-legend">
        {top.map((s) => (
          <div key={s.categoryId ?? 'none'} className="legend-row">
            <span className="legend-name"><i className="dot" style={{ background: s.color }} />{s.categoryName}</span>
            <span className="legend-value">{s.percent}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProgressBar({ percent, status, threshold = 80 }: { percent: number; status: 'safe' | 'warning' | 'exceeded'; threshold?: number }) {
  return (
    <div className="progress-track" role="progressbar" aria-valuenow={Math.min(100, percent)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`progress-fill progress-${status}`} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
      {threshold < 100 && <div className="progress-threshold" style={{ left: `${threshold}%` }} title={`Alert at ${threshold}%`} />}
    </div>
  );
}
