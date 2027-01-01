import type { Db } from '../db/connection.js';
import { nowIso, plain, plainAll, uid } from '../db/connection.js';
import type { Account, AccountType } from './types.js';

interface AccountRow {
  id: string;
  name: string;
  type: AccountType;
  institution: string | null;
  account_ref: string | null;
  opening_balance_cents: number;
  currency: string;
  color: string;
  is_archived: number;
  created_at: string;
  updated_at: string;
}

const TYPE_COLORS: Record<AccountType, string> = {
  mpesa: '#22c55e',
  cash: '#f59e0b',
  bank: '#3b82f6',
};

function mapAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    institution: row.institution,
    accountRef: row.account_ref,
    openingBalanceCents: row.opening_balance_cents,
    currency: row.currency,
    color: row.color,
    isArchived: Boolean(row.is_archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface AccountCreateInput {
  name: string;
  type: AccountType;
  institution?: string | null;
  accountRef?: string | null;
  openingBalanceCents?: number;
  currency?: string;
  color?: string;
}

export function listAccounts(db: Db, includeArchived = false): Account[] {
  const rows = includeArchived
    ? plainAll<AccountRow>(db.prepare('SELECT * FROM accounts ORDER BY is_archived, type, name').all())
    : plainAll<AccountRow>(db.prepare('SELECT * FROM accounts WHERE is_archived = 0 ORDER BY type, name').all());

  const totals = plainAll<{ account_id: string; total_in: number; total_out: number }>(
    db
      .prepare(
        `SELECT account_id,
                COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_cents ELSE 0 END), 0) AS total_in,
                COALESCE(SUM(CASE WHEN direction = 'out' THEN amount_cents ELSE 0 END), 0) AS total_out
         FROM transactions GROUP BY account_id`,
      )
      .all(),
  );
  const byId = new Map(totals.map((t) => [t.account_id, t]));

  return rows.map((row) => {
    const acc = mapAccount(row);
    const t = byId.get(acc.id);
    acc.totalInCents = t?.total_in ?? 0;
    acc.totalOutCents = t?.total_out ?? 0;
    acc.balanceCents = acc.openingBalanceCents + acc.totalInCents - acc.totalOutCents;
    return acc;
  });
}

export function getAccount(db: Db, id: string): Account | null {
  const row = plain<AccountRow>(db.prepare('SELECT * FROM accounts WHERE id = ?').get(id));
  if (!row) return null;
  const acc = mapAccount(row);
  const t = plain<{ total_in: number; total_out: number }>(
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_cents ELSE 0 END), 0) AS total_in,
                COALESCE(SUM(CASE WHEN direction = 'out' THEN amount_cents ELSE 0 END), 0) AS total_out
         FROM transactions WHERE account_id = ?`,
      )
      .get(id),
  );
  acc.totalInCents = t?.total_in ?? 0;
  acc.totalOutCents = t?.total_out ?? 0;
  acc.balanceCents = acc.openingBalanceCents + acc.totalInCents - acc.totalOutCents;
  return acc;
}

export function createAccount(db: Db, input: AccountCreateInput): Account {
  const id = uid('acc');
  const ts = nowIso();
  db.prepare(
    `INSERT INTO accounts (id, name, type, institution, account_ref, opening_balance_cents,
                           currency, color, is_archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    id,
    input.name.trim(),
    input.type,
    input.institution?.trim() || null,
    input.accountRef?.trim() || null,
    Math.round(input.openingBalanceCents ?? 0),
    (input.currency || 'KES').toUpperCase(),
    input.color || TYPE_COLORS[input.type],
    ts,
    ts,
  );
  return getAccount(db, id)!;
}

export function updateAccount(db: Db, id: string, input: Partial<AccountCreateInput> & { isArchived?: boolean }): Account | null {
  const existing = getAccount(db, id);
  if (!existing) return null;
  db.prepare(
    `UPDATE accounts SET name = ?, type = ?, institution = ?, account_ref = ?,
       opening_balance_cents = ?, currency = ?, color = ?, is_archived = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    input.name?.trim() ?? existing.name,
    input.type ?? existing.type,
    input.institution !== undefined ? input.institution?.trim() || null : existing.institution,
    input.accountRef !== undefined ? input.accountRef?.trim() || null : existing.accountRef,
    input.openingBalanceCents !== undefined ? Math.round(input.openingBalanceCents) : existing.openingBalanceCents,
    input.currency?.toUpperCase() ?? existing.currency,
    input.color ?? existing.color,
    input.isArchived !== undefined ? Number(input.isArchived) : Number(existing.isArchived),
    nowIso(),
    id,
  );
  return getAccount(db, id);
}

export function deleteAccount(db: Db, id: string): boolean {
  const res = db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  return res.changes > 0;
}
