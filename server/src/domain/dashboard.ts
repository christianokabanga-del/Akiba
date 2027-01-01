import type { Db } from '../db/connection.js';
import { getSetting } from '../db/connection.js';
import { generateInsights } from '../ai/advisor.js';
import { buildAdvisorContext } from '../ai/advisor.js';
import { buildInsightsResponse } from '../ai/insights.js';
import { listAccounts } from './accounts.js';
import { getCategoryBreakdown, getMonthlyTrend, getPeriodTotals } from './analytics.js';
import { getBudgetAlerts, getBudgetProgress, getMonthRange } from './budgets.js';
import { listEntries } from './ledger.js';
import { suggestMatches } from './reconciliation.js';
import { getUnmatchedLegs } from './reconciliation.js';
import type { DashboardSummary } from './types.js';

export function getDashboard(db: Db): DashboardSummary {
  const currency = getSetting(db, 'currency', 'KES');
  const month = getMonthRange();
  const accounts = listAccounts(db);
  const totals = getPeriodTotals(db, month.start, month.end);
  const { entries } = listEntries(db, { limit: 12 });
  const trend = getMonthlyTrend(db, 6);
  const categoryBreakdown = getCategoryBreakdown(db, 'expense', month.start, month.end);
  const budgets = getBudgetProgress(db, month.period);
  const alerts = getBudgetAlerts(db, month.period);
  const unmatched = getUnmatchedLegs(db);
  const suggestions = suggestMatches(db, 50, 5);
  const ctx = buildAdvisorContext(db, currency);
  const topInsights = generateInsights(ctx).slice(0, 4);
  const totalBalanceCents = accounts.reduce((s, a) => s + (a.balanceCents ?? 0), 0);
  const savingsRatePct = totals.incomeCents > 0
    ? Math.round((totals.netCents / totals.incomeCents) * 1000) / 10
    : 0;

  return {
    period: month.period,
    currency,
    totalBalanceCents,
    incomeCents: totals.incomeCents,
    expenseCents: totals.expenseCents,
    netCents: totals.netCents,
    savingsRatePct,
    transactionCount: totals.transactionCount,
    pendingReconciliations: Math.min(unmatched.outflows.length, unmatched.inflows.length) + suggestions.length,
    accounts,
    recentEntries: entries,
    trend,
    categoryBreakdown,
    budgets,
    topInsights,
    alerts,
  };
}

export { buildInsightsResponse };
