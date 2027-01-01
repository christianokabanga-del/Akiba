import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { BudgetProgress, Category } from '../types';
import { money, parseAmount, toAmountInput } from '../utils';
import { ProgressBar } from '../components/Charts';
import { Icon } from '../components/Icons';

interface Props {
  categories: Category[];
  refreshKey: number;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function Budgets({ categories, refreshKey, notify }: Props) {
  const [progress, setProgress] = useState<BudgetProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<BudgetProgress | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ categoryId: '', amount: '', threshold: '80', rollover: '0' });
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api<{ progress: BudgetProgress[] }>('/budgets')
      .then((d) => { if (alive) setProgress(d.progress); })
      .catch((e) => notify(e.message, 'error'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [refreshKey, notify]);

  const totalBudget = progress.reduce((s, p) => s + p.budget.amountCents + p.budget.rolloverCents, 0);
  const totalSpent = progress.reduce((s, p) => s + p.spentCents, 0);
  const warnings = progress.filter((p) => p.status !== 'safe').length;
  const expenseCategories = categories.filter((c) => c.kind === 'expense');
  const usedCategoryIds = new Set(progress.map((p) => p.budget.categoryId).filter(Boolean));

  function openNew() {
    const free = expenseCategories.find((c) => !usedCategoryIds.has(c.id));
    setEditing(null);
    setForm({ categoryId: free?.id || '', amount: '', threshold: '80', rollover: '0' });
    setError(''); setShowForm(true);
  }
  function openEdit(p: BudgetProgress) {
    setEditing(p);
    setForm({
      categoryId: p.budget.categoryId || '',
      amount: toAmountInput(p.budget.amountCents),
      threshold: String(p.budget.alertThresholdPct),
      rollover: toAmountInput(p.budget.rolloverCents),
    });
    setError(''); setShowForm(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      const body = {
        categoryId: form.categoryId || null,
        amountCents: parseAmount(form.amount),
        alertThresholdPct: Number(form.threshold) || 80,
        rolloverCents: Number(form.rollover) ? parseAmount(form.rollover) : 0,
      };
      await api(editing ? `/budgets/${editing.budget.id}` : '/budgets', { method: editing ? 'PUT' : 'POST', body });
      notify(editing ? 'Budget updated' : 'Budget created');
      setShowForm(false);
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) { setError((err as Error).message); }
  }

  async function remove(p: BudgetProgress) {
    if (!confirm(`Remove the budget for ${p.budget.categoryName || 'Overall spending'}?`)) return;
    try {
      await api(`/budgets/${p.budget.id}`, { method: 'DELETE' });
      notify('Budget removed');
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) { notify((err as Error).message, 'error'); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Budgets</p>
          <h1>Spend with intention</h1>
          <p className="muted">Monthly limits with early warnings before you go over</p>
        </div>
        <button className="btn btn-primary" onClick={openNew}><Icon name="plus" size={17} /> New budget</button>
      </div>

      <div className="summary-row">
        <div className="card summary-tile"><span className="card-label">Total budgeted</span><strong>{money(totalBudget)}</strong></div>
        <div className="card summary-tile"><span className="card-label">Spent this month</span><strong>{money(totalSpent)}</strong></div>
        <div className="card summary-tile"><span className="card-label">Remaining</span><strong className={totalBudget - totalSpent < 0 ? 'negative' : 'positive'}>{money(totalBudget - totalSpent)}</strong></div>
        <div className="card summary-tile"><span className="card-label">Needs attention</span><strong className={warnings > 0 ? 'warning-text' : ''}>{warnings}</strong></div>
      </div>

      {loading ? <div className="loading-state"><div className="spinner" /> Loading budgets…</div>
        : progress.length === 0 ? (
          <div className="card empty-state">
            <Icon name="target" size={32} />
            <h3>No budgets yet</h3>
            <p>Set a monthly cap for categories like Food & Dining, Transport, or overall spending.</p>
            <button className="btn btn-primary" onClick={openNew}>Create your first budget</button>
          </div>
        ) : (
          <div className="budget-grid">
            {progress.map((p) => {
              const effective = p.budget.amountCents + p.budget.rolloverCents;
              return (
                <div key={p.budget.id} className={`card budget-card budget-${p.status}`}>
                  <div className="budget-card-head">
                    <div>
                      <h3>{p.budget.categoryName || 'Overall spending'}</h3>
                      <p className="muted">Alert at {p.budget.alertThresholdPct}% {p.budget.rolloverCents > 0 && `· +${money(p.budget.rolloverCents, undefined, true)} rollover`}</p>
                    </div>
                    <div className="budget-card-actions">
                      <button className="icon-btn small" onClick={() => openEdit(p)} title="Edit"><Icon name="edit" size={15} /></button>
                      <button className="icon-btn small danger" onClick={() => remove(p)} title="Delete"><Icon name="trash" size={15} /></button>
                    </div>
                  </div>
                  <div className="budget-numbers">
                    <strong>{money(p.spentCents)}</strong>
                    <span>of {money(effective)}</span>
                  </div>
                  <ProgressBar percent={p.percentUsed} status={p.status} threshold={p.budget.alertThresholdPct} />
                  <div className="budget-details">
                    <div><span>Status</span><strong className={`status-chip status-${p.status}`}>{p.status === 'safe' ? 'On track' : p.status === 'warning' ? 'Close to limit' : 'Over budget'}</strong></div>
                    <div><span>Remaining</span><strong className={p.remainingCents < 0 ? 'negative' : ''}>{money(p.remainingCents)}</strong></div>
                    <div><span>Projected month-end</span><strong>{money(p.projectedCents)}</strong></div>
                    <div><span>Daily allowance ({p.daysRemaining}d left)</span><strong>{money(p.recommendedDailyCents)}/day</strong></div>
                  </div>
                  {p.status !== 'safe' && (
                    <div className={`budget-tip tip-${p.status}`}>
                      <Icon name="alert" size={15} />
                      {p.status === 'exceeded'
                        ? 'You are over this limit — pause discretionary spend here.'
                        : `Keep spend under ${money(p.recommendedDailyCents)} per day to stay within budget.`}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

      {showForm && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowForm(false); }}>
          <div className="modal modal-sm" role="dialog" aria-modal="true">
            <div className="modal-head">
              <div><h2>{editing ? 'Edit budget' : 'New budget'}</h2><p className="muted">Monthly limit and early-warning threshold</p></div>
              <button className="icon-btn" onClick={() => setShowForm(false)}><Icon name="x" /></button>
            </div>
            <form onSubmit={save} className="form">
              <div className="field"><label htmlFor="bud-cat">Category</label>
                <select id="bud-cat" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} required>
                  <option value="">Overall spending (all categories)</option>
                  {expenseCategories.filter((c) => c.id === form.categoryId || !usedCategoryIds.has(c.id)).map((c) =>
                    <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="field"><label htmlFor="bud-amount">Monthly limit (KES)</label>
                <input id="bud-amount" type="text" inputMode="decimal" placeholder="e.g. 15000" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
              </div>
              <div className="form-grid">
                <div className="field"><label htmlFor="bud-threshold">Warn at (%)</label>
                  <input id="bud-threshold" type="number" min={1} max={200} value={form.threshold} onChange={(e) => setForm({ ...form, threshold: e.target.value })} />
                </div>
                <div className="field"><label htmlFor="bud-rollover">Rollover credit (KES)</label>
                  <input id="bud-rollover" type="text" inputMode="decimal" value={form.rollover} onChange={(e) => setForm({ ...form, rollover: e.target.value })} />
                </div>
              </div>
              <p className="field-hint">Rollover credit is added to this month's effective limit (e.g. unused savings carried forward).</p>
              {error && <div className="form-error"><Icon name="alert" size={16} /> {error}</div>}
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary"><Icon name="check" size={16} /> Save budget</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
