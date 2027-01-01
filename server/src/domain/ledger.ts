import type { Db, SqlParam } from '../db/connection.js';
import { nowIso, plain, plainAll, uid } from '../db/connection.js';
import type { EntryKind, LedgerLeg, LegDirection, LegKind, ReconciliationStatus, TransactionEntry } from './types.js';

interface LegRow {
  id: string;
  group_id: string;
  direction: LegDirection;
  account_id: string;
  amount_cents: number;
  occurred_at: string;
  description: string;
  merchant: string | null;
  reference: string | null;
  category_id: string | null;
  leg_kind: LegKind;
  reconciliation_status: ReconciliationStatus;
  created_at: string;
  updated_at: string;
  account_name: string;
  account_type: 'mpesa' | 'cash' | 'bank';
  category_name: string | null;
}

export function mapLeg(row: LegRow): LedgerLeg {
  return {
    id: row.id,
    groupId: row.group_id,
    direction: row.direction,
    accountId: row.account_id,
    amountCents: row.amount_cents,
    occurredAt: row.occurred_at,
    description: row.description,
    merchant: row.merchant,
    reference: row.reference,
    categoryId: row.category_id,
    legKind: row.leg_kind,
    reconciliationStatus: row.reconciliation_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    accountName: row.account_name,
    accountType: row.account_type,
    categoryName: row.category_name ?? undefined,
  };
}

const LEG_SELECT = `
  SELECT t.*, a.name AS account_name, a.type AS account_type, c.name AS category_name
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN categories c ON c.id = t.category_id
`;

export function listLegs(db: Db, where = '', params: SqlParam[] = []): LedgerLeg[] {
  const sql = `${LEG_SELECT} ${where} ORDER BY t.occurred_at DESC, t.created_at DESC`;
  return plainAll<LegRow>(db.prepare(sql).all(...params)).map(mapLeg);
}

export function getLeg(db: Db, id: string): LedgerLeg | null {
  const row = plainAll<LegRow>(db.prepare(`${LEG_SELECT} WHERE t.id = ?`).all(id))[0];
  return row ? mapLeg(row) : null;
}

export function getLegsByGroup(db: Db, groupId: string): LedgerLeg[] {
  return plainAll<LegRow>(db.prepare(`${LEG_SELECT} WHERE t.group_id = ? ORDER BY t.direction DESC`).all(groupId)).map(mapLeg);
}

export function legsToEntry(legs: LedgerLeg[]): TransactionEntry {
  if (legs.length === 0) throw new Error('Cannot build entry from empty legs');
  const sorted = [...legs].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const first = sorted[0];
  const out = sorted.find((l) => l.direction === 'out');
  const inn = sorted.find((l) => l.direction === 'in');

  let kind: EntryKind;
  if (out && inn) kind = 'transfer';
  else if (out?.legKind === 'transfer_out') kind = 'unmatched_out';
  else if (inn?.legKind === 'transfer_in') kind = 'unmatched_in';
  else if (inn) kind = 'income';
  else kind = 'expense';

  const primary = out ?? inn!;
  return {
    id: primary.groupId,
    kind,
    amountCents: primary.amountCents,
    occurredAt: primary.occurredAt,
    description: primary.description,
    merchant: primary.merchant,
    reference: primary.reference,
    categoryId: primary.categoryId,
    categoryName: primary.categoryName ?? (kind === 'transfer' ? 'Transfer' : null),
    accountId: inn && out ? null : primary.accountId,
    fromAccountId: out?.accountId ?? null,
    toAccountId: inn?.accountId ?? null,
    reconciliationStatus: primary.reconciliationStatus,
    legs: sorted,
    createdAt: primary.createdAt,
    updatedAt: primary.updatedAt,
  };
}

export interface ListEntryFilters {
  kind?: string;
  accountId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
  search?: string;
  reconciliationStatus?: string;
  limit?: number;
  offset?: number;
}

export function listEntries(db: Db, filters: ListEntryFilters = {}): { entries: TransactionEntry[]; total: number } {
  const clauses: string[] = [];
  const params: SqlParam[] = [];
  if (filters.accountId) {
    clauses.push('t.account_id = ?');
    params.push(filters.accountId);
  }
  if (filters.categoryId) {
    clauses.push('t.category_id = ?');
    params.push(filters.categoryId);
  }
  if (filters.from) {
    clauses.push('substr(t.occurred_at, 1, 10) >= ?');
    params.push(filters.from.slice(0, 10));
  }
  if (filters.to) {
    clauses.push('substr(t.occurred_at, 1, 10) <= ?');
    params.push(filters.to.slice(0, 10));
  }
  if (filters.reconciliationStatus) {
    clauses.push('t.reconciliation_status = ?');
    params.push(filters.reconciliationStatus);
  }
  if (filters.search) {
    clauses.push('(lower(t.description) LIKE ? OR lower(COALESCE(t.merchant, \'\')) LIKE ? OR lower(COALESCE(t.reference, \'\')) LIKE ? OR lower(a.name) LIKE ?)');
    const q = `%${filters.search.toLowerCase()}%`;
    params.push(q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const legs = listLegs(db, where, params);
  const groups = new Map<string, LedgerLeg[]>();
  for (const leg of legs) {
    const list = groups.get(leg.groupId) ?? [];
    list.push(leg);
    groups.set(leg.groupId, list);
  }
  let entries = [...groups.values()].map(legsToEntry);
  if (filters.kind && filters.kind !== 'all') {
    entries = entries.filter((e) => e.kind === filters.kind);
  }
  entries.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt));
  const total = entries.length;
  const offset = filters.offset ?? 0;
  const limit = filters.limit ?? 200;
  return { entries: entries.slice(offset, offset + limit), total };
}

export function getEntry(db: Db, groupId: string): TransactionEntry | null {
  const legs = getLegsByGroup(db, groupId);
  return legs.length ? legsToEntry(legs) : null;
}

export interface CreateEntryInput {
  kind: 'income' | 'expense' | 'transfer';
  amountCents: number;
  occurredAt: string;
  description: string;
  merchant?: string | null;
  reference?: string | null;
  categoryId?: string | null;
  accountId?: string;
  toAccountId?: string;
  /** For transfers: 'both' creates both legs immediately; 'out'/'in' records one side for later reconciliation. */
  recordSide?: 'both' | 'out' | 'in';
}

interface LegInsert {
  direction: LegDirection;
  accountId: string;
  amountCents: number;
  description: string;
  legKind: LegKind;
  status: ReconciliationStatus;
}

function insertLeg(db: Db, groupId: string, leg: LegInsert, meta: Omit<CreateEntryInput, 'kind'>): string {
  const id = uid('leg');
  const ts = nowIso();
  db.prepare(
    `INSERT INTO transactions (id, group_id, direction, account_id, amount_cents, occurred_at,
      description, merchant, reference, category_id, leg_kind, reconciliation_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    groupId,
    leg.direction,
    leg.accountId,
    leg.amountCents,
    meta.occurredAt,
    leg.description,
    meta.merchant?.trim() || null,
    meta.reference?.trim() || null,
    meta.categoryId || null,
    leg.legKind,
    leg.status,
    ts,
    ts,
  );
  return id;
}

export function createEntry(db: Db, input: CreateEntryInput): TransactionEntry {
  const groupId = uid('grp');
  const meta = {
    amountCents: input.amountCents,
    occurredAt: input.occurredAt,
    description: input.description,
    merchant: input.merchant,
    reference: input.reference,
    categoryId: input.categoryId,
  };
  db.exec('BEGIN');
  try {
    if (input.kind === 'income') {
      if (!input.accountId) throw new Error('accountId is required for income');
      insertLeg(db, groupId, {
        direction: 'in',
        accountId: input.accountId,
        amountCents: input.amountCents,
        description: input.description,
        legKind: 'income',
        status: 'settled',
      }, meta);
    } else if (input.kind === 'expense') {
      if (!input.accountId) throw new Error('accountId is required for expense');
      insertLeg(db, groupId, {
        direction: 'out',
        accountId: input.accountId,
        amountCents: input.amountCents,
        description: input.description,
        legKind: 'expense',
        status: 'settled',
      }, meta);
    } else {
      const side = input.recordSide ?? 'both';
      if (side === 'out') {
        if (!input.accountId) throw new Error('Source accountId is required');
        insertLeg(db, groupId, {
          direction: 'out',
          accountId: input.accountId,
          amountCents: input.amountCents,
          description: input.description,
          legKind: 'transfer_out',
          status: 'unmatched',
        }, meta);
      } else if (side === 'in') {
        const dest = input.toAccountId || input.accountId;
        if (!dest) throw new Error('Destination toAccountId is required');
        insertLeg(db, groupId, {
          direction: 'in',
          accountId: dest,
          amountCents: input.amountCents,
          description: input.description,
          legKind: 'transfer_in',
          status: 'unmatched',
        }, meta);
      } else {
        if (!input.accountId || !input.toAccountId) throw new Error('Both source and destination accounts are required');
        if (input.accountId === input.toAccountId) throw new Error('Source and destination accounts must differ');
        insertLeg(db, groupId, {
          direction: 'out',
          accountId: input.accountId,
          amountCents: input.amountCents,
          description: input.description,
          legKind: 'transfer_out',
          status: 'settled',
        }, meta);
        insertLeg(db, groupId, {
          direction: 'in',
          accountId: input.toAccountId,
          amountCents: input.amountCents,
          description: input.description,
          legKind: 'transfer_in',
          status: 'settled',
        }, meta);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getEntry(db, groupId)!;
}

export function updateEntry(db: Db, groupId: string, input: CreateEntryInput): TransactionEntry | null {
  const existing = getEntry(db, groupId);
  if (!existing) return null;
  const group = groupId;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM transactions WHERE group_id = ?').run(groupId);
    const sameSide = existing.legs.length === 1 ? (existing.legs[0].direction === 'out' ? 'out' : 'in') : undefined;
    const meta = {
      amountCents: input.amountCents,
      occurredAt: input.occurredAt,
      description: input.description,
      merchant: input.merchant,
      reference: input.reference,
      categoryId: input.categoryId,
    };
    if (input.kind === 'income') {
      insertLeg(db, group, { direction: 'in', accountId: input.accountId!, amountCents: input.amountCents, description: input.description, legKind: 'income', status: 'settled' }, meta);
    } else if (input.kind === 'expense') {
      insertLeg(db, group, { direction: 'out', accountId: input.accountId!, amountCents: input.amountCents, description: input.description, legKind: 'expense', status: 'settled' }, meta);
    } else {
      const side = input.recordSide ?? (existing.legs.length === 1 ? sameSide : 'both');
      if (side === 'out') {
        insertLeg(db, group, { direction: 'out', accountId: input.accountId!, amountCents: input.amountCents, description: input.description, legKind: 'transfer_out', status: 'unmatched' }, meta);
      } else if (side === 'in') {
        const dest = input.toAccountId || input.accountId!;
        insertLeg(db, group, { direction: 'in', accountId: dest, amountCents: input.amountCents, description: input.description, legKind: 'transfer_in', status: 'unmatched' }, meta);
      } else {
        insertLeg(db, group, { direction: 'out', accountId: input.accountId!, amountCents: input.amountCents, description: input.description, legKind: 'transfer_out', status: 'settled' }, meta);
        insertLeg(db, group, { direction: 'in', accountId: input.toAccountId!, amountCents: input.amountCents, description: input.description, legKind: 'transfer_in', status: 'settled' }, meta);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getEntry(db, group)!;
}

export function deleteEntry(db: Db, groupId: string): boolean {
  const res = db.prepare('DELETE FROM transactions WHERE group_id = ?').run(groupId);
  return res.changes > 0;
}

export interface BalancePoint {
  date: string;
  balanceCents: number;
  accountId?: string;
}

/** Daily ending balance for an account (or all accounts combined). */
export function getBalanceHistory(db: Db, accountId?: string, days = 30): BalancePoint[] {
  const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  const params: SqlParam[] = [since];
  let accountClause = '';
  if (accountId) {
    accountClause = ' AND account_id = ?';
    params.push(accountId);
  }
  const rows = plainAll<{ date: string; delta: number }>(
    db
      .prepare(
        `SELECT substr(occurred_at, 1, 10) AS date,
                SUM(CASE WHEN direction = 'in' THEN amount_cents ELSE -amount_cents END) AS delta
         FROM transactions
         WHERE substr(occurred_at, 1, 10) >= ?${accountClause}
         GROUP BY substr(occurred_at, 1, 10)
         ORDER BY date`,
      )
      .all(...params),
  );
  const openingTotal = accountId
    ? (plain<{ opening_balance_cents: number }>(db.prepare('SELECT opening_balance_cents FROM accounts WHERE id = ?').get(accountId))?.opening_balance_cents ?? 0)
    : plainAll<{ opening_balance_cents: number }>(db.prepare('SELECT opening_balance_cents FROM accounts').all()).reduce((s, r) => s + r.opening_balance_cents, 0);

  const prior = plain<{ delta: number }>(
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_cents ELSE -amount_cents END), 0) AS delta
         FROM transactions WHERE substr(occurred_at, 1, 10) < ?${accountClause}`,
      )
      .get(...params),
  );
  let running = openingTotal + (prior?.delta ?? 0);
  const points: BalancePoint[] = [];
  const byDate = new Map(rows.map((r) => [r.date, r.delta]));
  const start = new Date(`${since}T00:00:00Z`);
  const end = new Date();
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    running += byDate.get(date) ?? 0;
    points.push({ date, balanceCents: running, accountId });
  }
  return points;
}

/** Detect duplicate references to warn on repeated imports / double entry. */
export function findDuplicateReference(db: Db, reference: string | null | undefined, excludeGroupId?: string): boolean {
  if (!reference?.trim()) return false;
  const row = plain<{ group_id: string }>(
    db.prepare('SELECT group_id FROM transactions WHERE lower(reference) = lower(?) LIMIT 1').get(reference.trim()),
  );
  return Boolean(row && row.group_id !== excludeGroupId);
}
