import { Router } from 'express';
import { getDb, nowIso, plain, plainAll } from '../../db/connection.js';
import { seedDemoData } from '../../db/seed.js';
import { ensureDefaultCategories } from '../../domain/categories.js';
import { httpError } from '../helpers.js';

export const dataRouter = Router();

const TABLES = ['settings', 'accounts', 'categories', 'transactions', 'budgets', 'reconciliations', 'insight_dismissals'] as const;

dataRouter.get('/export', (_req, res) => {
  const db = getDb();
  const backup: Record<string, unknown> = {
    product: 'akiba',
    version: 1,
    exportedAt: nowIso(),
  };
  for (const table of TABLES) {
    backup[table] = plainAll<Record<string, unknown>>(db.prepare(`SELECT * FROM ${table}`).all());
  }
  res.setHeader('Content-Disposition', `attachment; filename="akiba-backup-${nowIso().slice(0, 10)}.json"`);
  res.json(backup);
});

dataRouter.post('/import', (req, res) => {
  const backup = req.body as Record<string, unknown>;
  if (!backup || backup.product !== 'akiba' || !Array.isArray(backup.accounts) || !Array.isArray(backup.transactions)) {
    throw httpError(400, 'Invalid Akiba backup file');
  }
  const db = getDb();
  db.exec('BEGIN');
  try {
    if (backup.replace === true) {
      for (const table of [...TABLES].reverse()) db.prepare(`DELETE FROM ${table}`).run();
      ensureDefaultCategories(db);
    }
    const insertRow = (table: string, row: Record<string, unknown>) => {
      const keys = Object.keys(row);
      const placeholders = keys.map(() => '?').join(', ');
      db.prepare(`INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`).run(
        ...keys.map((k) => row[k] as string | number | null),
      );
    };
    for (const table of TABLES) {
      const rows = backup[table];
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        if (row && typeof row === 'object') insertRow(table, row as Record<string, unknown>);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw httpError(400, `Import failed: ${(err as Error).message}`);
  }
  res.json({ imported: true });
});

// Load the demo dataset into an empty database (first-run onboarding / trying
// the app out). Refuses to run once real transactions exist.
dataRouter.post('/seed-demo', (_req, res) => {
  const db = getDb();
  const row = plain<{ cnt: number }>(db.prepare('SELECT COUNT(*) AS cnt FROM transactions').get());
  if (row && row.cnt > 0) {
    throw httpError(409, 'Database already has transactions — demo data was not loaded');
  }
  seedDemoData(db);
  res.status(201).json({ seeded: true });
});

dataRouter.post('/reset', (req, res) => {
  if (req.body?.confirmation !== 'RESET AKIBA') {
    throw httpError(400, 'Send {"confirmation": "RESET AKIBA"} to confirm');
  }
  const db = getDb();
  db.exec('BEGIN');
  try {
    for (const table of TABLES) db.prepare(`DELETE FROM ${table}`).run();
    ensureDefaultCategories(db);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json({ reset: true });
});
