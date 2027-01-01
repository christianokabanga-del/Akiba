import { Router } from 'express';
import { getDb } from '../../db/connection.js';
import { createAccount, deleteAccount, getAccount, listAccounts, updateAccount } from '../../domain/accounts.js';
import { createCategory, deleteCategory, listCategories } from '../../domain/categories.js';
import { getBalanceHistory, listEntries } from '../../domain/ledger.js';
import { createBudget, deleteBudget, getBudgetProgress, listBudgets, updateBudget } from '../../domain/budgets.js';
import { accountCreateSchema, accountUpdateSchema, budgetCreateSchema, budgetUpdateSchema, categoryCreateSchema } from '../validation.js';
import { httpError } from '../helpers.js';

export const accountsRouter = Router();

accountsRouter.get('/', (req, res) => {
  const includeArchived = req.query.includeArchived === 'true';
  res.json({ accounts: listAccounts(getDb(), includeArchived) });
});

accountsRouter.post('/', (req, res) => {
  const parsed = accountCreateSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid account');
  res.status(201).json({ account: createAccount(getDb(), parsed.data) });
});

accountsRouter.get('/:id', (req, res) => {
  const account = getAccount(getDb(), req.params.id);
  if (!account) throw httpError(404, 'Account not found');
  res.json({ account });
});

accountsRouter.put('/:id', (req, res) => {
  const parsed = accountUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid account');
  const account = updateAccount(getDb(), req.params.id, parsed.data);
  if (!account) throw httpError(404, 'Account not found');
  res.json({ account });
});

accountsRouter.delete('/:id', (req, res) => {
  const ok = deleteAccount(getDb(), req.params.id);
  if (!ok) throw httpError(404, 'Account not found');
  res.json({ deleted: true });
});

accountsRouter.get('/:id/activity', (req, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 50);
  res.json({ entries: listEntries(getDb(), { accountId: req.params.id, limit }).entries });
});

accountsRouter.get('/:id/balance-history', (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  res.json({ points: getBalanceHistory(getDb(), req.params.id, days) });
});

// ── Categories ───────────────────────────────────────────────────────────────
export const categoriesRouter = Router();

categoriesRouter.get('/', (req, res) => {
  const kind = req.query.kind === 'income' || req.query.kind === 'expense' ? req.query.kind : undefined;
  res.json({ categories: listCategories(getDb(), kind) });
});

categoriesRouter.post('/', (req, res) => {
  const parsed = categoryCreateSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid category');
  res.status(201).json({ category: createCategory(getDb(), parsed.data) });
});

categoriesRouter.delete('/:id', (req, res) => {
  const ok = deleteCategory(getDb(), req.params.id);
  if (!ok) throw httpError(400, 'Category not found or is a built-in category');
  res.json({ deleted: true });
});

// ── Budgets ───────────────────────────────────────────────────────────────────
export const budgetsRouter = Router();

budgetsRouter.get('/', (req, res) => {
  res.json({
    budgets: listBudgets(getDb(), req.query.activeOnly !== 'false'),
    progress: getBudgetProgress(getDb(), typeof req.query.month === 'string' ? req.query.month : undefined),
  });
});

budgetsRouter.post('/', (req, res) => {
  const parsed = budgetCreateSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid budget');
  res.status(201).json({ budget: createBudget(getDb(), parsed.data) });
});

budgetsRouter.put('/:id', (req, res) => {
  const parsed = budgetUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid budget');
  const budget = updateBudget(getDb(), req.params.id, parsed.data);
  if (!budget) throw httpError(404, 'Budget not found');
  res.json({ budget });
});

budgetsRouter.delete('/:id', (req, res) => {
  const ok = deleteBudget(getDb(), req.params.id);
  if (!ok) throw httpError(404, 'Budget not found');
  res.json({ deleted: true });
});
