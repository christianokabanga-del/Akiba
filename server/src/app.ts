import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { getDb, setDb, type Db } from './db/connection.js';
import { ensureDefaultCategories } from './domain/categories.js';
import { authRequired, isAuthEnabled, sessionToken, verifyPasscode } from './http/auth.js';
import { accountsRouter, budgetsRouter, categoriesRouter } from './http/routes/accounts.js';
import { transactionsRouter } from './http/routes/transactions.js';
import { reconciliationRouter } from './http/routes/reconciliation.js';
import { analyticsRouter, dashboardRouter, insightsRouter, settingsRouter } from './http/routes/insights.js';
import { dataRouter } from './http/routes/data.js';

export function createApp(db?: Db): Express {
  if (db) setDb(db);
  const activeDb = db ?? getDb();
  ensureDefaultCategories(activeDb);

  const app = express();
  app.disable('x-powered-by');
  const origins = (process.env.AKIBA_CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  app.use(cors({ origin: origins.length ? origins : true }));
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', product: 'akiba', authEnabled: isAuthEnabled(), timestamp: new Date().toISOString() });
  });

  app.post('/api/auth/login', (req, res) => {
    const passcode = String(req.body?.passcode ?? '');
    if (!verifyPasscode(passcode)) return res.status(401).json({ error: 'Incorrect passcode' });
    res.json({ authenticated: true, token: sessionToken() });
  });

  app.use('/api', authRequired);
  app.use('/api/accounts', accountsRouter);
  app.use('/api/categories', categoriesRouter);
  app.use('/api/budgets', budgetsRouter);
  app.use('/api/transactions', transactionsRouter);
  app.use('/api/reconciliations', reconciliationRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/insights', insightsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/data', dataRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found' }));

  // Serve the built React SPA when available (single-port production mode).
  const clientDist = resolve(process.cwd(), 'client/dist');
  const altDist = resolve(process.cwd(), '../client/dist');
  const staticDir = existsSync(clientDist) ? clientDist : existsSync(altDist) ? altDist : null;
  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('/*splat', (_req, res) => res.sendFile(resolve(staticDir, 'index.html')));
  }

  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || 400;
    if (status >= 500) console.error('[akiba] error:', err);
    res.status(status).json({ error: err.message || 'Unexpected error' });
  });

  return app;
}
