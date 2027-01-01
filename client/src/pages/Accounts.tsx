import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Account, AccountType } from '../types';
import { money, parseAmount, toAmountInput } from '../utils';
import { ACCOUNT_ICONS, Icon } from '../components/Icons';
import { BalanceAreaChart } from '../components/Charts';

interface Props {
  accounts: Account[];
  refreshKey: number;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const TYPE_LABELS: Record<AccountType, string> = { mpesa: 'M-Pesa', cash: 'Cash', bank: 'Bank' };

export function Accounts({ accounts, refreshKey, notify }: Props) {
  const [editing, setEditing] = useState<Account | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', type: 'mpesa' as AccountType, institution: '', accountRef: '', openingBalance: '0' });
  const [selectedId, setSelectedId] = useState<string>('');
  const [history, setHistory] = useState<Array<{ date: string; balanceCents: number }>>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!selectedId && accounts[0]) setSelectedId(accounts[0].id);
    if (selectedId && !accounts.some((a) => a.id === selectedId)) setSelectedId(accounts[0]?.id || '');
  }, [accounts, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    api<{ points: any[] }>(`/accounts/${selectedId}/balance-history?days=30`)
      .then((d) => setHistory(d.points)).catch(() => setHistory([]));
  }, [selectedId, refreshKey]);

  const total = accounts.reduce((s, a) => s + a.balanceCents, 0);
  const selected = accounts.find((a) => a.id === selectedId);

  function openNew() {
    setEditing(null);
    setForm({ name: '', type: 'mpesa', institution: '', accountRef: '', openingBalance: '0' });
    setError(''); setShowForm(true);
  }
  function openEdit(acc: Account) {
    setEditing(acc);
    setForm({ name: acc.name, type: acc.type, institution: acc.institution || '', accountRef: acc.accountRef || '', openingBalance: toAmountInput(acc.openingBalanceCents) });
    setError(''); setShowForm(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      const body = {
        name: form.name, type: form.type,
        institution: form.institution || null, accountRef: form.accountRef || null,
        openingBalanceCents: parseAmount(form.openingBalance || '0'),
      };
      await api(editing ? `/accounts/${editing.id}` : '/accounts', { method: editing ? 'PUT' : 'POST', body });
      notify(editing ? 'Account updated' : 'Account added');
      setShowForm(false);
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) { setError((err as Error).message); }
  }

  async function remove(acc: Account) {
    if (!confirm(`Delete "${acc.name}"? Its transactions will also be deleted.`)) return;
    try {
      await api(`/accounts/${acc.id}`, { method: 'DELETE' });
      notify('Account deleted');
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) { notify((err as Error).message, 'error'); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Accounts</p>
          <h1>Where your money lives</h1>
          <p className="muted">Combined balance: <strong>{money(total)}</strong> across {accounts.length} accounts</p>
        </div>
        <button className="btn btn-primary" onClick={openNew}><Icon name="plus" size={17} /> Add account</button>
      </div>

      <div className="account-cards">
        {accounts.map((acc) => (
          <div key={acc.id} className="card account-card" onClick={() => setSelectedId(acc.id)}>
            <div className="account-card-top">
              <div className={`account-icon type-${acc.type}`}><Icon name={ACCOUNT_ICONS[acc.type]} size={20} /></div>
              <div className="account-card-actions">
                <button className="icon-btn small" title="Edit account" onClick={(e) => { e.stopPropagation(); openEdit(acc); }}><Icon name="edit" size={15} /></button>
                <button className="icon-btn small danger" title="Delete account" onClick={(e) => { e.stopPropagation(); remove(acc); }}><Icon name="trash" size={15} /></button>
              </div>
            </div>
            <div className="card-label">{acc.name}</div>
            <div className="account-balance">{money(acc.balanceCents, acc.currency)}</div>
            <div className="account-meta">
              <span className="account-type-tag">{TYPE_LABELS[acc.type]}</span>
              {acc.institution && <span>{acc.institution}</span>}
              {acc.accountRef && <span>{acc.accountRef}</span>}
            </div>
            <div className="account-flows">
              <span className="positive">+{money(acc.totalInCents, acc.currency, true)} in</span>
              <span className="negative">−{money(acc.totalOutCents, acc.currency, true)} out</span>
            </div>
          </div>
        ))}
      </div>

      {selected && (
        <div className="card">
          <div className="card-head">
            <div><h3>{selected.name} · balance history</h3><p className="muted">Last 30 days · opening balance {money(selected.openingBalanceCents)}</p></div>
          </div>
          <BalanceAreaChart points={history} currency={selected.currency} />
        </div>
      )}

      {showForm && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowForm(false); }}>
          <div className="modal modal-sm" role="dialog" aria-modal="true">
            <div className="modal-head">
              <div><h2>{editing ? 'Edit account' : 'New account'}</h2><p className="muted">Track an M-Pesa line, cash wallet, or bank account</p></div>
              <button className="icon-btn" onClick={() => setShowForm(false)}><Icon name="x" /></button>
            </div>
            <form onSubmit={save} className="form">
              <div className="field">
                <label>Account type</label>
                <div className="segmented">
                  {(['mpesa', 'cash', 'bank'] as AccountType[]).map((t) => (
                    <button type="button" key={t} className={`seg-btn ${form.type === t ? 'active' : ''}`} onClick={() => setForm({ ...form, type: t })}>
                      <Icon name={ACCOUNT_ICONS[t]} size={15} /> {TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field"><label htmlFor="acc-name">Account name</label>
                <input id="acc-name" required placeholder="e.g. M-Pesa Personal, KCB Savings, Cash Wallet"
                  value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="form-grid">
                <div className="field"><label htmlFor="acc-inst">Institution</label>
                  <input id="acc-inst" placeholder="e.g. Safaricom, KCB" value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })} />
                </div>
                <div className="field"><label htmlFor="acc-ref">Number / mask</label>
                  <input id="acc-ref" placeholder="e.g. +254 7XX or •••• 4821" value={form.accountRef} onChange={(e) => setForm({ ...form, accountRef: e.target.value })} />
                </div>
              </div>
              <div className="field"><label htmlFor="acc-open">Opening balance (KES)</label>
                <input id="acc-open" type="text" inputMode="decimal" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} />
              </div>
              {error && <div className="form-error"><Icon name="alert" size={16} /> {error}</div>}
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary"><Icon name="check" size={16} /> Save account</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
