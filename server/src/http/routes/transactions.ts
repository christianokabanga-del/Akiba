import { Router } from 'express';
import { getDb, nowIso } from '../../db/connection.js';
import { listAccounts, getAccount } from '../../domain/accounts.js';
import { resolveCategory } from '../../domain/categories.js';
import { getBudgetAlerts } from '../../domain/budgets.js';
import {
  createEntry, deleteEntry, findDuplicateReference, getEntry,
  listEntries, updateEntry,
} from '../../domain/ledger.js';
import { fromCents, toCents } from '../../domain/money.js';
import { entrySchema, importCsvSchema, normalizeDate } from '../validation.js';
import { csvEscape, httpError, parseCsv } from '../helpers.js';

export const transactionsRouter = Router();

transactionsRouter.get('/', (req, res) => {
  const filters = {
    kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
    accountId: typeof req.query.accountId === 'string' ? req.query.accountId : undefined,
    categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
    from: typeof req.query.from === 'string' ? req.query.from : undefined,
    to: typeof req.query.to === 'string' ? req.query.to : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    reconciliationStatus: typeof req.query.reconciliationStatus === 'string' ? req.query.reconciliationStatus : undefined,
    limit: Math.min(1000, Math.max(1, Number(req.query.limit) || 200)),
    offset: Math.max(0, Number(req.query.offset) || 0),
  };
  const result = listEntries(getDb(), filters);
  res.json({ ...result, budgetAlerts: getBudgetAlerts(getDb()) });
});

transactionsRouter.get('/export.csv', (req, res) => {
  const { entries } = listEntries(getDb(), { limit: 10000 });
  const accounts = new Map(listAccounts(getDb(), true).map((a) => [a.id, a.name]));
  const header = ['date', 'type', 'account', 'to_account', 'category', 'amount', 'description', 'merchant', 'reference', 'reconciliation_status'];
  const lines = [header.join(',')];
  for (const e of entries) {
    lines.push([
      e.occurredAt,
      e.kind,
      e.fromAccountId ? accounts.get(e.fromAccountId) : e.accountId ? accounts.get(e.accountId) : '',
      e.toAccountId ? accounts.get(e.toAccountId) : '',
      e.categoryName ?? '',
      fromCents(e.amountCents).toFixed(2),
      e.description,
      e.merchant ?? '',
      e.reference ?? '',
      e.reconciliationStatus,
    ].map(csvEscape).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="akiba-transactions-${nowIso().slice(0, 10)}.csv"`);
  res.send(lines.join('\n'));
});

transactionsRouter.post('/import', (req, res) => {
  const parsed = importCsvSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid CSV payload');
  const db = getDb();
  const accounts = listAccounts(db, true);
  const byName = new Map(accounts.map((a) => [a.name.toLowerCase(), a]));
  const rows = parseCsv(parsed.data.csv);
  if (rows.length < 2) throw httpError(400, 'CSV must contain a header and at least one row');
  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const idx = (...names: string[]) => names.map((n) => headers.indexOf(n)).find((i) => i >= 0) ?? -1;
  const iDate = idx('date', 'occurred_at', 'transaction_date', 'time');
  const iType = idx('type', 'transaction_type');
  const iAccount = idx('account', 'from_account', 'paid_from');
  const iToAccount = idx('to_account', 'to');
  const iCategory = idx('category', 'category_name');
  const iAmount = idx('amount', 'value', 'amt');
  const iDesc = idx('description', 'details', 'narration', 'note');
  const iMerchant = idx('merchant', 'payee');
  const iRef = idx('reference', 'code', 'mpesa_code', 'transaction_id');
  if (iDate < 0 || iAmount < 0) throw httpError(400, 'CSV requires at least "date" and "amount" columns');

  const resolveAccount = (value: string) =>
    byName.get(value.trim().toLowerCase()) ?? accounts.find((a) => a.id === value.trim()) ?? null;

  const preview: Array<{ row: number; status: 'ok' | 'skipped'; reason?: string; description?: string; amountCents?: number }> = [];
  let imported = 0;
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const get = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
    const rowNo = r + 1;
    try {
      const amountCents = toCents(get(iAmount).replace(/^[Kk][Ee][Ss]\s*/, ''));
      if (amountCents <= 0) throw new Error('Amount must be positive');
      const rawType = (get(iType) || 'expense').toLowerCase();
      const ref = get(iRef) || null;
      if (ref && findDuplicateReference(db, ref)) {
        preview.push({ row: rowNo, status: 'skipped', reason: 'Duplicate reference', amountCents });
        continue;
      }
      const occurredAt = normalizeDate(get(iDate));
      const description = get(iDesc) || get(iMerchant) || 'Imported transaction';
      const merchant = get(iMerchant) || null;
      const account = resolveAccount(get(iAccount));
      const toAccount = resolveAccount(get(iToAccount));

      if (!parsed.data.dryRun) {
        if (rawType === 'income') {
          const acc = account ?? (parsed.data.defaultAccountId ? getAccount(db, parsed.data.defaultAccountId) : null);
          if (!acc) throw new Error('Unknown account');
          createEntry(db, {
            kind: 'income', accountId: acc.id, amountCents, occurredAt, description, merchant, reference: ref,
            categoryId: resolveCategory(db, get(iCategory), 'income'),
          });
        } else if (rawType === 'transfer' || rawType === 'transfer_out' || rawType === 'withdrawal' || rawType === 'withdrawal_out') {
          if (!account) throw new Error('Unknown source account');
          const both = rawType === 'transfer' && Boolean(toAccount);
          createEntry(db, {
            kind: 'transfer', accountId: account.id, toAccountId: both ? toAccount!.id : undefined,
            recordSide: both ? 'both' : 'out', amountCents, occurredAt, description, merchant, reference: ref,
          });
        } else if (rawType === 'transfer_in' || rawType === 'withdrawal_in' || rawType === 'deposit') {
          const dest = toAccount ?? account;
          if (!dest) throw new Error('Unknown destination account');
          createEntry(db, {
            kind: 'transfer', toAccountId: dest.id, recordSide: 'in',
            amountCents, occurredAt, description, merchant, reference: ref,
          });
        } else {
          const acc = account ?? (parsed.data.defaultAccountId ? getAccount(db, parsed.data.defaultAccountId) : null);
          if (!acc) throw new Error('Unknown account');
          createEntry(db, {
            kind: 'expense', accountId: acc.id, amountCents, occurredAt, description, merchant, reference: ref,
            categoryId: resolveCategory(db, get(iCategory), 'expense'),
          });
        }
        imported++;
      }
      preview.push({ row: rowNo, status: 'ok', description, amountCents });
    } catch (err) {
      preview.push({ row: rowNo, status: 'skipped', reason: (err as Error).message });
    }
  }
  res.json({ imported, dryRun: Boolean(parsed.data.dryRun), totalRows: rows.length - 1, preview });
});

transactionsRouter.get('/:id', (req, res) => {
  const entry = getEntry(getDb(), req.params.id);
  if (!entry) throw httpError(404, 'Transaction not found');
  res.json({ entry });
});

transactionsRouter.post('/', (req, res) => {
  const parsed = entrySchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid transaction');
  const input = parsed.data;
  if (input.kind !== 'transfer' && !input.categoryId && input.description) {
    // Auto-suggest a category by keyword when the client didn't supply one.
    input.categoryId = guessCategory(getDb(), input.description, input.kind);
  }
  const db = getDb();
  const duplicate = input.reference ? findDuplicateReference(db, input.reference) : false;
  const entry = createEntry(db, { ...input, occurredAt: normalizeDate(input.occurredAt) });
  res.status(201).json({
    entry,
    duplicateReference: duplicate,
    budgetAlerts: getBudgetAlerts(db),
  });
});

transactionsRouter.put('/:id', (req, res) => {
  const parsed = entrySchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid transaction');
  const entry = updateEntry(getDb(), req.params.id, {
    ...parsed.data,
    occurredAt: normalizeDate(parsed.data.occurredAt),
  });
  if (!entry) throw httpError(404, 'Transaction not found');
  res.json({ entry, budgetAlerts: getBudgetAlerts(getDb()) });
});

transactionsRouter.delete('/:id', (req, res) => {
  const ok = deleteEntry(getDb(), req.params.id);
  if (!ok) throw httpError(404, 'Transaction not found');
  res.json({ deleted: true });
});

const KEYWORD_CATEGORIES: Record<string, string[]> = {
  cat_food: ['naivas', 'quickmart', 'carrefour', 'java', 'kfc', 'lunch', 'grocer', 'food', 'cafe', 'restaurant', 'coffee', 'supermarket', 'market'],
  cat_transport: ['bolt', 'uber', 'matatu', 'boda', 'fuel', 'petrol', 'taxi', 'bus', 'ride'],
  cat_airtime: ['airtime', 'data', 'safaricom', 'bundles', 'mpesa airtime'],
  cat_rent: ['rent', 'landlord', 'kplc', 'electricity', 'water', 'nairobi water'],
  cat_shopping: ['jumia', 'h&m', 'mall', 'shop', 'clothes', 'amazon'],
  cat_bills: ['subscription', 'netflix', 'spotify', 'internet', 'wifi', 'bill'],
  cat_salary: ['salary', 'payroll', 'payslip'],
  cat_business: ['client', 'business', 'sale', 'payment received'],
};

function guessCategory(db: ReturnType<typeof getDb>, text: string, kind: 'income' | 'expense'): string | null {
  const lower = text.toLowerCase();
  for (const [id, keywords] of Object.entries(KEYWORD_CATEGORIES)) {
    const isIncome = id === 'cat_salary' || id === 'cat_business';
    if ((kind === 'income') !== isIncome) continue;
    if (keywords.some((k) => lower.includes(k))) return id;
  }
  return kind === 'income' ? 'cat_other_income' : 'cat_other_expense';
}
