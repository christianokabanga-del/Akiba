import { Router } from 'express';
import { getDb, getSetting, plainAll, setSetting } from '../../db/connection.js';
import { buildInsightsResponse, clearDismissedInsights, dismissInsight } from '../../ai/insights.js';
import { getDashboard } from '../../domain/dashboard.js';
import { getBalanceHistory } from '../../domain/ledger.js';
import { getCategoryBreakdown, getDailyTrend, getMerchantStats, getMonthlyTrend, getPeriodTotals } from '../../domain/analytics.js';
import { getMonthRange } from '../../domain/budgets.js';

export const insightsRouter = Router();

insightsRouter.get('/', async (_req, res) => {
  res.json(await buildInsightsResponse(getDb()));
});

insightsRouter.post('/dismiss', (req, res) => {
  const key = String(req.body?.key || '');
  if (!key) return res.status(400).json({ error: 'key is required' });
  dismissInsight(getDb(), key);
  res.json({ dismissed: true });
});

insightsRouter.post('/clear-dismissals', (_req, res) => {
  clearDismissedInsights(getDb());
  res.json({ cleared: true });
});

// ── Dashboard & analytics ────────────────────────────────────────────────────
export const dashboardRouter = Router();

dashboardRouter.get('/', (_req, res) => {
  res.json(getDashboard(getDb()));
});

export const analyticsRouter = Router();

analyticsRouter.get('/', (req, res) => {
  const db = getDb();
  const month = getMonthRange(typeof req.query.month === 'string' ? req.query.month : undefined);
  const days = Math.min(365, Math.max(7, Number(req.query.days) || 30));
  res.json({
    period: month.period,
    totals: getPeriodTotals(db, month.start, month.end),
    monthlyTrend: getMonthlyTrend(db, 6),
    dailyTrend: getDailyTrend(db, days),
    expenseBreakdown: getCategoryBreakdown(db, 'expense', month.start, month.end),
    incomeBreakdown: getCategoryBreakdown(db, 'income', month.start, month.end),
    topMerchants: getMerchantStats(db, month.start, month.end, 10),
    balanceHistory: getBalanceHistory(db, undefined, days),
  });
});

// ── Settings & backup ────────────────────────────────────────────────────────
export const settingsRouter = Router();

settingsRouter.get('/', (_req, res) => {
  const db = getDb();
  const rows = plainAll<{ key: string; value: string }>(db.prepare('SELECT key, value FROM settings').all());
  res.json({
    settings: Object.fromEntries(rows.map((r) => [r.key, r.value])),
    currency: getSetting(db, 'currency', 'KES'),
    authEnabled: Boolean(process.env.AKIBA_PASSCODE?.trim()),
  });
});

settingsRouter.put('/', (req, res) => {
  const db = getDb();
  const allowed = ['currency', 'theme', 'monthlySavingsTargetCents'];
  for (const [key, value] of Object.entries(req.body || {})) {
    if (allowed.includes(key) && (typeof value === 'string' || typeof value === 'number')) {
      setSetting(db, key, String(value));
    }
  }
  res.json({ currency: getSetting(db, 'currency', 'KES') });
});
