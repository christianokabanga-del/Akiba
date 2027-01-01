import { useEffect, useState } from 'react';
import { api } from '../api';
import type { InsightsResponse } from '../types';
import { money } from '../utils';
import { Icon } from '../components/Icons';

interface Props {
  refreshKey: number;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const TYPE_ICONS: Record<string, 'sparkles' | 'alert' | 'piggy' | 'target' | 'link' | 'trending'> = {
  pattern: 'trending', anomaly: 'alert', saving: 'piggy', budget: 'target',
  reconciliation: 'link', cashflow: 'trending',
};

export function Insights({ refreshKey, notify }: Props) {
  const [data, setData] = useState<InsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  async function load() {
    setLoading(true);
    try { setData(await api<InsightsResponse>('/insights')); }
    catch (e) { notify((e as Error).message, 'error'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [refreshKey]);

  async function dismiss(key: string) {
    await api('/insights/dismiss', { method: 'POST', body: { key } });
    notify('Insight dismissed', 'info');
    load();
  }

  async function clearDismissals() {
    await api('/insights/clear-dismissals', { method: 'POST' });
    notify('All insights restored');
    load();
  }

  const visible = (data?.insights || []).filter((i) => filter === 'all' || i.severity === filter || i.type === filter);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow"><Icon name="sparkles" size={13} /> Akiba Intelligence</p>
          <h1>Insights & money coaching</h1>
          <p className="muted">Spending patterns, unusual transactions, and practical ways to save.</p>
        </div>
        <div className="head-actions">
          <button className="btn btn-ghost" onClick={clearDismissals}>Restore dismissed</button>
          <button className="btn btn-primary" onClick={load}><Icon name="refresh" size={16} /> Refresh</button>
        </div>
      </div>

      {loading || !data ? <div className="loading-state"><div className="spinner" /> Analysing your ledger…</div> : (
        <>
          <div className="summary-row">
            <div className="card summary-tile"><span className="card-label">Insights generated</span><strong>{data.summary.totalInsights}</strong></div>
            <div className="card summary-tile"><span className="card-label">Critical / warnings</span><strong className="warning-text">{data.summary.critical} / {data.summary.warnings}</strong></div>
            <div className="card summary-tile"><span className="card-label">Potential monthly savings</span><strong className="positive">{money(data.summary.potentialMonthlySavingsCents)}</strong></div>
            <div className="card summary-tile"><span className="card-label">Engine</span><strong className="engine-label">{data.engine === 'llm-enhanced' ? 'Statistical + AI' : 'Offline statistical'}</strong></div>
          </div>

          <div className="filter-chips">
            {['all', 'critical', 'warning', 'positive', 'info', 'saving', 'anomaly', 'budget'].map((f) => (
              <button key={f} className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                {f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="card empty-state"><Icon name="sparkles" size={30} /><h3>Nothing to show</h3><p>No insights match this filter right now.</p></div>
          ) : (
            <div className="insight-grid">
              {visible.map((i) => (
                <div key={i.key} className={`card insight-card insight-${i.severity}`}>
                  <div className="insight-card-head">
                    <span className={`insight-type-icon severity-${i.severity}`}><Icon name={TYPE_ICONS[i.type] || 'sparkles'} size={17} /></span>
                    <span className={`status-chip status-${i.severity === 'critical' ? 'exceeded' : i.severity === 'warning' ? 'warning' : 'safe'}`}>{i.severity}</span>
                    <span className="confidence-text">{Math.round(i.confidence * 100)}% confidence</span>
                    <button className="icon-btn small" title="Dismiss insight" onClick={() => dismiss(i.key)}><Icon name="x" size={14} /></button>
                  </div>
                  <h3>{i.title}</h3>
                  <p>{i.body}</p>
                  <div className="insight-action"><Icon name="zap" size={14} /><span>{i.action}</span></div>
                </div>
              ))}
            </div>
          )}

          <div className="card privacy-note">
            <Icon name="shield" size={18} />
            <div>
              <strong>How Akiba Intelligence works</strong>
              <p>By default every insight is computed locally on your device using robust statistics (MAD-based anomaly detection, burn-rate projections, category and cashflow analysis) — your financial data never leaves this app. Optionally set <code>AKIBA_LLM_API_KEY</code> to add natural-language coaching from an OpenAI-compatible model using aggregated numbers only.</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
