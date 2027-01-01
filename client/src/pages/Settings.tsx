import { useEffect, useState } from 'react';
import { api, downloadFile } from '../api';
import { Icon } from '../components/Icons';

interface Props {
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function Settings({ theme, setTheme, notify }: Props) {
  const [currency, setCurrency] = useState('KES');
  const [authEnabled, setAuthEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ currency: string; authEnabled: boolean }>('/settings')
      .then((d) => { setCurrency(d.currency); setAuthEnabled(d.authEnabled); }).catch(() => {});
  }, []);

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
          </div>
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
