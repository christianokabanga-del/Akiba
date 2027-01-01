import { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import type { Account, Category, TransactionEntry } from './types';
import { Icon, type IconName } from './components/Icons';
import { TransactionModal } from './components/TransactionModal';
import { Dashboard } from './pages/Dashboard';
import { Transactions } from './pages/Transactions';
import { Accounts } from './pages/Accounts';
import { Budgets } from './pages/Budgets';
import { Reconcile } from './pages/Reconcile';
import { Insights } from './pages/Insights';
import { Settings } from './pages/Settings';

const NAV: Array<{ id: string; label: string; icon: IconName }> = [
  { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
  { id: 'transactions', label: 'Transactions', icon: 'list' },
  { id: 'accounts', label: 'Accounts', icon: 'wallet' },
  { id: 'budgets', label: 'Budgets', icon: 'target' },
  { id: 'reconcile', label: 'Reconcile', icon: 'link' },
  { id: 'insights', label: 'AI Insights', icon: 'sparkles' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

interface Toast { id: number; message: string; tone: 'success' | 'error' | 'info' }

export default function App() {
  const [page, setPage] = useState('dashboard');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => (localStorage.getItem('akiba_theme') as 'light' | 'dark') || 'light');
  const [lockScreen, setLockScreen] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [lockError, setLockError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKind, setModalKind] = useState<'income' | 'expense' | 'transfer'>('expense');
  const [editEntry, setEditEntry] = useState<TransactionEntry | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const setTheme = useCallback((t: 'light' | 'dark') => {
    setThemeState(t);
    localStorage.setItem('akiba_theme', t);
    document.documentElement.setAttribute('data-theme', t);
  }, []);

  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);

  const refreshMeta = useCallback(() => {
    Promise.all([
      api<{ accounts: Account[] }>('/accounts'),
      api<{ categories: Category[] }>('/categories'),
      api<{ suggestions: unknown[] }>('/reconciliations/suggestions?minScore=60'),
    ]).then(([a, c, s]) => {
      setAccounts(a.accounts);
      setCategories(c.categories);
      setPendingCount(s.suggestions.length);
    }).catch((e) => { if (e.status === 401) setLockScreen(true); });
  }, []);

  useEffect(() => { refreshMeta(); }, [refreshKey, refreshMeta]);

  useEffect(() => {
    const onRefresh = () => setRefreshKey((k) => k + 1);
    const onUnauthorized = () => setLockScreen(true);
    window.addEventListener('akiba:refresh', onRefresh);
    window.addEventListener('akiba:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('akiba:refresh', onRefresh);
      window.removeEventListener('akiba:unauthorized', onUnauthorized);
    };
  }, []);

  function openAdd(kind: 'income' | 'expense' | 'transfer' = 'expense') {
    setEditEntry(null); setModalKind(kind); setModalOpen(true);
  }
  function openEdit(entry: TransactionEntry) {
    const k = entry.kind === 'income' ? 'income' : entry.kind === 'expense' ? 'expense' : 'transfer';
    setEditEntry(entry); setModalKind(k); setModalOpen(true);
  }
  async function deleteEntry(entry: TransactionEntry) {
    if (!confirm('Delete this transaction? If it has two linked sides, both will be removed.')) return;
    try {
      await api(`/transactions/${entry.id}`, { method: 'DELETE' });
      notify('Transaction deleted');
      setRefreshKey((k) => k + 1);
    } catch (e) { notify((e as Error).message, 'error'); }
  }
  async function unmatch(entry: TransactionEntry) {
    try {
      await api('/reconciliations/unmatch', { method: 'POST', body: { groupId: entry.id } });
      notify('Split back into unmatched sides', 'info');
      setRefreshKey((k) => k + 1);
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api<{ token: string }>('/auth/login', { method: 'POST', body: { passcode } });
      setToken(res.token);
      setLockScreen(false); setLockError(''); setPasscode('');
      setRefreshKey((k) => k + 1);
    } catch (err) { setLockError((err as Error).message); }
  }

  if (lockScreen) {
    return (
      <div className="lock-screen">
        <form className="card lock-card" onSubmit={unlock}>
          <div className="brand-lock"><Icon name="lock" size={24} /></div>
          <h1>Akiba is locked</h1>
          <p className="muted">Enter your passcode to view your finances.</p>
          <input type="password" placeholder="Passcode" value={passcode} onChange={(e) => setPasscode(e.target.value)} autoFocus required />
          {lockError && <div className="form-error">{lockError}</div>}
          <button className="btn btn-primary" type="submit">Unlock</button>
          {getToken() === null && <small className="muted">Session expired or passcode required</small>}
        </form>
      </div>
    );
  }

  const nav = (id: string) => { setPage(id); setSidebarOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  return (
    <div className="app-shell">
      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <button className="brand" onClick={() => nav('dashboard')}>
          <span className="brand-mark"><Icon name="piggy" size={22} /></span>
          <span className="brand-text"><strong>Akiba</strong><small>Smart money tracker</small></span>
        </button>
        <nav className="nav-list">
          {NAV.map((item) => (
            <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => nav(item.id)}>
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.id === 'reconcile' && pendingCount > 0 && <span className="nav-badge">{pendingCount}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="sidebar-tip"><Icon name="shield" size={16} /><span>Local-first · your data stays yours</span></div>
          <button className="theme-toggle" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
            <Icon name={theme === 'light' ? 'moon' : 'sun'} size={16} /> {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <button className="icon-btn mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Icon name="menu" size={20} /></button>
          <div className="topbar-title">{NAV.find((n) => n.id === page)?.label}</div>
          <div className="topbar-right">
            {pendingCount > 0 && <button className="icon-btn bell-btn" onClick={() => nav('reconcile')} title={`${pendingCount} suggested matches`}>
              <Icon name="bell" size={18} /><span className="bell-dot" />
            </button>}
            <button className="btn btn-primary btn-sm" onClick={() => openAdd('expense')}><Icon name="plus" size={16} /> New</button>
          </div>
        </header>

        <main className="content">
          {page === 'dashboard' && <Dashboard onNavigate={nav} onAdd={openAdd} onEdit={openEdit}
            onDelete={deleteEntry} onUnmatch={unmatch} accounts={accounts} refreshKey={refreshKey} />}
          {page === 'transactions' && <Transactions accounts={accounts} categories={categories}
            onAdd={openAdd} onEdit={openEdit} onDelete={deleteEntry} onUnmatch={unmatch}
            refreshKey={refreshKey} notify={notify} />}
          {page === 'accounts' && <Accounts accounts={accounts} refreshKey={refreshKey} notify={notify} />}
          {page === 'budgets' && <Budgets categories={categories} refreshKey={refreshKey} notify={notify} />}
          {page === 'reconcile' && <Reconcile accounts={accounts} refreshKey={refreshKey} notify={notify} />}
          {page === 'insights' && <Insights refreshKey={refreshKey} notify={notify} />}
          {page === 'settings' && <Settings theme={theme} setTheme={setTheme} notify={notify} />}
        </main>
      </div>

      <TransactionModal open={modalOpen} accounts={accounts} categories={categories}
        editEntry={editEntry} initialKind={modalKind} onClose={() => setModalOpen(false)}
        onSaved={(alerts, duplicate) => {
          if (duplicate) notify('Heads up: that reference was already used', 'info');
          if (alerts?.length) notify(alerts[0].message, alerts[0].status === 'exceeded' ? 'error' : 'info');
          else notify(editEntry ? 'Transaction updated' : 'Transaction saved');
          setRefreshKey((k) => k + 1);
        }} />

      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <Icon name={t.tone === 'error' ? 'alert' : t.tone === 'info' ? 'info' : 'check'} size={16} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
