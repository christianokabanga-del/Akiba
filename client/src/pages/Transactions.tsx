import { useEffect, useState } from 'react';
import { api, downloadFile } from '../api';
import type { Account, Category, TransactionEntry } from '../types';
import { money } from '../utils';
import { TransactionRow } from '../components/TransactionRow';
import { Icon } from '../components/Icons';

interface Props {
  accounts: Account[];
  categories: Category[];
  onAdd: (kind: 'income' | 'expense' | 'transfer') => void;
  onEdit: (entry: TransactionEntry) => void;
  onDelete: (entry: TransactionEntry) => void;
  onUnmatch: (entry: TransactionEntry) => void;
  refreshKey: number;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function Transactions({ accounts, categories, onAdd, onEdit, onDelete, onUnmatch, refreshKey, notify }: Props) {
  const [entries, setEntries] = useState<TransactionEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [limit, setLimit] = useState(60);
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ limit: String(limit) });
    if (search) params.set('search', search);
    if (kind !== 'all') params.set('kind', kind);
    if (accountId) params.set('accountId', accountId);
    if (categoryId) params.set('categoryId', categoryId);
    setLoading(true);
    api<{ entries: TransactionEntry[]; total: number }>(`/transactions?${params}`)
      .then((d) => { if (alive) { setEntries(d.entries); setTotal(d.total); } })
      .catch((e) => notify(e.message, 'error'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [search, kind, accountId, categoryId, limit, refreshKey, notify]);

  async function handleExport() {
    try {
      await downloadFile('/transactions/export.csv', 'akiba-transactions.csv');
      notify('CSV exported');
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function handleFile(file: File) {
    const text = await file.text();
    setCsvText(text);
    try {
      const res = await api('/transactions/import', {
        method: 'POST', body: { csv: text, dryRun: true, defaultAccountId: accounts[0]?.id },
      });
      setPreview(res);
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function handleImport() {
    if (!csvText) return;
    setImporting(true);
    try {
      const res = await api('/transactions/import', {
        method: 'POST', body: { csv: csvText, dryRun: false, defaultAccountId: accounts[0]?.id },
      });
      notify(`Imported ${res.imported} of ${res.totalRows} rows`);
      setShowImport(false); setPreview(null); setCsvText('');
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (e) { notify((e as Error).message, 'error'); }
    finally { setImporting(false); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Ledger</p>
          <h1>Transactions</h1>
          <p className="muted">{total} {total === 1 ? 'entry' : 'entries'} · income, expenses & transfers</p>
        </div>
        <div className="head-actions">
          <button className="btn btn-ghost" onClick={() => setShowImport((v) => !v)}><Icon name="upload" size={16} /> Import CSV</button>
          <button className="btn btn-ghost" onClick={handleExport}><Icon name="download" size={16} /> Export</button>
          <button className="btn btn-primary" onClick={() => onAdd('expense')}><Icon name="plus" size={17} /> Add</button>
        </div>
      </div>

      {showImport && (
        <div className="card import-panel">
          <div className="card-head"><div><h3>Import transactions from CSV</h3><p className="muted">Columns: date, type, account, to_account, category, amount, description, merchant, reference</p></div>
            <button className="btn btn-ghost" onClick={() => { setShowImport(false); setPreview(null); }}>Close</button>
          </div>
          <label className="file-drop">
            <Icon name="upload" size={22} />
            <span>Choose a .csv file (M-Pesa export or custom)</span>
            <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
          </label>
          {preview && (
            <div className="import-preview">
              <p><strong>{preview.totalRows}</strong> rows detected · <strong>{preview.preview.filter((r: any) => r.status === 'ok').length}</strong> valid · duplicates skipped automatically</p>
              <div className="preview-list">
                {preview.preview.slice(0, 8).map((r: any) => (
                  <div key={r.row} className={`preview-row ${r.status}`}>
                    <span>Row {r.row}</span>
                    <span>{r.description || r.reason}</span>
                    <span>{r.amountCents ? money(r.amountCents) : ''}</span>
                    <span className="badge">{r.status}</span>
                  </div>
                ))}
              </div>
              <button className="btn btn-primary" disabled={importing} onClick={handleImport}>
                <Icon name="check" size={16} /> {importing ? 'Importing…' : 'Confirm import'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="card filter-bar">
        <div className="search-box">
          <Icon name="search" size={17} />
          <input placeholder="Search description, merchant, reference, account…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter by type">
          <option value="all">All types</option>
          <option value="income">Income</option>
          <option value="expense">Expenses</option>
          <option value="transfer">Transfers</option>
          <option value="unmatched_out">Unmatched outflows</option>
          <option value="unmatched_in">Unmatched inflows</option>
        </select>
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Filter by account">
          <option value="">All accounts</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      <div className="card">
        {loading ? <div className="loading-state"><div className="spinner" /> Loading ledger…</div>
          : entries.length === 0 ? <div className="empty-state">No transactions match your filters.</div>
          : <div className="tx-list">{entries.map((e) => (
              <TransactionRow key={e.id} entry={e} accounts={accounts}
                onEdit={onEdit} onDelete={onDelete} onUnmatch={onUnmatch} />
            ))}</div>}
        {entries.length < total && (
          <div className="list-footer">
            <button className="btn btn-ghost" onClick={() => setLimit((n) => n + 60)}>Load more ({total - entries.length} remaining)</button>
          </div>
        )}
      </div>
    </div>
  );
}
