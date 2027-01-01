import { createDatabase, getDb, plain, setSetting } from './connection.js';
import { createAccount } from '../domain/accounts.js';
import { createBudget } from '../domain/budgets.js';
import { createEntry } from '../domain/ledger.js';
import { ensureDefaultCategories } from '../domain/categories.js';
import type { Db } from './connection.js';
import type { Account } from '../domain/types.js';

/** Deterministic PRNG so demo data is reproducible across installs. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20270101);
const kes = (n: number) => Math.round(n * 100);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

function dateAt(monthOffset: number, day: number, hour = 12, minute = 0): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset, day, hour, minute));
  return d.toISOString();
}

function code(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(rand() * chars.length)]).join('');
}

export function seedDemoData(db: Db): void {
  ensureDefaultCategories(db);
  const existing = plain<{ cnt: number }>(db.prepare('SELECT COUNT(*) AS cnt FROM accounts').get());
  if (existing && existing.cnt > 0) return;

  const mpesa = createAccount(db, {
    name: 'M-Pesa Personal', type: 'mpesa', institution: 'Safaricom',
    accountRef: '+254 712 345 678', openingBalanceCents: kes(80000),
  });
  const bank = createAccount(db, {
    name: 'KCB Bank', type: 'bank', institution: 'KCB Bank Kenya',
    accountRef: '•••• 4821', openingBalanceCents: kes(76000),
  });
  const cash = createAccount(db, {
    name: 'Cash Wallet', type: 'cash', institution: 'On hand',
    openingBalanceCents: kes(10000),
  });

  // Budgets
  createBudget(db, { categoryId: 'cat_food', amountCents: kes(18000), alertThresholdPct: 80 });
  createBudget(db, { categoryId: 'cat_transport', amountCents: kes(9000), alertThresholdPct: 85 });
  createBudget(db, { categoryId: 'cat_rent', amountCents: kes(26000), alertThresholdPct: 90 });
  createBudget(db, { categoryId: 'cat_shopping', amountCents: kes(12000), alertThresholdPct: 80 });
  createBudget(db, { categoryId: 'cat_airtime', amountCents: kes(4000), alertThresholdPct: 80 });
  createBudget(db, { amountCents: kes(85000), alertThresholdPct: 85 });

  const expense = (
    account: Account, categoryId: string, amount: number, description: string,
    occurredAt: string, merchant?: string, reference?: string,
  ) => createEntry(db, {
    kind: 'expense', accountId: account.id, categoryId,
    amountCents: kes(amount), occurredAt, description, merchant, reference,
  });

  const income = (
    account: Account, categoryId: string, amount: number, description: string,
    occurredAt: string, reference?: string,
  ) => createEntry(db, {
    kind: 'income', accountId: account.id, categoryId,
    amountCents: kes(amount), occurredAt, description, reference,
  });

  const transfer = (
    from: Account, to: Account, amount: number, occurredAt: string,
    description: string, reference?: string, recordSide: 'both' | 'out' | 'in' = 'both',
    toAmount?: number,
  ) => {
    const ref = reference || code();
    if (recordSide === 'both') {
      return createEntry(db, {
        kind: 'transfer', accountId: from.id, toAccountId: to.id,
        amountCents: kes(amount), occurredAt, description, reference: ref, recordSide: 'both',
      });
    }
    if (recordSide === 'out') {
      return createEntry(db, {
        kind: 'transfer', accountId: from.id,
        amountCents: kes(amount), occurredAt, description, reference: ref, recordSide: 'out',
      });
    }
    return createEntry(db, {
      kind: 'transfer', toAccountId: to.id,
      amountCents: kes(toAmount ?? amount), occurredAt, description, reference: ref, recordSide: 'in',
    });
  };

  // ── 4 months of history ────────────────────────────────────────────────────
  const todayDay = new Date().getUTCDate();
  for (let m = -3; m <= 0; m++) {
    const maxDay = m === 0 ? todayDay : 28;

    // Monthly income (clamped into the current month so early-month demo data has inflows)
    income(bank, 'cat_salary', 145000 + (m === -1 ? 5000 : 0), 'Monthly salary',
      dateAt(m, Math.min(25, maxDay), 9, 15), `SAL-${m + 4}`);
    if (maxDay >= 8) {
      income(mpesa, 'cat_business', 12000 + Math.round(rand() * 9000), 'M-Pesa client payment',
        dateAt(m, Math.min(12, maxDay), 14, 20), code());
    }
    if (maxDay >= 14 && m % 2 === 0) {
      income(mpesa, 'cat_freelance', 18000, 'Website design deposit', dateAt(m, 14, 11, 45), code());
    }

    // Fixed obligations
    if (maxDay >= 3) expense(bank, 'cat_rent', 22000, 'Monthly rent', dateAt(m, 3, 8, 0), 'Landlord');
    if (maxDay >= 6) expense(mpesa, 'cat_bills', 3500 + Math.round(rand() * 900), 'KPLC electricity tokens', dateAt(m, 6, 18, 30), 'KPLC Prepaid', code());
    if (maxDay >= 8) expense(mpesa, 'cat_airtime', 1000, 'Safaricom bundled data', dateAt(m, 8, 10, 10), 'Safaricom', code());

    // Frequent variable spending
    const groceries = Math.min(16, maxDay);
    for (let i = 1; i <= groceries; i++) {
      const day = Math.max(1, Math.min(maxDay, Math.round((i * maxDay) / (groceries + 1))));
      const store = pick(['Naivas', 'Quickmart', 'Carrefour', 'Katwe Market']);
      expense(pick([mpesa, mpesa, cash]), 'cat_food', 600 + Math.round(rand() * 1400),
        `Groceries at ${store}`, dateAt(m, day, 10 + (i % 9), (i * 13) % 60), store, code());
    }
    const meals = Math.min(9, maxDay);
    for (let i = 1; i <= meals; i++) {
      const day = Math.max(1, Math.min(maxDay, Math.round((i * maxDay) / (meals + 1))));
      const place = pick(['Java House', 'KFC', 'Nakuru Coffee', 'Mama Njeri Café', 'Chipss & Chips']);
      expense(pick([mpesa, cash]), 'cat_food', 350 + Math.round(rand() * 900),
        `Lunch / snack at ${place}`, dateAt(m, day, 13 + (i % 4), (i * 7) % 60), place, code());
    }
    const rides = Math.min(8, maxDay);
    for (let i = 1; i <= rides; i++) {
      const day = Math.max(1, Math.min(maxDay, Math.round((i * maxDay) / (rides + 1))));
      const svc = pick(['Bolt', 'Uber', 'Matatu', 'Boda Boda']);
      expense(mpesa, 'cat_transport', 150 + Math.round(rand() * 550),
        `${svc} ride`, dateAt(m, day, 7 + (i % 12), (i * 11) % 60), svc, code());
    }
    const shops = Math.min(4, maxDay);
    for (let i = 1; i <= shops; i++) {
      const day = Math.max(1, Math.min(maxDay, Math.round((i * maxDay) / (shops + 1))));
      const store = pick(['Jumia', 'H&M', 'Nakuru Mall', 'Amajir Supermarket']);
      expense(pick([mpesa, bank]), 'cat_shopping', 1000 + Math.round(rand() * 3200),
        `Purchase at ${store}`, dateAt(m, day, 15 + (i % 4), (i * 9) % 60), store, code());
    }
    if (maxDay >= 20) {
      expense(mpesa, 'cat_entertainment', 1200, 'Cinema / weekend outing', dateAt(m, 20, 19, 30), 'Odeon Cinema', code());
    }
    if (maxDay >= 14) {
      expense(bank, 'cat_savings', 10000, 'Transfer to savings', dateAt(m, 14, 10, 0), 'Savings', 'SAV' + code().slice(3));
    }

    // Settled withdrawal / deposit pairs
    if (maxDay >= 15) {
      const ref = code();
      transfer(bank, cash, 8000, dateAt(m, 15, 13, 5), 'KCB ATM withdrawal', ref);
    }
    if (maxDay >= 22) {
      transfer(cash, mpesa, 2000, dateAt(m, 22, 16, 40), 'Cash deposit at M-Pesa agent', code());
    }
    if (maxDay >= 24) {
      transfer(mpesa, bank, 5000, dateAt(m, 24, 11, 25), 'M-Pesa to bank transfer', code());
    }
  }

  // ── Deliberate reconciliation scenarios (current month) ────────────────────
  const today = new Date().getUTCDate();
  const d1 = Math.max(1, today - 1);
  const d2 = Math.max(1, today - 2);
  const d3 = Math.max(1, today - 3);

  // High-confidence pair: M-Pesa agent withdrawal with a small fee, both sides unmatched.
  const agentRef = code();
  transfer(mpesa, cash, 5000, dateAt(0, d1, 14, 12), 'M-Pesa agent withdrawal', agentRef, 'out');
  transfer(mpesa, cash, 4950, dateAt(0, d1, 14, 18), 'Cash received from M-Pesa agent', agentRef, 'in');

  // High-confidence exact pair: bank ATM withdrawal out + cash inflow in.
  const atmRef = `ATM${code().slice(3)}`;
  transfer(bank, cash, 10000, dateAt(0, d2, 10, 5), 'ATM cash withdrawal', atmRef, 'out');
  transfer(bank, cash, 10000, dateAt(0, d2, 10, 42), 'Cash in wallet from ATM', undefined, 'in');

  // A genuinely one-sided pending transfer (awaiting the other side).
  transfer(mpesa, bank, 3500, dateAt(0, d3, 17, 20), 'Send to KCB (awaiting confirmation)', code(), 'out');

  // Unusual large expense to exercise anomaly detection.
  expense(bank, 'cat_shopping', 7800, 'Laptop accessories', dateAt(0, Math.max(1, today - 4), 12, 30), 'Jumia', code());

  // Push Food & Dining near its warning threshold so budget alerts are visible.
  const monthStart = dateAt(0, 1);
  const monthEnd = dateAt(0, 31);
  const spent = plain<{ total: number }>(
    db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS total FROM transactions WHERE leg_kind='expense' AND category_id='cat_food' AND occurred_at >= ? AND occurred_at <= ?")
      .get(monthStart, monthEnd),
  )?.total ?? 0;
  const target = kes(Math.min(16800, Math.max(3200, todayDay * 950)));
  if (spent < target) {
    expense(mpesa, 'cat_food', Math.round((target - spent) / 100), 'Monthly grocery top-up',
      dateAt(0, Math.max(1, todayDay), 16, 0), 'Naivas', code());
  }

  setSetting(db, 'currency', 'KES');
  setSetting(db, 'seeded_at', new Date().toISOString());
}

export function seedIfEmpty(db: Db): void {
  // Auto-seed demo data only outside production, unless explicitly enabled.
  // A real production install (NODE_ENV=production) must start empty — fake
  // demo transactions must never appear in a user's actual ledger. Demo data
  // can still be loaded on demand via POST /api/data/seed-demo.
  const flag = process.env.AKIBA_SEED_DEMO;
  const enabled = flag === 'true' || (flag === undefined && process.env.NODE_ENV !== 'production');
  if (!enabled) return;
  const row = plain<{ cnt: number }>(db.prepare('SELECT COUNT(*) AS cnt FROM transactions').get());
  if (!row || row.cnt === 0) seedDemoData(db);
}

// CLI: `npm run seed` (populate empty DB) or `npm run reset` (wipe + reseed)
const args = new Set(process.argv.slice(2));
if (args.has('--reset') || args.has('--force')) {
  const db = getDb();
  if (args.has('--reset')) {
    db.exec('DELETE FROM reconciliations; DELETE FROM transactions; DELETE FROM budgets; DELETE FROM accounts; DELETE FROM categories; DELETE FROM insight_dismissals; DELETE FROM settings;');
  }
  ensureDefaultCategories(db);
  seedDemoData(db);
  const tx = plain<{ cnt: number }>(db.prepare('SELECT COUNT(*) AS cnt FROM transactions').get());
  console.log(`[akiba] Demo seed complete (${tx?.cnt ?? 0} ledger legs).`);
} else if (process.argv[1]?.endsWith('seed.ts')) {
  seedIfEmpty(createDatabase(process.env.AKIBA_DB_PATH || './data/akiba.sqlite'));
  console.log('[akiba] Database ready.');
}
