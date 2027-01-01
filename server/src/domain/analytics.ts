import type { Db, SqlParam } from '../db/connection.js';
import { plainAll } from '../db/connection.js';
import { pct } from './money.js';
import type { CategorySlice, TrendPoint } from './types.js';

export function getPeriodTotals(db: Db, from?: string, to?: string): {
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  transactionCount: number;
} {
  const clauses: string[] = ["leg_kind IN ('income', 'expense')"];
  const params: SqlParam[] = [];
  if (from) { clauses.push('substr(occurred_at, 1, 10) >= ?'); params.push(from.slice(0, 10)); }
  if (to) { clauses.push('substr(occurred_at, 1, 10) <= ?'); params.push(to.slice(0, 10)); }
  const rows = plainAll<{ leg_kind: string; total: number; cnt: number }>(
    db.prepare(
      `SELECT leg_kind, COALESCE(SUM(amount_cents), 0) AS total, COUNT(*) AS cnt
       FROM transactions WHERE ${clauses.join(' AND ')} GROUP BY leg_kind`,
    ).all(...params),
  );
  const incomeCents = rows.find((r) => r.leg_kind === 'income')?.total ?? 0;
  const expenseCents = rows.find((r) => r.leg_kind === 'expense')?.total ?? 0;
  return {
    incomeCents,
    expenseCents,
    netCents: incomeCents - expenseCents,
    transactionCount: rows.reduce((s, r) => s + r.cnt, 0),
  };
}

/** Monthly income vs expense trend for the last N months (transfers excluded). */
export function getMonthlyTrend(db: Db, months = 6): TrendPoint[] {
  const now = new Date();
  const points: TrendPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    points.push({ period, incomeCents: 0, expenseCents: 0, netCents: 0 });
  }
  const first = points[0]?.period;
  if (!first) return points;
  const rows = plainAll<{ period: string; leg_kind: string; total: number }>(
    db.prepare(
      `SELECT substr(occurred_at, 1, 7) AS period, leg_kind, COALESCE(SUM(amount_cents), 0) AS total
       FROM transactions
       WHERE leg_kind IN ('income', 'expense') AND substr(occurred_at, 1, 7) >= ?
       GROUP BY period, leg_kind`,
    ).all(first),
  );
  const byPeriod = new Map(points.map((p) => [p.period, p]));
  for (const row of rows) {
    const p = byPeriod.get(row.period);
    if (!p) continue;
    if (row.leg_kind === 'income') p.incomeCents = row.total;
    else p.expenseCents = row.total;
    p.netCents = p.incomeCents - p.expenseCents;
  }
  return points;
}

export function getDailyTrend(db: Db, days = 30): TrendPoint[] {
  const start = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  const rows = plainAll<{ date: string; leg_kind: string; total: number }>(
    db.prepare(
      `SELECT substr(occurred_at, 1, 10) AS date, leg_kind, COALESCE(SUM(amount_cents), 0) AS total
       FROM transactions
       WHERE leg_kind IN ('income', 'expense') AND substr(occurred_at, 1, 10) >= ?
       GROUP BY date, leg_kind ORDER BY date`,
    ).all(start),
  );
  const byDate = new Map<string, TrendPoint>();
  for (const r of rows) {
    const p = byDate.get(r.date) ?? { period: r.date, incomeCents: 0, expenseCents: 0, netCents: 0 };
    if (r.leg_kind === 'income') p.incomeCents = r.total;
    else p.expenseCents = r.total;
    p.netCents = p.incomeCents - p.expenseCents;
    byDate.set(r.date, p);
  }
  return [...byDate.values()];
}

export function getCategoryBreakdown(
  db: Db,
  kind: 'expense' | 'income',
  from?: string,
  to?: string,
): CategorySlice[] {
  const clauses: string[] = ['t.leg_kind = ?', 't.direction = ?'];
  const params: SqlParam[] = [kind, kind === 'expense' ? 'out' : 'in'];
  if (from) { clauses.push('substr(t.occurred_at, 1, 10) >= ?'); params.push(from.slice(0, 10)); }
  if (to) { clauses.push('substr(t.occurred_at, 1, 10) <= ?'); params.push(to.slice(0, 10)); }
  const rows = plainAll<{ category_id: string | null; name: string | null; color: string | null; total: number; cnt: number }>(
    db.prepare(
      `SELECT t.category_id, c.name, c.color, COALESCE(SUM(t.amount_cents), 0) AS total, COUNT(*) AS cnt
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${clauses.join(' AND ')}
       GROUP BY t.category_id ORDER BY total DESC`,
    ).all(...params),
  );
  const grandTotal = rows.reduce((s, r) => s + r.total, 0);
  return rows.map((r) => ({
    categoryId: r.category_id,
    categoryName: r.name ?? 'Uncategorised',
    amountCents: r.total,
    percent: pct(r.total, grandTotal),
    color: r.color ?? '#94a3b8',
    transactionCount: r.cnt,
  }));
}

export function getMerchantStats(db: Db, from?: string, to?: string, limit = 8) {
  const clauses: string[] = ["t.leg_kind = 'expense'"];
  const params: SqlParam[] = [];
  if (from) { clauses.push('substr(t.occurred_at, 1, 10) >= ?'); params.push(from.slice(0, 10)); }
  if (to) { clauses.push('substr(t.occurred_at, 1, 10) <= ?'); params.push(to.slice(0, 10)); }
  return plainAll<{ merchant: string; total: number; cnt: number; category_name: string | null }>(
    db.prepare(
      `SELECT COALESCE(NULLIF(trim(t.merchant), ''), NULLIF(trim(t.description), ''), 'Unknown') AS merchant,
              COALESCE(SUM(t.amount_cents), 0) AS total, COUNT(*) AS cnt, c.name AS category_name
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${clauses.join(' AND ')}
       GROUP BY merchant ORDER BY total DESC LIMIT ?`,
    ).all(...params, limit),
  ).map((r) => ({ merchant: r.merchant, amountCents: r.total, count: r.cnt, categoryName: r.category_name }));
}
