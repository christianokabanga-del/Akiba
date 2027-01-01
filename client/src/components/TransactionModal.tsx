import { useState, useEffect, type FormEvent } from 'react';
import { api } from '../api';
import type { Account, Category, EntryInput, TransactionEntry } from '../types';
import { money, parseAmount, toAmountInput, toDatetimeLocal } from '../utils';
import { Icon } from './Icons';

interface Props {
  open: boolean;
  accounts: Account[];
  categories: Category[];
  editEntry?: TransactionEntry | null;
  initialKind?: 'income' | 'expense' | 'transfer';
  onClose: () => void;
  onSaved: (alerts: any[], duplicate: boolean) => void;
}

export function TransactionModal({ open, accounts, categories, editEntry, initialKind = 'expense', onClose, onSaved }: Props) {
  const [kind, setKind] = useState<'income' | 'expense' | 'transfer'>(initialKind);
  const [amount, setAmount] = useState('');
  const [occurredAt, setOccurredAt] = useState(toDatetimeLocal());
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [merchant, setMerchant] = useState('');
  const [reference, setReference] = useState('');
  const [recordSide, setRecordSide] = useState<'both' | 'out' | 'in'>('both');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editEntry) {
      const k = editEntry.kind === 'income' ? 'income' : editEntry.kind === 'expense' ? 'expense' : 'transfer';
      setKind(k);
      setAmount(toAmountInput(editEntry.amountCents));
      setOccurredAt(toDatetimeLocal(editEntry.occurredAt));
      setAccountId(editEntry.fromAccountId || editEntry.accountId || '');
      setToAccountId(editEntry.toAccountId || '');
      setCategoryId(editEntry.categoryId || '');
      setDescription(editEntry.description);
      setMerchant(editEntry.merchant || '');
      setReference(editEntry.reference || '');
      setRecordSide(editEntry.kind === 'unmatched_out' ? 'out' : editEntry.kind === 'unmatched_in' ? 'in' : 'both');
    } else {
      const defaultAccount = accounts.find((a) => a.type === 'mpesa') || accounts[0];
      setKind(initialKind);
      setAmount('');
      setOccurredAt(toDatetimeLocal());
      setAccountId(defaultAccount?.id || '');
      setToAccountId(accounts.find((a) => a.id !== defaultAccount?.id)?.id || '');
      setCategoryId('');
      setDescription('');
      setMerchant('');
      setReference('');
      setRecordSide('both');
    }
  }, [open, editEntry, initialKind, accounts]);

  if (!open) return null;

  const relevantCategories = categories.filter((c) => c.kind === (kind === 'income' ? 'income' : 'expense'));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const amountCents = parseAmount(amount);
      const payload: EntryInput = {
        kind,
        amountCents,
        occurredAt: new Date(occurredAt).toISOString(),
        description: description.trim() || (kind === 'income' ? 'Income received' : kind === 'expense' ? 'Expense' : 'Account transfer'),
        merchant: merchant.trim() || null,
        reference: reference.trim() || null,
        categoryId: kind === 'transfer' ? null : categoryId || null,
        accountId: kind === 'transfer' && recordSide === 'in' ? undefined : accountId || undefined,
        toAccountId: kind === 'transfer' && recordSide !== 'out' ? (toAccountId || undefined) : undefined,
        recordSide: kind === 'transfer' ? recordSide : undefined,
      };
      setSaving(true);
      const res = await api<{ budgetAlerts: any[]; duplicateReference: boolean }>(
        editEntry ? `/transactions/${editEntry.id}` : '/transactions',
        { method: editEntry ? 'PUT' : 'POST', body: payload },
      );
      onSaved(res.budgetAlerts || [], Boolean(res.duplicateReference));
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={editEntry ? 'Edit transaction' : 'New transaction'}>
        <div className="modal-head">
          <div>
            <h2>{editEntry ? 'Edit transaction' : 'Add transaction'}</h2>
            <p className="muted">Record money moving in, out, or between accounts</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>

        <div className="segmented">
          {(['expense', 'income', 'transfer'] as const).map((k) => (
            <button type="button" key={k} className={`seg-btn ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>
              <Icon name={k === 'income' ? 'arrow-down-left' : k === 'expense' ? 'arrow-up-right' : 'arrows'} size={16} />
              {k[0].toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="form">
          <div className="amount-field">
            <label htmlFor="tx-amount">Amount (KES)</label>
            <div className="amount-input-wrap">
              <span className="currency-prefix">KES</span>
              <input id="tx-amount" type="text" inputMode="decimal" placeholder="0.00" value={amount}
                onChange={(e) => setAmount(e.target.value)} autoFocus required />
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="tx-date">Date & time</label>
              <input id="tx-date" type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} required />
            </div>

            {kind === 'transfer' && recordSide === 'in' ? (
              <div className="field">
                <label htmlFor="tx-to">Money arrived in</label>
                <select id="tx-to" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type}) · {money(a.balanceCents)}</option>)}
                </select>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="tx-account">{kind === 'income' ? 'Received in' : kind === 'expense' ? 'Paid from' : 'Money left from'}</label>
                <select id="tx-account" value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type}) · {money(a.balanceCents)}</option>)}
                </select>
              </div>
            )}

            {kind === 'transfer' && recordSide === 'both' && (
              <div className="field span-2">
                <label htmlFor="tx-to-account">Arrived in</label>
                <select id="tx-to-account" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                  {accounts.filter((a) => a.id !== accountId).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type}) · {money(a.balanceCents)}</option>)}
                </select>
              </div>
            )}
          </div>

          {kind !== 'transfer' && (
            <div className="field">
              <label htmlFor="tx-category">Category</label>
              <select id="tx-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Auto-categorise from description</option>
                {relevantCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}

          {kind === 'transfer' && (
            <div className="field">
              <label>How was this recorded?</label>
              <div className="radio-cards">
                {([
                  ['both', 'Both sides known', 'Create a complete transfer now'],
                  ['out', 'Only left one account', 'Reconcile the arrival later'],
                  ['in', 'Only arrived somewhere', 'Reconcile the source later'],
                ] as const).map(([value, title, hint]) => (
                  <label key={value} className={`radio-card ${recordSide === value ? 'selected' : ''}`}>
                    <input type="radio" name="recordSide" value={value} checked={recordSide === value} onChange={() => setRecordSide(value)} />
                    <strong>{title}</strong><small>{hint}</small>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label htmlFor="tx-desc">Description</label>
              <input id="tx-desc" placeholder={kind === 'expense' ? 'e.g. Groceries at Naivas' : kind === 'income' ? 'e.g. Client payment' : 'e.g. M-Pesa withdrawal'}
                value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="tx-merchant">Merchant / person</label>
              <input id="tx-merchant" placeholder="Optional" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
            </div>
            <div className="field span-2">
              <label htmlFor="tx-ref">M-Pesa / bank reference</label>
              <input id="tx-ref" placeholder="e.g. QGH7X9K2LP (helps match withdrawals)" value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          </div>

          {error && <div className="form-error"><Icon name="alert" size={16} /> {error}</div>}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Icon name="check" size={16} /> {saving ? 'Saving…' : editEntry ? 'Save changes' : 'Save transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
