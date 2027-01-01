import type { Db } from '../db/connection.js';
import { plainAll } from '../db/connection.js';
import { listAccounts } from '../domain/accounts.js';
import { getMonthlyTrend, getCategoryBreakdown, getPeriodTotals, getMerchantStats } from '../domain/analytics.js';
import { getBudgetProgress, getMonthRange, getSpendForCategory } from '../domain/budgets.js';
import { listLegs } from '../domain/ledger.js';
import { formatMoney, pct } from '../domain/money.js';
import { suggestMatches } from '../domain/reconciliation.js';
import type { Insight, InsightSeverity, InsightType } from '../domain/types.js';
import { detectExpenseAnomalies, detectRecurring } from './anomalies.js';
import { mean, percentDelta, stdDev } from './statistics.js';

export interface AdvisorContext {
  currency: string;
  legs: ReturnType<typeof listLegs>;
  accounts: ReturnType<typeof listAccounts>;
  month: ReturnType<typeof getMonthRange>;
  trend: ReturnType<typeof getMonthlyTrend>;
  breakdown: ReturnType<typeof getCategoryBreakdown>;
  progress: ReturnType<typeof getBudgetProgress>;
  totals: ReturnType<typeof getPeriodTotals>;
  suggestions: ReturnType<typeof suggestMatches>;
}

export function buildAdvisorContext(db: Db, currency = 'KES'): AdvisorContext {
  const month = getMonthRange();
  return {
    currency,
    legs: listLegs(db),
    accounts: listAccounts(db),
    month,
    trend: getMonthlyTrend(db, 6),
    breakdown: getCategoryBreakdown(db, 'expense', month.start, month.end),
    progress: getBudgetProgress(db, month.period),
    totals: getPeriodTotals(db, month.start, month.end),
    suggestions: suggestMatches(db, 45, 10),
  };
}

export function generateInsights(ctx: AdvisorContext): Insight[] {
  const insights: Insight[] = [];
  const { currency, legs, accounts, month, trend, breakdown, progress, totals, suggestions } = ctx;
  const money = (cents: number) => formatMoney(cents, currency);

  const add = (
    key: string,
    type: InsightType,
    severity: InsightSeverity,
    title: string,
    body: string,
    action: string,
    confidence: number,
    evidence: Record<string, unknown> = {},
  ) => insights.push({ key, type, severity, title, body, action, confidence, evidence });

  // ── 1. Reconciliation opportunities ────────────────────────────────────────
  if (suggestions.length > 0) {
    const best = suggestions[0];
    const high = suggestions.filter((s) => s.score >= 75).length;
    add(
      `recon-${best.id}`,
      'reconciliation',
      high > 0 ? 'warning' : 'info',
      `${suggestions.length} withdrawal ${suggestions.length === 1 ? 'pair' : 'pairs'} ready to reconcile`,
      `Akiba found ${money(best.outLeg.amountCents)} leaving ${best.outLeg.accountName} and ${money(best.inLeg.amountCents)} arriving in ${best.inLeg.accountName} (${best.score}% confidence). ${high} high-confidence ${high === 1 ? 'match' : 'matches'} detected.`,
      'Open the Reconcile tab to review and confirm these matches so your balances are exact.',
      0.6 + best.score / 250,
      { suggestions: suggestions.length, bestScore: best.score, outLegId: best.outLeg.id, inLegId: best.inLeg.id },
    );
  }

  // ── 2. Budget pacing & projected breaches ──────────────────────────────────
  for (const p of progress) {
    const name = p.budget.categoryName ?? 'Overall spending';
    const effective = p.budget.amountCents + p.budget.rolloverCents;
    if (p.status === 'exceeded') {
      add(
        `budget-exceeded-${p.budget.id}-${month.period}`,
        'budget',
        'critical',
        `${name} budget exceeded`,
        `You have spent ${money(p.spentCents)} of your ${money(effective)} ${name} budget — ${money(Math.abs(p.remainingCents))} over with ${p.daysRemaining} day(s) left this month.`,
        `Pause non-essential ${name.toLowerCase()} spend or move ${money(Math.abs(p.remainingCents))} from another category to cover the gap.`,
        0.99,
        { spentCents: p.spentCents, budgetCents: effective, percentUsed: p.percentUsed },
      );
    } else if (p.status === 'warning') {
      add(
        `budget-warning-${p.budget.id}-${month.period}`,
        'budget',
        'warning',
        `Close to your ${name} budget limit`,
        `${p.percentUsed}% of your ${money(effective)} ${name} budget is used (${money(p.remainingCents)} left). At your current pace you will finish near ${money(p.projectedCents)}.`,
        `Keep ${name.toLowerCase()} to about ${money(p.recommendedDailyCents)} per day for the remaining ${p.daysRemaining} days.`,
        0.92,
        { spentCents: p.spentCents, remainingCents: p.remainingCents, projectedCents: p.projectedCents },
      );
    } else if (p.projectedCents > effective * 1.05) {
      add(
        `budget-projection-${p.budget.id}-${month.period}`,
        'budget',
        'info',
        `${name} is on track to overshoot`,
        `You are at ${p.percentUsed}% today, but your current daily burn rate projects ${money(p.projectedCents)} by month end versus a ${money(effective)} budget.`,
        `Aiming for ${money(p.recommendedDailyCents)} a day keeps you inside the budget.`,
        0.72,
        { projectedCents: p.projectedCents, budgetCents: effective },
      );
    }
  }

  // ── 3. Unusual transactions (robust MAD z-score) ───────────────────────────
  const anomalies = detectExpenseAnomalies(legs);
  for (const a of anomalies.slice(0, 3)) {
    add(
      `anomaly-${a.leg.id}`,
      'anomaly',
      'warning',
      `Unusual ${a.leg.categoryName?.toLowerCase() ?? ''} charge flagged`,
      `${a.reason} on ${a.leg.occurredAt.slice(0, 10)}${a.leg.merchant ? ` at ${a.leg.merchant}` : ''}${a.leg.description ? ` (${a.leg.description})` : ''}.`,
      'Double-check the M-Pesa or bank reference to confirm it was expected; flag it if not.',
      Math.min(0.95, 0.55 + a.zScore / 20),
      { legId: a.leg.id, amountCents: a.leg.amountCents, zScore: a.zScore, ratioToTypical: a.ratioToTypical },
    );
  }

  // ── 4. Category patterns (month-over-month) ────────────────────────────────
  if (trend.length >= 2) {
    const current = trend[trend.length - 1];
    const previous = trend[trend.length - 2];
    const spendDelta = percentDelta(current.expenseCents, previous.expenseCents);
    if (Math.abs(spendDelta) >= 12 && previous.expenseCents > 0) {
      add(
        `trend-spend-${current.period}`,
        'pattern',
        spendDelta > 0 ? 'warning' : 'positive',
        spendDelta > 0 ? `Spending rose ${spendDelta}% vs ${previous.period}` : `Spending dropped ${Math.abs(spendDelta)}% vs ${previous.period}`,
        `Total expenses moved from ${money(previous.expenseCents)} in ${previous.period} to ${money(current.expenseCents)} in ${current.period}.`,
        spendDelta > 0
          ? 'Compare your largest categories this month against last month to find the driver.'
          : 'Great discipline — consider redirecting the difference into savings.',
        0.85,
        { currentCents: current.expenseCents, previousCents: previous.expenseCents, deltaPct: spendDelta },
      );
    }
    const incomes = trend.map((t) => t.incomeCents).filter((v) => v > 0);
    if (incomes.length >= 3) {
      const cv = stdDev(incomes) / Math.max(1, mean(incomes));
      if (cv > 0.35) {
        const avg = Math.round(mean(incomes));
        add(
          'income-volatility',
          'cashflow',
          'info',
          'Income varies significantly month to month',
          `Your monthly income has varied by ${Math.round(cv * 100)}% (average ${money(avg)}). Irregular inflows make fixed budgets harder to predict.`,
          `Build a buffer equal to one average month (${money(avg)}) and base budgets on your lowest recent month.`,
          0.76,
          { coefficientOfVariation: Math.round(cv * 100), averageIncomeCents: avg },
        );
      }
    }
  }

  // ── 5. Recurring charges / subscriptions ───────────────────────────────────
  const recurring = detectRecurring(legs.filter((l) => l.occurredAt >= `${month.period}-01`));
  for (const r of recurring.slice(0, 2)) {
    if (r.count >= 3 && r.totalCents >= 30000) {
      add(
        `recurring-${r.label.replace(/[^a-z0-9]+/gi, '-')}-${month.period}`,
        'pattern',
        'info',
        `Frequent charge: ${r.label}`,
        `You paid ${r.label} ${r.count} times this month, totalling ${money(r.totalCents)} (about ${money(r.avgCents)} each).`,
        'Check whether these small repeated payments can be bundled, reduced, or cancelled.',
        0.8,
        { label: r.label, count: r.count, totalCents: r.totalCents },
      );
    }
  }

  // ── 6. Savings rate & concrete savings suggestions ─────────────────────────
  const savingsRate = totals.incomeCents > 0 ? Math.round((totals.netCents / totals.incomeCents) * 1000) / 10 : 0;
  if (totals.incomeCents > 0) {
    if (savingsRate < 20) {
      const targetCut = Math.max(0, Math.round(totals.incomeCents * 0.2 - totals.netCents));
      add(
        `savings-rate-${month.period}`,
        'saving',
        savingsRate < 0 ? 'critical' : 'warning',
        savingsRate < 0 ? 'Expenses exceed income this month' : `Savings rate is ${savingsRate}%`,
        `You brought in ${money(totals.incomeCents)} and spent ${money(totals.expenseCents)}, leaving ${money(totals.netCents)} (${savingsRate}% savings rate).`,
        `Reducing discretionary spend by ${money(targetCut)} this month would bring you to a 20% savings rate.`,
        0.9,
        { savingsRate, targetCutCents: targetCut, incomeCents: totals.incomeCents, expenseCents: totals.expenseCents },
      );
    } else {
      add(
        `savings-streak-${month.period}`,
        'saving',
        'positive',
        `Strong ${savingsRate}% savings rate`,
        `With ${money(totals.incomeCents)} income and ${money(totals.expenseCents)} expenses, you kept ${money(totals.netCents)} this month.`,
        'Consider automating a transfer of part of this surplus into a dedicated savings or investment account.',
        0.88,
        { savingsRate, netCents: totals.netCents },
      );
    }
  }

  // ── 7. Discretionary spending opportunity ──────────────────────────────────
  const discretionary = breakdown.filter((b) =>
    ['Food & Dining', 'Entertainment', 'Shopping'].includes(b.categoryName),
  );
  const discTotal = discretionary.reduce((s, b) => s + b.amountCents, 0);
  if (discTotal > 0 && totals.expenseCents > 0) {
    const share = pct(discTotal, totals.expenseCents);
    if (share >= 30) {
      const save = Math.round(discTotal * 0.15);
      add(
        `discretionary-${month.period}`,
        'saving',
        'info',
        `Discretionary spending is ${share}% of expenses`,
        `${discretionary.map((d) => d.categoryName).join(', ')} account for ${money(discTotal)} of ${money(totals.expenseCents)} spent this month.`,
        `Trimming just 15% from these flexible categories frees up about ${money(save)} a month without touching rent or bills.`,
        0.82,
        { discretionaryCents: discTotal, sharePct: share, potentialSavingsCents: save },
      );
    }
  }

  // ── 8. Top category concentration ──────────────────────────────────────────
  if (breakdown.length >= 2 && breakdown[0].percent >= 35) {
    const top = breakdown[0];
    add(
      `top-category-${top.categoryId ?? 'none'}-${month.period}`,
      'pattern',
      'info',
      `${top.categoryName} dominates your spending`,
      `${money(top.amountCents)} (${top.percent}%) of this month's expenses went to ${top.categoryName} across ${top.transactionCount} transactions.`,
      'Set a dedicated category budget or review individual charges for quick wins.',
      0.78,
      { categoryName: top.categoryName, amountCents: top.amountCents, percent: top.percent },
    );
  }

  // ── 9. Cash vs digital balance mix ─────────────────────────────────────────
  const totalBalance = accounts.reduce((s, a) => s + (a.balanceCents ?? 0), 0);
  const cashBalance = accounts.filter((a) => a.type === 'cash').reduce((s, a) => s + (a.balanceCents ?? 0), 0);
  if (totalBalance > 0 && cashBalance / totalBalance > 0.35) {
    const excess = Math.round(cashBalance - totalBalance * 0.2);
    add(
      'cash-heavy-balance',
      'cashflow',
      'info',
      'A large share of your money is sitting as cash',
      `${money(cashBalance)} is in cash — ${pct(cashBalance, totalBalance)}% of your ${money(totalBalance)} total balance. Cash earns no interest and is harder to track.`,
      `Consider depositing about ${money(Math.max(0, excess))} into your bank or M-Pesa while keeping a small daily float.`,
      0.74,
      { cashBalanceCents: cashBalance, totalBalanceCents: totalBalance, suggestedMoveCents: Math.max(0, excess) },
    );
  }

  // ── 10. Top merchants ───────────────────────────────────────────────────────
  const merchants = getMerchantStatsFromLegs(legs, month.start, month.end);
  if (merchants.length > 0 && merchants[0].amountCents >= 50000) {
    const m = merchants[0];
    add(
      `top-merchant-${m.merchant.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}-${month.period}`,
      'pattern',
      'info',
      `Top merchant: ${m.merchant}`,
      `${money(m.amountCents)} went to ${m.merchant} across ${m.count} ${m.count === 1 ? 'payment' : 'payments'} this month.`,
      'Check for duplicate charges or see if a cheaper alternative saves money over time.',
      0.7,
      { merchant: m.merchant, amountCents: m.amountCents, count: m.count },
    );
  }

  return insights.sort((a, b) => {
    const order: Record<InsightSeverity, number> = { critical: 0, warning: 1, positive: 2, info: 3 };
    return order[a.severity] - order[b.severity] || b.confidence - a.confidence;
  });
}

function getMerchantStatsFromLegs(legs: AdvisorContext['legs'], from: string, to: string) {
  // Reuse analytics SQL semantics on the already loaded legs to keep the engine testable.
  const map = new Map<string, { merchant: string; amountCents: number; count: number }>();
  for (const l of legs) {
    if (l.legKind !== 'expense' || l.occurredAt.slice(0, 10) < from.slice(0, 10) || l.occurredAt.slice(0, 10) > to.slice(0, 10)) continue;
    const merchant = (l.merchant || l.description || '').trim() || 'Unknown';
    const entry = map.get(merchant.toLowerCase()) ?? { merchant, amountCents: 0, count: 0 };
    entry.amountCents += l.amountCents;
    entry.count += 1;
    map.set(merchant.toLowerCase(), entry);
  }
  return [...map.values()].sort((a, b) => b.amountCents - a.amountCents).slice(0, 5);
}

export { getMerchantStats };
