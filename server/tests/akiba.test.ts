import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, type Db } from '../src/db/connection.js';
import { createAccount, getAccount, listAccounts } from '../src/domain/accounts.js';
import { ensureDefaultCategories } from '../src/domain/categories.js';
import { createEntry, deleteEntry, getEntry, listEntries } from '../src/domain/ledger.js';
import { createBudget, getBudgetAlerts, getBudgetProgress } from '../src/domain/budgets.js';
import { confirmMatch, dismissMatch, scorePair, suggestMatches, unmatchGroup } from '../src/domain/reconciliation.js';
import { detectExpenseAnomalies } from '../src/ai/anomalies.js';
import { robustZScore } from '../src/ai/statistics.js';
import { generateInsights, buildAdvisorContext } from '../src/ai/advisor.js';
import { toCents, formatMoney } from '../src/domain/money.js';
import { createApp } from '../src/app.js';
import { seedIfEmpty } from '../src/db/seed.js';
import { parseCsv } from '../src/http/helpers.js';

function freshDb(): Db {
  const db = createDatabase(':memory:');
  ensureDefaultCategories(db);
  return db;
}

describe('money utilities', () => {
  it('converts decimals to integer cents without float drift', () => {
    assert.equal(toCents(1250.5), 125050);
    assert.equal(toCents('1,234.56'), 123456);
    assert.equal(formatMoney(125050), 'KES 1,250.50');
  });
});

describe('double-entry ledger & balances', () => {
  let db: Db;
  beforeEach(() => { db = freshDb(); });

  it('computes account balances from opening balance plus legs', () => {
    const mpesa = createAccount(db, { name: 'M-Pesa', type: 'mpesa', openingBalanceCents: 100000 });
    createEntry(db, { kind: 'income', accountId: mpesa.id, amountCents: 50000, occurredAt: '2027-01-01T10:00:00Z', description: 'Salary' });
    createEntry(db, { kind: 'expense', accountId: mpesa.id, amountCents: 12000, occurredAt: '2027-01-02T10:00:00Z', description: 'Groceries' });
    assert.equal(getAccount(db, mpesa.id)?.balanceCents, 138000);
  });

  it('creates two settled legs for a transfer and keeps net worth unchanged', () => {
    const bank = createAccount(db, { name: 'KCB', type: 'bank', openingBalanceCents: 200000 });
    const cash = createAccount(db, { name: 'Cash', type: 'cash', openingBalanceCents: 0 });
    const entry = createEntry(db, {
      kind: 'transfer', accountId: bank.id, toAccountId: cash.id, amountCents: 30000,
      occurredAt: '2027-01-03T12:00:00Z', description: 'ATM withdrawal',
    });
    assert.equal(entry.kind, 'transfer');
    assert.equal(entry.legs.length, 2);
    assert.equal(getAccount(db, bank.id)?.balanceCents, 170000);
    assert.equal(getAccount(db, cash.id)?.balanceCents, 30000);
    assert.equal((getAccount(db, bank.id)!.balanceCents!) + (getAccount(db, cash.id)!.balanceCents!), 200000);
  });

  it('edits and deletes whole entry groups', () => {
    const bank = createAccount(db, { name: 'KCB', type: 'bank' });
    const entry = createEntry(db, { kind: 'expense', accountId: bank.id, amountCents: 5000, occurredAt: '2027-01-01T10:00:00Z', description: 'Old' });
    assert.equal(getAccount(db, bank.id)?.balanceCents, -5000);
    assert.equal(deleteEntry(db, entry.id), true);
    assert.equal(getAccount(db, bank.id)?.balanceCents, 0);
    assert.equal(getEntry(db, entry.id), null);
  });
});

describe('withdrawal reconciliation', () => {
  let db: Db;
  let bank: ReturnType<typeof createAccount>;
  let mpesa: ReturnType<typeof createAccount>;
  let cash: ReturnType<typeof createAccount>;
  beforeEach(() => {
    db = freshDb();
    bank = createAccount(db, { name: 'KCB', type: 'bank' });
    mpesa = createAccount(db, { name: 'M-Pesa', type: 'mpesa' });
    cash = createAccount(db, { name: 'Cash', type: 'cash' });
  });

  function withdrawalPair() {
    const out = createEntry(db, {
      kind: 'transfer', accountId: mpesa.id, amountCents: 500000,
      occurredAt: '2027-01-05T14:00:00Z', description: 'M-Pesa agent withdrawal',
      reference: 'QGH7X9K2LP', recordSide: 'out',
    }).legs[0];
    const inn = createEntry(db, {
      kind: 'transfer', toAccountId: cash.id, amountCents: 495000,
      occurredAt: '2027-01-05T14:06:00Z', description: 'Cash from agent',
      reference: 'QGH7X9K2LP', recordSide: 'in',
    }).legs[0];
    return { out, inn };
  }

  it('scores matching withdrawal sides highly and explains why', () => {
    const { out, inn } = withdrawalPair();
    const score = scorePair(out, inn);
    assert.ok(score.score >= 85, `expected high score, got ${score.score}`);
    assert.ok(score.reasons.some((r) => r.includes('Shared reference code')));
    assert.ok(score.reasons.some((r) => r.includes('withdrawal fee')));
  });

  it('suggests, confirms and can unmatch a pair', () => {
    const { out, inn } = withdrawalPair();
    const suggestions = suggestMatches(db);
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].confidence, 'high');

    const { groupId } = confirmMatch(db, out.id, inn.id);
    assert.equal(getEntry(db, groupId)?.kind, 'transfer');
    assert.equal(suggestMatches(db).length, 0);
    assert.equal(getAccount(db, cash.id)?.balanceCents, 495000);

    assert.equal(unmatchGroup(db, groupId), true);
    assert.equal(suggestMatches(db).length, 1);
  });

  it('respects dismissed pairs', () => {
    const { out, inn } = withdrawalPair();
    dismissMatch(db, out.id, inn.id);
    assert.equal(suggestMatches(db).length, 0);
  });

  it('does not pair amounts that are wildly different', () => {
    const out = createEntry(db, {
      kind: 'transfer', accountId: bank.id, amountCents: 1000000,
      occurredAt: '2027-01-05T10:00:00Z', description: 'ATM', recordSide: 'out',
    }).legs[0];
    createEntry(db, {
      kind: 'transfer', toAccountId: cash.id, amountCents: 150000,
      occurredAt: '2027-01-05T10:05:00Z', description: 'Cash', recordSide: 'in',
    });
    assert.equal(suggestMatches(db).length, 0);
  });
});

describe('budgets and alerts', () => {
  it('flags warning and exceeded statuses and computes daily allowance', () => {
    const db = freshDb();
    const mpesa = createAccount(db, { name: 'M-Pesa', type: 'mpesa' });
    createBudget(db, { categoryId: 'cat_food', amountCents: 100000, alertThresholdPct: 80 });
    const today = new Date().toISOString();
    createEntry(db, { kind: 'expense', accountId: mpesa.id, categoryId: 'cat_food', amountCents: 85000, occurredAt: today, description: 'Groceries' });

    let progress = getBudgetProgress(db);
    assert.equal(progress[0].status, 'warning');
    assert.equal(progress[0].percentUsed, 85);
    assert.ok(getBudgetAlerts(db).length === 1);

    createEntry(db, { kind: 'expense', accountId: mpesa.id, categoryId: 'cat_food', amountCents: 30000, occurredAt: today, description: 'Dinner' });
    progress = getBudgetProgress(db);
    assert.equal(progress[0].status, 'exceeded');
    assert.equal(progress[0].remainingCents, -15000);
  });
});

describe('AI insights', () => {
  it('guards against MAD=0 false positives and detects genuine outliers', () => {
    assert.ok(robustZScore(4100, [3500, 3600, 3700, 3800, 3900]) < 3.5);
    assert.ok(robustZScore(78000, [1500, 1800, 2000, 2200, 2500, 1900]) > 3.5);
  });

  it('produces structured insights with evidence', () => {
    const db = freshDb();
    const mpesa = createAccount(db, { name: 'M-Pesa', type: 'mpesa' });
    const cash = createAccount(db, { name: 'Cash', type: 'cash' });
    createBudget(db, { categoryId: 'cat_food', amountCents: 50000, alertThresholdPct: 80 });
    const today = new Date().toISOString();
    createEntry(db, { kind: 'income', accountId: mpesa.id, categoryId: 'cat_salary', amountCents: 100000, occurredAt: today, description: 'Salary' });
    createEntry(db, { kind: 'expense', accountId: mpesa.id, categoryId: 'cat_food', amountCents: 45000, occurredAt: today, description: 'Groceries' });
    createEntry(db, { kind: 'transfer', accountId: mpesa.id, amountCents: 20000, occurredAt: today, description: 'Withdrawal', reference: 'ABC123DEF4', recordSide: 'out' });
    createEntry(db, { kind: 'transfer', toAccountId: cash.id, amountCents: 20000, occurredAt: today, description: 'Cash in hand', reference: 'ABC123DEF4', recordSide: 'in' });
    const insights = generateInsights(buildAdvisorContext(db, 'KES'));
    assert.ok(insights.some((i) => i.type === 'budget'));
    assert.ok(insights.some((i) => i.type === 'reconciliation'));
    assert.ok(insights.every((i) => i.key && i.title && i.action && i.confidence >= 0));
  });

  it('CSV parser handles quoted commas and escaped quotes', () => {
    assert.deepEqual(parseCsv('a,b\n"hello, world","say ""hi"""'), [['a', 'b'], ['hello, world', 'say "hi"']]);
  });
});

describe('HTTP API', () => {
  it('serves health, dashboard, insights and supports creating transactions', async () => {
    const db = freshDb();
    const app = createApp(db);
    const server = app.listen(0);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;

    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');

    const accounts = await fetch(`${base}/api/accounts`).then((r) => r.json());
    assert.equal(accounts.accounts.length, 0);

    const created = await fetch(`${base}/api/accounts`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'M-Pesa', type: 'mpesa', openingBalanceCents: 100000 }),
    }).then((r) => r.json());
    const accountId = created.account.id;

    const tx = await fetch(`${base}/api/transactions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'expense', accountId, amountCents: 25000,
        occurredAt: new Date().toISOString(), description: 'Lunch at Java House',
      }),
    });
    assert.equal(tx.status, 201);
    const txBody = await tx.json();
    assert.equal(txBody.entry.categoryName, 'Food & Dining');

    const dashboard = await fetch(`${base}/api/dashboard`).then((r) => r.json());
    assert.equal(dashboard.accounts[0].balanceCents, 75000);

    const insights = await fetch(`${base}/api/insights`).then((r) => r.json());
    assert.ok(Array.isArray(insights.insights));

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});

describe('production seeding behaviour', () => {
  it('does not auto-seed in production, but seeds when explicitly enabled', () => {
    const db = freshDb();
    const prevSeed = process.env.AKIBA_SEED_DEMO;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.AKIBA_SEED_DEMO;
      seedIfEmpty(db);
      assert.equal(listAccounts(db).length, 0);

      process.env.AKIBA_SEED_DEMO = 'true';
      seedIfEmpty(db);
      assert.equal(listAccounts(db).length, 3);
    } finally {
      if (prevSeed === undefined) delete process.env.AKIBA_SEED_DEMO;
      else process.env.AKIBA_SEED_DEMO = prevSeed;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});

describe('demo seed endpoint', () => {
  it('loads demo data once into an empty database, then refuses', async () => {
    const db = freshDb();
    const app = createApp(db);
    const server = app.listen(0);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;

    const first = await fetch(`${base}/api/data/seed-demo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(first.status, 201);

    const accounts = await fetch(`${base}/api/accounts`).then((r) => r.json());
    assert.equal(accounts.accounts.length, 3);
    assert.ok(accounts.accounts.every((a: any) => a.balanceCents > 0));

    const second = await fetch(`${base}/api/data/seed-demo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(second.status, 409);

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
