import { useEffect, useState, type FormEvent } from 'react';
import { api, downloadFile } from '../api';
import type { Category } from '../types';
import { CATEGORY_ICONS, Icon } from '../components/Icons';

interface Props {
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function Settings({ theme, setTheme, notify }: Props) {
  const [currency, setCurrency] = useState('KES');
  const [authEnabled, setAuthEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [catForm, setCatForm] = useState({ name: '', kind: 'expense' as 'expense' | 'income', icon: 'circle' });
  const [catBusy, setCatBusy] = useState(false);

  async function loadCategories() {
    try {
      const d = await api<{ categories: Category[] }>('/categories');
      setCategories(d.categories);
    } catch { /* categories are non-critical */ }
  }

  useEffect(() => {
    api<{ currency: string; authEnabled: boolean }>('/settings')
      .then((d) => { setCurrency(d.currency); setAuthEnabled(d.authEnabled); }).catch(() => {});
    loadCategories();
  }, []);

  async function addCategory(e: FormEvent) {
    e.preventDefault();
    if (!catForm.name.trim()) return;
    setCatBusy(true);
    try {
      await api('/categories', {
        method: 'POST',
        body: { name: catForm.name.trim(), kind: catForm.kind, icon: catForm.icon },
      });
      setCatForm({ name: '', kind: 'expense', icon: 'circle' });
      notify('Category added');
      loadCategories();
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) { notify((err as Error).message, 'error'); }
    finally { setCatBusy(false); }
  }

  async function removeCategory(c: Category) {
    if (!confirm(`Delete the "${c.name}" category?`)) return;
    try {
      await api(`/categories/${c.id}`, { method: 'DELETE' });
      notify('Category deleted');
      loadCategories();
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) { notify((err as Error).message, 'error'); }
  }

  async function loadDemoData() {
    try {
      await api('/data/seed-demo', { method: 'POST', body: {} });
      notify('Demo data loaded — explore away');
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (err) {
      notify((err as Error).message, 'info');
    }
  }

  async function saveCurrency() {
    try {
      await api('/settings', { method: 'PUT', body: { currency } });
      notify('Currency updated');
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function exportBackup() {
    try {
      await downloadFile('/data/export', `akiba-backup-${new Date().toISOString().slice(0, 10)}.json`);
      notify('Full JSON backup downloaded');
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function importBackup(file: File) {
    if (!confirm('Import this backup? Existing records with the same IDs will be replaced.')) return;
    const text = await file.text();
    try {
      const res = await api('/data/import', { method: 'POST', body: JSON.parse(text) });
      notify(res.imported ? 'Backup restored' : 'Import finished');
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function resetData() {
    const phrase = prompt('Type RESET AKIBA to delete all accounts, transactions, and budgets:');
    if (phrase !== 'RESET AKIBA') return;
    setBusy(true);
    try {
      await api('/data/reset', { method: 'POST', body: { confirmation: phrase } });
      notify('All data cleared');
      window.dispatchEvent(new CustomEvent('akiba:refresh'));
    } catch (e) { notify((e as Error).message, 'error'); }
    finally { setBusy(false); }
  }

  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Preferences & data</h1>
          <p className="muted">Your data lives in a local SQLite database — export anytime.</p>
        </div>
      </div>

      <div className="settings-grid">
        <div className="card settings-card">
          <div className="settings-icon"><Icon name="settings" size={19} /></div>
          <h3>Display & currency</h3>
          <p className="muted">Adjust how amounts and the interface appear.</p>
          <div className="form-grid">
            <div className="field"><label htmlFor="set-currency">Currency code</label>
              <input id="set-currency" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
            </div>
            <div className="field"><label htmlFor="set-theme">Appearance</label>
              <select id="set-theme" value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}>
                <option value="light">Light</option><option value="dark">Dark</option>
              </select>
            </div>
          </div>
          <button className="btn btn-primary" onClick={saveCurrency}><Icon name="check" size={15} /> Save preferences</button>
        </div>

        <div className="card settings-card">
          <div className="settings-icon"><Icon name="download" size={19} /></div>
          <h3>Backup & restore</h3>
          <p className="muted">Download a complete JSON snapshot or restore one you saved earlier.</p>
          <div className="settings-actions">
            <button className="btn btn-ghost" onClick={exportBackup}><Icon name="download" size={15} /> Export JSON backup</button>
            <label className="btn btn-ghost file-btn"><Icon name="upload" size={15} /> Import JSON backup
              <input type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} />
            </label>
            <button className="btn btn-ghost" onClick={async () => {
              try { await downloadFile('/transactions/export.csv', 'akiba-transactions.csv'); notify('CSV exported'); }
              catch (e) { notify((e as Error).message, 'error'); }
            }}><Icon name="list" size={15} /> Export transactions CSV</button>
            <button className="btn btn-ghost" onClick={loadDemoData}><Icon name="sparkles" size={15} /> Load demo data</button>
            <p className="field-hint">Fills an empty database with a realistic sample dataset so you can explore every feature. Does nothing once you have transactions.</p>
          </div>
        </div>

        <div className="card settings-card">
          <div className="settings-icon"><Icon name="list" size={19} /></div>
          <h3>Categories</h3>
          <p className="muted">Custom categories for income and expenses. Built-in categories can't be deleted.</p>
          <div className="category-manage-list">
            {categories.length === 0 ? <div className="empty-inline">Loading categories…</div> : categories.map((c) => (
              <div key={c.id} className="category-manage-row">
                <span className="cat-name">
                  <i className="dot" style={{ background: c.color, width: 10, height: 10, borderRadius: 3, display: 'inline-block' }} />
                  <Icon name={CATEGORY_ICONS[c.icon] || 'circle'} size={15} />
                  {c.name}
                </span>
                <span className="cat-kind">{c.kind}</span>
                {!c.isSystem && (
                  <button className="icon-btn small danger" title={`Delete ${c.name}`} onClick={() => removeCategory(c)}>
                    <Icon name="trash" size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={addCategory} className="category-add-form">
            <div className="field"><label htmlFor="new-cat-name">New category</label>
              <input id="new-cat-name" placeholder="e.g. SACCO loan, School fees…" value={catForm.name}
                onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} required />
            </div>
            <div className="form-grid">
              <div className="field"><label htmlFor="new-cat-kind">Type</label>
                <select id="new-cat-kind" value={catForm.kind} onChange={(e) => setCatForm({ ...catForm, kind: e.target.value as 'expense' | 'income' })}>
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </div>
              <div className="field"><label htmlFor="new-cat-icon">Icon</label>
                <select id="new-cat-icon" value={catForm.icon} onChange={(e) => setCatForm({ ...catForm, icon: e.target.value })}>
                  {Object.entries(CATEGORY_ICONS).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
              </div>
            </div>
            <button className="btn btn-primary" disabled={catBusy} type="submit"><Icon name="plus" size={15} /> {catBusy ? 'Adding…' : 'Add category'}</button>
          </form>
        </div>

        <div className="card settings-card">
          <div className="settings-icon"><Icon name="shield" size={19} /></div>
          <h3>Privacy & security</h3>
          <p className="muted">Passcode lock status: <strong>{authEnabled ? 'Enabled' : 'Not configured'}</strong></p>
          <p className="field-hint">Set <code>AKIBA_PASSCODE</code> in your <code>.env</code> file and restart the server to require a passcode for the API and UI.</p>
        </div>

        <div className="card settings-card danger-zone">
          <div className="settings-icon"><Icon name="alert" size={19} /></div>
          <h3>Danger zone</h3>
          <p className="muted">Permanently remove all accounts, transactions, budgets, and reconciliation history.</p>
          <button className="btn btn-danger" onClick={resetData} disabled={busy}><Icon name="trash" size={15} /> Clear all data</button>
        </div>
      </div>

      <div className="card about-card">
        <div className="about-brand"><Icon name="piggy" size={24} /><div><strong>Akiba</strong><span>Smart personal finance tracker · v1.0.0</span></div></div>
        <p>Built for tracking M-Pesa, cash, and bank money in one place. Local-first, double-entry ledger, withdrawal reconciliation, budget pacing, and statistical AI insights. See <code>README.md</code> and <code>docs/</code> for architecture, API reference, and deployment guides.</p>
      </div>
    </div>
  );
}
