import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Account, DashboardSummary } from '../types';
import { money, monthLabel } from '../utils';
import { BalanceAreaChart, DonutChart, ProgressBar, TrendChart } from '../components/Charts';
import { TransactionRow } from '../components/TransactionRow';
import { ACCOUNT_ICONS, Icon } from '../components/Icons';

interface Props {
  onNavigate: (page: string) => void;
  onAdd: (kind: 'income' | 'expense' | 'transfer') => void;
  onEdit: (entry: any) => void;
  onDelete: (entry: any) => void;
  onUnmatch: (entry: any) => void;
  accounts: Account[];
  refreshKey: number;
}

export function Dashboard({ onNavigate, onAdd, onEdit, onDelete, onUnmatch, accounts, refreshKey }: Props) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [history, setHistory] = useState<Array<{ date: string; balanceCents: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [demoError, setDemoError] = useState('');

  async function loadDemo() {
    setLoadingDemo(true);
    setDemoError('');
    try {
      await api('/data/seed-demo', { method: 'POST', body: {} });
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) {
      setDemoError((err as Error).message);
    } finally {
      setLoadingDemo(false);
    }
  }

  useEffect(() => {
    let alive = true;
    Promise.all([api<DashboardSummary>('/dashboard'), api<{ balanceHistory: any[] }>('/analytics?days=30')])
      .then(([d, a]) => { if (alive) { setData(d); setHistory(a.balanceHistory); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [refreshKey]);

  if (loading || !data) return <div className="loading-state"><div className="spinner" /> Loading your financial overview…</div>;

  const currency = data.currency;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{monthLabel(data.period)} overview</p>
          <h1>Your money at a glance</h1>
          <p className="muted">M-Pesa, cash, and bank accounts in one calm place.</p>
        </div>
        <button className="btn btn-primary" onClick={() => onAdd('expense')}>
          <Icon name="plus" size={17} /> Add transaction
        </button>
      </div>

      {(data.pendingReconciliations > 0 || data.alerts.length > 0) && (
        <div className="alert-stack">
          {data.pendingReconciliations > 0 && (
            <button className="notice notice-info" onClick={() => onNavigate('reconcile')}>
              <Icon name="link" size={18} />
              <span><strong>{data.pendingReconciliations} withdrawal {data.pendingReconciliations === 1 ? 'item' : 'items'} to reconcile.</strong> Match money that left one account with cash or deposits that arrived elsewhere.</span>
              <Icon name="arrow-up-right" size={16} />
            </button>
          )}
          {data.alerts.slice(0, 2).map((a, i) => (
            <button key={i} className={`notice ${a.status === 'exceeded' ? 'notice-danger' : 'notice-warning'}`} onClick={() => onNavigate('budgets')}>
              <Icon name="alert" size={18} />
              <span>{a.message}</span>
              <Icon name="arrow-up-right" size={16} />
            </button>
          ))}
        </div>
      )}

      {data.accounts.length === 0 && (
        <div className="card onboarding-card">
          <p className="eyebrow">Welcome to Akiba</p>
          <h2>Let's set up your money</h2>
          <div className="onboarding-steps">
            <div className="onboarding-step"><span className="step-num">1</span><span>Add your first account — M-Pesa, a cash wallet, or a bank account.</span></div>
            <div className="onboarding-step"><span className="step-num">2</span><span>Record income, expenses, and transfers as money moves.</span></div>
            <div className="onboarding-step"><span className="step-num">3</span><span>Set category budgets and reconcile withdrawals from the menu.</span></div>
          </div>
          <div className="onboarding-actions">
            <button className="btn btn-primary" onClick={() => onNavigate('accounts')}><Icon name="plus" size={16} /> Add an account</button>
            <button className="btn btn-ghost" disabled={loadingDemo} onClick={loadDemo}><Icon name="sparkles" size={16} /> {loadingDemo ? 'Loading…' : 'Load demo data'}</button>
          </div>
          {demoError && <div className="form-error" style={{ marginTop: 14 }}><Icon name="alert" size={16} /> {demoError}</div>}
        </div>
      )}

      <div className="hero-grid">
        <div className="card hero-balance">
          <div className="card-label">Total balance across all accounts</div>
          <div className="hero-amount">{money(data.totalBalanceCents, currency)}</div>
          <div className="hero-delta">
            <span className={`pill ${data.netCents >= 0 ? 'pill-positive' : 'pill-negative'}`}>
              {data.netCents >= 0 ? '+' : ''}{money(data.netCents, currency, true)} this month
            </span>
            <span className="muted">{data.savingsRatePct}% savings rate</span>
          </div>
          <BalanceAreaChart points={history} currency={currency} />
        </div>

        <div className="stat-column">
          <div className="card stat-card">
            <div className="stat-icon income"><Icon name="arrow-down-left" size={18} /></div>
            <div className="stat-body"><span className="card-label">Income this month</span><strong>{money(data.incomeCents, currency)}</strong></div>
          </div>
          <div className="card stat-card">
            <div className="stat-icon expense"><Icon name="arrow-up-right" size={18} /></div>
            <div className="stat-body"><span className="card-label">Spent this month</span><strong>{money(data.expenseCents, currency)}</strong></div>
          </div>
          <div className="card stat-card">
            <div className="stat-icon savings"><Icon name="piggy" size={18} /></div>
            <div className="stat-body"><span className="card-label">Net saved</span><strong>{money(data.netCents, currency)}</strong></div>
          </div>
          <div className="quick-actions">
            <button onClick={() => onAdd('expense')}><Icon name="arrow-up-right" size={15} /> Expense</button>
            <button onClick={() => onAdd('income')}><Icon name="arrow-down-left" size={15} /> Income</button>
            <button onClick={() => onAdd('transfer')}><Icon name="arrows" size={15} /> Transfer</button>
          </div>
        </div>
      </div>

      <div className="account-strip">
        {data.accounts.map((acc) => (
          <button key={acc.id} className="account-mini card" onClick={() => onNavigate('accounts')}>
            <div className={`account-icon type-${acc.type}`}><Icon name={ACCOUNT_ICONS[acc.type] || 'wallet'} size={19} /></div>
            <div className="account-mini-body">
              <span className="card-label">{acc.name}</span>
              <strong>{money(acc.balanceCents, currency)}</strong>
            </div>
            <span className="account-type-tag">{acc.type}</span>
          </button>
        ))}
      </div>

      <div className="dashboard-grid">
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <div><h3>Spending trends</h3><p className="muted">Last 6 months · income vs expenses</p></div>
              <button className="link-btn" onClick={() => onNavigate('transactions')}>View ledger <Icon name="arrow-up-right" size={14} /></button>
            </div>
            <TrendChart data={data.trend} currency={currency} />
          </div>

          <div className="card">
            <div className="card-head">
              <div><h3>Recent activity</h3><p className="muted">Your latest {data.recentEntries.length} movements</p></div>
              <button className="link-btn" onClick={() => onNavigate('transactions')}>All transactions <Icon name="arrow-up-right" size={14} /></button>
            </div>
            <div className="tx-list">
              {data.recentEntries.length === 0 ? (
                <div className="empty-state">No transactions yet. Add your first one to get started.</div>
              ) : data.recentEntries.map((e) => (
                <TransactionRow key={e.id} entry={e} accounts={accounts}
                  onEdit={onEdit} onDelete={onDelete} onUnmatch={onUnmatch} />
              ))}
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head"><div><h3>Where your money went</h3><p className="muted">{monthLabel(data.period)} expenses by category</p></div></div>
            <DonutChart slices={data.categoryBreakdown} currency={currency} />
          </div>

          <div className="card">
            <div className="card-head">
              <div><h3>Budget progress</h3><p className="muted">Close-to-limit alerts at your chosen threshold</p></div>
              <button className="link-btn" onClick={() => onNavigate('budgets')}>Manage <Icon name="arrow-up-right" size={14} /></button>
            </div>
            {data.budgets.length === 0 ? (
              <div className="empty-state">No budgets set yet. Create one to track your limits.</div>
            ) : (
              <div className="budget-mini-list">
                {data.budgets.slice(0, 5).map((p) => (
                  <div key={p.budget.id} className="budget-mini">
                    <div className="budget-mini-top">
                      <span>{p.budget.categoryName || 'Overall spending'}</span>
                      <span className={`status-chip status-${p.status}`}>{p.percentUsed}%</span>
                    </div>
                    <ProgressBar percent={p.percentUsed} status={p.status} threshold={p.budget.alertThresholdPct} />
                    <div className="budget-mini-foot">
                      <span>{money(p.spentCents, currency, true)} of {money(p.budget.amountCents + p.budget.rolloverCents, currency, true)}</span>
                      <span>{p.remainingCents >= 0 ? `${money(p.remainingCents, currency, true)} left` : `${money(Math.abs(p.remainingCents), currency, true)} over`}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card insight-preview">
            <div className="card-head">
              <div><h3><Icon name="sparkles" size={17} /> AI insights</h3><p className="muted">Patterns, unusual charges & savings ideas</p></div>
              <button className="link-btn" onClick={() => onNavigate('insights')}>See all <Icon name="arrow-up-right" size={14} /></button>
            </div>
            <div className="insight-mini-list">
              {data.topInsights.slice(0, 3).map((i) => (
                <button key={i.key} className="insight-mini" onClick={() => onNavigate('insights')}>
                  <span className={`severity-dot severity-${i.severity}`} />
                  <div><strong>{i.title}</strong><p>{i.body}</p></div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
