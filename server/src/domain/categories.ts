import type { Db } from '../db/connection.js';
import { nowIso, plain, plainAll, uid } from '../db/connection.js';
import type { Category } from './types.js';

export const DEFAULT_CATEGORIES: Array<Omit<Category, 'createdAt'>> = [
  // Expenses
  { id: 'cat_food', name: 'Food & Dining', kind: 'expense', icon: 'utensils', color: '#f97316', isSystem: true },
  { id: 'cat_transport', name: 'Transport', kind: 'expense', icon: 'car', color: '#3b82f6', isSystem: true },
  { id: 'cat_rent', name: 'Rent & Utilities', kind: 'expense', icon: 'home', color: '#8b5cf6', isSystem: true },
  { id: 'cat_shopping', name: 'Shopping', kind: 'expense', icon: 'bag', color: '#ec4899', isSystem: true },
  { id: 'cat_health', name: 'Health', kind: 'expense', icon: 'heart', color: '#ef4444', isSystem: true },
  { id: 'cat_education', name: 'Education', kind: 'expense', icon: 'book', color: '#14b8a6', isSystem: true },
  { id: 'cat_entertainment', name: 'Entertainment', kind: 'expense', icon: 'sparkles', color: '#eab308', isSystem: true },
  { id: 'cat_airtime', name: 'Airtime & Data', kind: 'expense', icon: 'phone', color: '#06b6d4', isSystem: true },
  { id: 'cat_bills', name: 'Bills & Subscriptions', kind: 'expense', icon: 'receipt', color: '#6366f1', isSystem: true },
  { id: 'cat_savings', name: 'Savings & Investments', kind: 'expense', icon: 'piggy', color: '#10b981', isSystem: true },
  { id: 'cat_other_expense', name: 'Other Expenses', kind: 'expense', icon: 'circle', color: '#64748b', isSystem: true },
  // Income
  { id: 'cat_salary', name: 'Salary', kind: 'income', icon: 'briefcase', color: '#10b981', isSystem: true },
  { id: 'cat_business', name: 'Business', kind: 'income', icon: 'store', color: '#0ea5e9', isSystem: true },
  { id: 'cat_freelance', name: 'Freelance', kind: 'income', icon: 'laptop', color: '#8b5cf6', isSystem: true },
  { id: 'cat_mpesa_income', name: 'M-Pesa Received', kind: 'income', icon: 'phone', color: '#22c55e', isSystem: true },
  { id: 'cat_gifts', name: 'Gifts & Refunds', kind: 'income', icon: 'gift', color: '#f59e0b', isSystem: true },
  { id: 'cat_other_income', name: 'Other Income', kind: 'income', icon: 'circle', color: '#64748b', isSystem: true },
];

interface CategoryRow {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  icon: string;
  color: string;
  is_system: number;
  created_at: string;
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    icon: row.icon,
    color: row.color,
    isSystem: Boolean(row.is_system),
    createdAt: row.created_at,
  };
}

export function ensureDefaultCategories(db: Db): void {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO categories (id, name, kind, icon, color, is_system, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const ts = nowIso();
  db.exec('BEGIN');
  try {
    for (const c of DEFAULT_CATEGORIES) {
      insert.run(c.id, c.name, c.kind, c.icon, c.color, 1, ts);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function listCategories(db: Db, kind?: 'income' | 'expense'): Category[] {
  const rows = kind
    ? plainAll<CategoryRow>(db.prepare('SELECT * FROM categories WHERE kind = ? ORDER BY is_system DESC, name').all(kind))
    : plainAll<CategoryRow>(db.prepare('SELECT * FROM categories ORDER BY kind, is_system DESC, name').all());
  return rows.map(mapCategory);
}

export function getCategory(db: Db, id: string): Category | null {
  const row = plain<CategoryRow>(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  return row ? mapCategory(row) : null;
}

export function createCategory(
  db: Db,
  input: { name: string; kind: 'income' | 'expense'; icon?: string; color?: string },
): Category {
  const id = uid('cat');
  db.prepare(
    'INSERT INTO categories (id, name, kind, icon, color, is_system, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
  ).run(id, input.name.trim(), input.kind, input.icon || 'circle', input.color || '#64748b', nowIso());
  return getCategory(db, id)!;
}

export function deleteCategory(db: Db, id: string): boolean {
  const cat = getCategory(db, id);
  if (!cat || cat.isSystem) return false;
  const res = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  return res.changes > 0;
}

/** Resolve a category by id or case-insensitive name, creating a custom one if requested. */
export function resolveCategory(db: Db, nameOrId: string | null | undefined, kind: 'income' | 'expense'): string | null {
  if (!nameOrId) return null;
  const byId = getCategory(db, nameOrId);
  if (byId) return byId.id;
  const row = plain<CategoryRow>(
    db.prepare('SELECT * FROM categories WHERE lower(name) = lower(?) AND kind = ?').get(nameOrId.trim(), kind),
  );
  if (row) return row.id;
  return createCategory(db, { name: nameOrId.trim(), kind }).id;
}
