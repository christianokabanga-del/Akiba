import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Account, LedgerLeg, MatchSuggestion, Reconciliation } from '../types';
import { formatDateTime, money, parseAmount } from '../utils';
import { Icon } from '../components/Icons';

interface Props {
  accounts: Account[];
  refreshKey: number;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function Reconcile({ accounts, refreshKey, notify }: Props) {
  const [suggestions, setSuggestions] = useState<MatchSuggestion[]>([]);
  const [unmatched, setUnmatched] = useState<{ outflows: LedgerLeg[]; inflows: LedgerLeg[]; ignored: LedgerLeg[] }>({ outflows: [], inflows: [], ignored: [] });
  const [history, setHistory] = useState<Reconciliation[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickFor, setQuickFor] = useState<LedgerLeg | null>(null);
  const [quickAccount, setQuickAccount] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickDesc, setQuickDesc] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [s, u, h] = await Promise.all([
        api<{ suggestions: MatchSuggestion[] }>('/reconciliations/suggestions?minScore=30'),
        api<typeof unmatched>('/reconciliations/unmatched'),
        api<{ reconciliations: Reconciliation[] }>('/reconciliations?status=confirmed'),
      ]);
      setSuggestions(s.suggestions);
      setUnmatched(u);
      setHistory(h.reconciliations);
    } catch (e) { notify((e as Error).message, 'error'); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [refreshKey]);

  function refresh() { window.dispatchEvent(new CustomEvent('akiba:refresh')); load(); }

  async function confirm(s: MatchSuggestion) {
    try {
      await api('/reconciliations/confirm', {
        method: 'POST', body: { outLegId: s.outLeg.id, inLegId: s.inLeg.id, score: s.score, reasons: s.reasons },
      });
      notify(`Reconciled ${money(s.outLeg.amountCents)} — ${s.outLeg.accountName} → ${s.inLeg.accountName}`);
      refresh();
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function dismiss(s: MatchSuggestion) {
    await api('/reconciliations/dismiss', { method: 'POST', body: { outLegId: s.outLeg.id, inLegId: s.inLeg.id } });
    notify('Pair dismissed', 'info');
    refresh();
  }

  async function autoConfirm() {
    try {
      const res = await api('/reconciliations/auto-confirm', { method: 'POST', body: { minScore: 85 } });
      notify(`Auto-confirmed ${res.confirmed} high-confidence ${res.confirmed === 1 ? 'pair' : 'pairs'}`);
      refresh();
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  async function ignoreLeg(leg: LedgerLeg, ignored: boolean) {
    await api('/reconciliations/ignore', { method: 'POST', body: { legId: leg.id, ignored } });
    notify(ignored ? 'Marked as intentionally one-sided' : 'Restored to unmatched queue', 'info');
    refresh();
  }

  function openQuick(leg: LedgerLeg) {
    const dest = accounts.find((a) => a.id !== leg.accountId && (leg.accountType !== 'cash' ? a.type === 'cash' : a.type !== 'cash')) || accounts.find((a) => a.id !== leg.accountId);
    setQuickFor(leg);
    setQuickAccount(dest?.id || '');
    setQuickAmount((leg.amountCents / 100).toFixed(2));
    setQuickDesc(leg.direction === 'out' ? `Cash received from ${leg.accountName}` : `Sent from ${leg.accountName}`);
  }

  async function saveQuick() {
    if (!quickFor || !quickAccount) return;
    try {
      await api('/transactions', {
        method: 'POST',
        body: {
          kind: 'transfer',
          toAccountId: quickFor.direction === 'out' ? quickAccount : undefined,
          accountId: quickFor.direction === 'in' ? quickAccount : undefined,
          recordSide: quickFor.direction === 'out' ? 'in' : 'out',
          amountCents: parseAmount(quickAmount),
          occurredAt: quickFor.occurredAt,
          description: quickDesc,
          reference: quickFor.reference,
        },
      });
      notify('Other side recorded — check suggested matches');
      setQuickFor(null);
      refresh();
    } catch (e) { notify((e as Error).message, 'error'); }
  }

  const highCount = suggestions.filter((s) => s.confidence === 'high').length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Reconciliation</p>
          <h1>Match withdrawals across accounts</h1>
          <p className="muted">See exactly when cash left your M-Pesa or bank and showed up in your wallet — or vice versa.</p>
        </div>
        {highCount > 0 && <button className="btn btn-primary" onClick={autoConfirm}><Icon name="zap" size={16} /> Auto-confirm {highCount} high-confidence</button>}
      </div>

      <div className="recon-explainer card">
        <Icon name="info" size={18} />
        <div><strong>How it works</strong><p>Record one side of a withdrawal (e.g. M-Pesa agent debit) and the other side when you notice the cash. Akiba scores candidate pairs by exact/near amount (allowing for agent fees), time proximity, account type flow, and shared reference codes. Confirm a pair and the two legs become a single reconciled transfer.</p></div>
      </div>

      {loading ? <div className="loading-state"><div className="spinner" /> Analysing unmatched legs…</div> : (
        <>
          <div className="section-head"><h2>Suggested matches <span className="count-pill">{suggestions.length}</span></h2></div>
          {suggestions.length === 0 ? (
            <div className="card empty-state"><Icon name="check" size={30} /><h3>All caught up</h3><p>No unmatched pairs to reconcile right now.</p></div>
          ) : (
            <div className="suggestion-list">
              {suggestions.map((s) => (
                <div key={s.id} className="card suggestion-card">
                  <div className="suggestion-head">
                    <span className={`confidence-badge confidence-${s.confidence}`}><Icon name="sparkles" size={14} /> {s.score}% · {s.confidence} confidence</span>
                    <span className="muted">{s.amountDeltaCents === 0 ? 'Exact amount' : `${money(s.amountDeltaCents)} difference (fee)`} · {s.hoursApart}h apart</span>
                  </div>
                  <div className="leg-pair">
                    <div className="leg-box">
                      <span className="leg-label"><Icon name="arrow-up-right" size={14} /> Left {s.outLeg.accountName}</span>
                      <strong>{money(s.outLeg.amountCents)}</strong>
                      <small>{s.outLeg.description} · {formatDateTime(s.outLeg.occurredAt)}</small>
                      {s.outLeg.reference && <code>{s.outLeg.reference}</code>}
                    </div>
                    <div className="leg-arrow"><Icon name="arrow-up-right" size={20} /></div>
                    <div className="leg-box">
                      <span className="leg-label"><Icon name="arrow-down-left" size={14} /> Arrived in {s.inLeg.accountName}</span>
                      <strong>{money(s.inLeg.amountCents)}</strong>
                      <small>{s.inLeg.description} · {formatDateTime(s.inLeg.occurredAt)}</small>
                      {s.inLeg.reference && <code>{s.inLeg.reference}</code>}
                    </div>
                  </div>
                  <div className="reasons">{s.reasons.map((r, i) => <span key={i} className="reason-chip">{r}</span>)}</div>
                  <div className="suggestion-actions">
                    <button className="btn btn-primary" onClick={() => confirm(s)}><Icon name="check" size={15} /> Confirm match</button>
                    <button className="btn btn-ghost" onClick={() => dismiss(s)}>Not a match</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="unmatched-grid">
            <div className="card">
              <div className="card-head"><div><h3>Unmatched outflows</h3><p className="muted">Money that left an account</p></div></div>
              {unmatched.outflows.length === 0 ? <div className="empty-inline">None</div> : unmatched.outflows.map((l) => (
                <div key={l.id} className="unmatched-row">
                  <div><strong>{money(l.amountCents)}</strong><small>{l.accountName} · {formatDateTime(l.occurredAt)}</small><div className="muted small">{l.description}{l.reference ? ` · ${l.reference}` : ''}</div></div>
                  <div className="row-actions">
                    <button className="btn btn-ghost small-btn" onClick={() => openQuick(l)}>Add other side</button>
                    <button className="icon-btn small" title="Mark intentionally one-sided" onClick={() => ignoreLeg(l, true)}><Icon name="x" size={15} /></button>
                  </div>
                </div>
              ))}
            </div>
            <div className="card">
              <div className="card-head"><div><h3>Unmatched inflows</h3><p className="muted">Money that arrived somewhere</p></div></div>
              {unmatched.inflows.length === 0 ? <div className="empty-inline">None</div> : unmatched.inflows.map((l) => (
                <div key={l.id} className="unmatched-row">
                  <div><strong>{money(l.amountCents)}</strong><small>{l.accountName} · {formatDateTime(l.occurredAt)}</small><div className="muted small">{l.description}{l.reference ? ` · ${l.reference}` : ''}</div></div>
                  <div className="row-actions">
                    <button className="btn btn-ghost small-btn" onClick={() => openQuick(l)}>Add other side</button>
                    <button className="icon-btn small" title="Mark intentionally one-sided" onClick={() => ignoreLeg(l, true)}><Icon name="x" size={15} /></button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {quickFor && (
            <div className="card quick-panel">
              <div className="card-head">
                <div><h3>Record the missing side</h3><p className="muted">For {money(quickFor.amountCents)} on {formatDateTime(quickFor.occurredAt)} from {quickFor.accountName}</p></div>
                <button className="icon-btn" onClick={() => setQuickFor(null)}><Icon name="x" /></button>
              </div>
              <div className="quick-form">
                <div className="field"><label>Other account</label>
                  <select value={quickAccount} onChange={(e) => setQuickAccount(e.target.value)}>
                    {accounts.filter((a) => a.id !== quickFor.accountId).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
                  </select>
                </div>
                <div className="field"><label>Amount (KES)</label><input value={quickAmount} onChange={(e) => setQuickAmount(e.target.value)} /></div>
                <div className="field"><label>Description</label><input value={quickDesc} onChange={(e) => setQuickDesc(e.target.value)} /></div>
                <button className="btn btn-primary" onClick={saveQuick}><Icon name="plus" size={15} /> Record</button>
              </div>
            </div>
          )}

          {unmatched.ignored.length > 0 && (
            <div className="card">
              <div className="card-head"><div><h3>Intentionally one-sided</h3><p className="muted">Hidden from match suggestions</p></div></div>
              {unmatched.ignored.map((l) => (
                <div key={l.id} className="unmatched-row">
                  <div><strong>{money(l.amountCents)}</strong><small>{l.accountName} · {l.description}</small></div>
                  <button className="btn btn-ghost small-btn" onClick={() => ignoreLeg(l, false)}>Restore</button>
                </div>
              ))}
            </div>
          )}

          {history.length > 0 && (
            <div className="card">
              <div className="card-head"><div><h3>Reconciliation history</h3><p className="muted">{history.length} confirmed {history.length === 1 ? 'match' : 'matches'}</p></div></div>
              <div className="history-list">
                {history.slice(0, 8).map((r) => (
                  <div key={r.id} className="history-row"><Icon name="link" size={15} /><span>Confirmed match · score {r.score}% · {formatDateTime(r.createdAt)}</span><span className="muted">{r.reasons.slice(0, 2).join(' · ')}</span></div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
