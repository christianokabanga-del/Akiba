import type { Account, TransactionEntry } from '../types';
import { money, relativeDay } from '../utils';
import { Icon, type IconName } from './Icons';

interface Props {
  entry: TransactionEntry;
  accounts: Account[];
  onEdit?: (entry: TransactionEntry) => void;
  onDelete?: (entry: TransactionEntry) => void;
  onUnmatch?: (entry: TransactionEntry) => void;
}

function iconFor(entry: TransactionEntry): { name: IconName; cls: string } {
  if (entry.kind === 'income') return { name: 'arrow-down-left', cls: 'tx-icon income' };
  if (entry.kind === 'transfer') return { name: 'arrows', cls: 'tx-icon transfer' };
  if (entry.kind === 'unmatched_out' || entry.kind === 'unmatched_in') return { name: 'link', cls: 'tx-icon pending' };
  return { name: 'arrow-up-right', cls: 'tx-icon expense' };
}

export function TransactionRow({ entry, accounts, onEdit, onDelete, onUnmatch }: Props) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const icon = iconFor(entry);
  const from = entry.fromAccountId ? byId.get(entry.fromAccountId)?.name : entry.accountId ? byId.get(entry.accountId)?.name : null;
  const to = entry.toAccountId ? byId.get(entry.toAccountId)?.name : null;
  const isIncome = entry.kind === 'income';
  const amountPrefix = isIncome ? '+' : entry.kind === 'expense' ? '−' : '';

  let subtitle = entry.categoryName || 'Uncategorised';
  if (entry.kind === 'transfer') subtitle = `${from} → ${to}`;
  else if (entry.kind === 'unmatched_out') subtitle = `${from} · awaiting arrival`;
  else if (entry.kind === 'unmatched_in') subtitle = `${to ?? from} · awaiting source`;
  else subtitle = `${subtitle} · ${from}`;

  return (
    <div className="tx-row">
      <div className={icon.cls}><Icon name={icon.name} size={18} /></div>
      <div className="tx-main">
        <div className="tx-title">
          <span>{entry.description || 'Untitled transaction'}</span>
          {(entry.kind === 'unmatched_out' || entry.kind === 'unmatched_in') && <span className="badge badge-warning">Unmatched</span>}
          {entry.kind === 'transfer' && onUnmatch && <button className="badge badge-neutral badge-btn" onClick={() => onUnmatch(entry)} title="Split back into unmatched sides">Reconciled</button>}
          {entry.reference && <span className="tx-ref">{entry.reference}</span>}
        </div>
        <div className="tx-sub">{subtitle}</div>
      </div>
      <div className="tx-right">
        <div className={`tx-amount ${isIncome ? 'positive' : entry.kind === 'expense' ? 'negative' : ''}`}>
          {amountPrefix}{money(entry.amountCents)}
        </div>
        <div className="tx-date">{relativeDay(entry.occurredAt)}</div>
      </div>
      {(onEdit || onDelete) && (
        <div className="tx-actions">
          {onEdit && <button className="icon-btn small" title="Edit" onClick={() => onEdit(entry)}><Icon name="edit" size={15} /></button>}
          {onDelete && <button className="icon-btn small danger" title="Delete" onClick={() => onDelete(entry)}><Icon name="trash" size={15} /></button>}
        </div>
      )}
    </div>
  );
}
