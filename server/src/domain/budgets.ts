import type { Db } from '../db/connection.js';
import { nowIso, plain, plainAll, uid } from '../db/connection.js';
import { formatMoney, pct } from './money.js';
import type { Budget, BudgetAlert, BudgetProgress } from './types.js';

interface BudgetRow {
  id: string;
  category_id: string | null;
  amount_cents: number;
  alert_threshold_pct: number;
  rollover_cents: number;
  is_active: number;
  created_at: string;
  updated_at: string;
  category_name: string | null;
}

function mapBudget(row: BudgetRow): Budget {
  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    amountCents: row.amount_cents,
    alertThresholdPct: row.alert_threshold_pct,
    rolloverCents: row.rollover_cents,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const BUDGET_SELECT = `
  SELECT b.*, c.name AS category_name
  FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
`;

export function listBudgets(db: Db, activeOnly = true): Budget[] {
  const where = activeOnly ? 'WHERE b.is_active = 1' : '';
  return plainAll<BudgetRow>(db.prepare(`${BUDGET_SELECT} ${where} ORDER BY c.name NULLS LAST, b.created_at`).all()).map(mapBudget);
}

export function getBudget(db: Db, id: string): Budget | null {
  const row = plain<BudgetRow>(db.prepare(`${BUDGET_SELECT} WHERE b.id = ?`).get(id));
  return row ? mapBudget(row) : null;
}

export function createBudget(
  db: Db,
  input: { categoryId?: string | null; amountCents: number; alertThresholdPct?: number; rolloverCents?: number },
): Budget {
  const id = uid('bud');
  const ts = nowIso();
  try {
    db.prepare(
      `INSERT INTO budgets (id, category_id, amount_cents, alert_threshold_pct, rollover_cents, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, input.categoryId ?? null, Math.round(input.amountCents), input.alertThresholdPct ?? 80,
      Math.round(input.rolloverCents ?? 0), ts, ts);
  } catch (err) {
    if (String(err).includes('UNIQUE')) throw new Error('A budget already exists for this category');
    throw err;
  }
  return getBudget(db, id)!;
}

export function updateBudget(
  db: Db,
  id: string,
  input: Partial<{ categoryId: string | null; amountCents: number; alertThresholdPct: number; rolloverCents: number; isActive: boolean }>,
): Budget | null {
  const existing = getBudget(db, id);
  if (!existing) return null;
  db.prepare(
    `UPDATE budgets SET category_id = ?, amount_cents = ?, alert_threshold_pct = ?, rollover_cents = ?,
       is_active = ?, updated_at = ? WHERE id = ?`,
  ).run(
    input.categoryId !== undefined ? input.categoryId : existing.categoryId,
    input.amountCents !== undefined ? Math.round(input.amountCents) : existing.amountCents,
    input.alertThresholdPct ?? existing.alertThresholdPct,
    input.rolloverCents !== undefined ? Math.round(input.rolloverCents) : existing.rolloverCents,
    input.isActive !== undefined ? Number(input.isActive) : Number(existing.isActive),
    nowIso(),
    id,
  );
  return getBudget(db, id);
}

export function deleteBudget(db: Db, id: string): boolean {
  return db.prepare('DELETE FROM budgets WHERE id = ?').run(id).changes > 0;
}

export function getMonthRange(month?: string): { period: string; start: string; end: string; daysInMonth: number; elapsedDays: number; daysRemaining: number } {
  const now = new Date();
  const period = month || `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const [year, mon] = period.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const start = `${period}-01T00:00:00.000Z`;
  const end = `${period}-${String(daysInMonth).padStart(2, '0')}T23:59:59.999Z`;
  const isCurrent = period === `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const elapsedDays = isCurrent ? now.getUTCDate() : daysInMonth;
  const daysRemaining = Math.max(1, daysInMonth - elapsedDays + 1);
  return { period, start, end, daysInMonth, elapsedDays, daysRemaining };
}

export function getSpendForCategory(db: Db, categoryId: string | null, start: string, end: string): number {
  if (categoryId) {
    const row = plain<{ total: number }>(
      db.prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM transactions
         WHERE leg_kind = 'expense' AND direction = 'out' AND category_id = ?
           AND occurred_at >= ? AND occurred_at <= ?`,
      ).get(categoryId, start, end),
    );
    return row?.total ?? 0;
  }
  const row = plain<{ total: number }>(
    db.prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM transactions
       WHERE leg_kind = 'expense' AND direction = 'out' AND occurred_at >= ? AND occurred_at <= ?`,
    ).get(start, end),
  );
  return row?.total ?? 0;
}

export function getBudgetProgress(db: Db, month?: string): BudgetProgress[] {
  const { period, start, end, daysRemaining, elapsedDays } = getMonthRange(month);
  return listBudgets(db, true).map((budget) => {
    const effectiveCents = budget.amountCents + budget.rolloverCents;
    const spentCents = getSpendForCategory(db, budget.categoryId, start, end);
    const remainingCents = effectiveCents - spentCents;
    const percentUsed = pct(spentCents, effectiveCents);
    const status = percentUsed >= 100 ? 'exceeded' : percentUsed >= budget.alertThresholdPct ? 'warning' : 'safe';
    const dailyRate = spentCents / Math.max(1, elapsedDays);
    const projectedCents = Math.round(dailyRate * (elapsedDays + daysRemaining - 1));
    const dailyAllowanceCents = Math.max(0, Math.round(remainingCents / daysRemaining));
    return {
      budget,
      period,
      spentCents,
      remainingCents,
      percentUsed,
      status,
      projectedCents,
      dailyAllowanceCents,
      daysRemaining,
      recommendedDailyCents: dailyAllowanceCents,
    };
  });
}

export function getBudgetAlerts(db: Db, month?: string): BudgetAlert[] {
  return getBudgetProgress(db, month)
    .filter((p) => p.status !== 'safe')
    .map((p) => ({
      categoryId: p.budget.categoryId,
      categoryName: p.budget.categoryName ?? 'Overall Spending',
      percentUsed: p.percentUsed,
      status: p.status as 'warning' | 'exceeded',
      message: p.status === 'exceeded'
        ? `${p.budget.categoryName ?? 'Overall spending'} budget exceeded by ${formatMoney(Math.abs(p.remainingCents))} (${p.percentUsed}% used)`
        : `${p.budget.categoryName ?? 'Overall spending'} is at ${p.percentUsed}% of its budget — ${formatMoney(p.remainingCents)} left`,
    }));
}
