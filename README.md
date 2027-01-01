# Akiba 💰

**A smart personal finance tracker that keeps your M-Pesa, cash, and bank money in one calm place.**

Akiba ("save" in Swahili) helps you record income, expenses, and transfers across all your wallets, understand exactly where your money went, keep spending inside category budgets, and reconcile withdrawals so you always know when cash left one account and arrived in another. Built-in AI insights — computed **locally and offline by default** — spot spending patterns, flag unusual transactions, and coach you on saving more and staying on budget.

![Akiba dashboard](docs/assets/dashboard.svg)

---

## ✨ Features

### 🏦 Multi-account tracking
- Unlimited accounts: **M-Pesa** lines, **cash wallets**, and **bank accounts**
- Live computed balances (opening balance + every ledger leg), per-account history charts
- One-glance total net worth across all accounts

### 🧾 Double-entry ledger
- Record **income**, **expenses**, and **transfers** with dates, categories, merchants, and reference codes (e.g. M-Pesa codes)
- Transfers are stored as two linked legs, so accounts always balance and net worth never double-counts
- Auto-categorisation from descriptions ("Lunch at Java House" → Food & Dining)
- Duplicate-reference warnings, full-text search, filtering by type/account/category
- **CSV import** (with dry-run preview) and **CSV export** — including M-Pesa-style statements

### 🔗 Withdrawal reconciliation
The heart of Akiba. When you withdraw cash from an agent or ATM, you can record one side now and the other later:

- Akiba **suggests pairs** by scoring amount match (tolerating small agent fees), time proximity, account-type flow (M-Pesa/bank → cash), shared reference codes, and description similarity
- Every suggestion shows an **explanation** ("Shared reference code QGH7X9K2LP", "KES 50 difference — likely agent fee")
- One-click **confirm**, **dismiss**, or **auto-confirm** high-confidence pairs; confirmed pairs merge into a single settled transfer and can be split again anytime

### 🎯 Category budgets with pacing
- Monthly budgets per category (or one overall budget), with optional **rollover credit**
- Configurable **warning thresholds** (e.g. alert at 80%) plus an on-bar marker showing exactly where the alert fires
- Burn-rate projections: projected month-end spend, remaining days, and a **recommended daily allowance** so you know how much you can safely spend today
- Dashboard alerts the moment you're close to — or over — a limit

### 🤖 AI insights (Akiba Intelligence)
Works **100% offline** with a robust statistical engine — no data ever leaves your machine unless you opt in:

- **Anomaly detection** — MAD-based robust z-scores flag unusual charges per category (with guards against false positives on recurring bills)
- **Budget pacing** — warns when a category is on track to overshoot, with the daily spend needed to stay safe
- **Reconciliation nudges** — unmatched withdrawal pairs ready to confirm
- **Cash-flow patterns** — income volatility, month-over-month trends, savings rate, discretionary-spend share
- **Savings coaching** — quantified "potential monthly savings" and concrete actions per insight
- Optional **LLM enrichment**: set `AKIBA_LLM_API_KEY` to add natural-language coaching from any OpenAI-compatible model (aggregated numbers only; graceful offline fallback)

Dismiss insights you don't care about; they stay dismissed until you restore them.

### 🔒 Private & local-first
- Single SQLite database file — your data lives on your device
- Optional **passcode lock** (`AKIBA_PASSCODE`) protecting the API and UI
- Full **JSON backup/restore** and CSV export from Settings

### 🎨 Clean, simple dashboard
Recent activity, spending trends, category donut, budget progress, account summaries, and top insights — with light/dark themes and a mobile-friendly layout.

---

## 🚀 Quick start

**Prerequisites:** Node.js ≥ 22

```bash
git clone https://github.com/christianokabanga-del/Akiba.git
cd Akiba
npm install
npm run build
npm start          # serves API + web app on http://localhost:4000
```

On first run in development, Akiba creates `./data/akiba.sqlite` and seeds realistic demo data (3 accounts, 4 months of history, budgets, and withdrawals waiting to be reconciled) so you can explore every feature immediately. In production (`NODE_ENV=production`) the app starts **empty** for your real accounts — set `AKIBA_SEED_DEMO=true` to force demo data, or use **Settings → Load demo data** later. Deploy anywhere persistent with the included `Dockerfile` + `docker-compose.yml` (any VPS) or `render.yaml` (Render Blueprint) — see [docs/deployment.md](docs/deployment.md).

### Development mode

```bash
npm run dev        # API (tsx watch, :4000) + Vite client (:5173) with /api proxy
```

### Useful scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Run server + client in watch mode |
| `npm run build` | Compile server (`dist/`) and build the client |
| `npm start` | Production server (single port, serves the built UI) |
| `npm test` | Run the 13-test server suite (node:test) |
| `npm run typecheck` | Type-check server + client |
| `npm run seed` | (Re)seed demo data — add `-- --reset` for a clean slate |
| `npm run reset` | Wipe the database file |
| `npm run docs` | Verify documentation files & links |

---

## ⚙️ Configuration

Copy `.env.example` to `.env` (or export variables) to configure:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | Server port |
| `HOST` | `0.0.0.0` | Bind address |
| `AKIBA_DB_PATH` | `./data/akiba.sqlite` | SQLite database file |
| `AKIBA_SEED_DEMO` | *(auto)* | Seed demo data when the DB is empty: on in local dev, off when `NODE_ENV=production`; set `true`/`false` to force |
| `AKIBA_PASSCODE` | *(unset)* | If set, the UI/API require this passcode |
| `AKIBA_CORS_ORIGINS` | `http://localhost:5173` | CORS allowlist for split dev mode |
| `AKIBA_LLM_API_KEY` | *(unset)* | Enables optional LLM insight enrichment |
| `AKIBA_LLM_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API base URL |
| `AKIBA_LLM_MODEL` | `gpt-4o-mini` | Model for insight enrichment |
| `AKIBA_LLM_TIMEOUT_MS` | `8000` | LLM request timeout (falls back to local engine) |

### 🔐 Passcode mode

```bash
AKIBA_PASSCODE=your-secret npm start
```

The API issues an HMAC session token after `POST /api/auth/login`; the UI shows a lock screen until you unlock. With no passcode set, everything is open (ideal for a personal, single-user install).

---

## 🧭 How it works

### The ledger model
Every movement of money is stored as one or more **legs** in a single `transactions` table. Legs sharing a `group_id` form one user-visible entry:

- **Income / expense** → a single leg
- **Transfer (both sides known)** → an `out` leg + an `in` leg in one group
- **Transfer (one side recorded)** → a single leg with `reconciliation_status = 'unmatched'`, ready to be paired later

Account balances are computed as `openingBalance + Σ(in legs) − Σ(out legs)`, so edits, deletes, and un-matching can never corrupt totals — they're always derived from the legs.

### Reconciliation scoring
`scorePair()` awards up to 100 points:

| Signal | Max points |
| --- | --- |
| Amount match (exact, or near-match within fee tolerance) | 45 |
| Time proximity (same-hour → full marks, decays over ~48h) | 25 |
| Account affinity (cash/bank/M-Pesa ↔ cash flows) | 15 |
| Shared reference code | 10 |
| Description keyword overlap | 5 |

Suggestions default to score ≥ 40; confirmations are recorded with their score and reasons, dismissals permanently suppress a pair, and any confirmed match can be **unmatched** to restore both sides.

### Budgets
Effective limit = `amount + rollover`. Status is `exceeded` at ≥100%, `warning` at ≥ your threshold, else `safe`. Projections extrapolate the elapsed daily burn rate; the recommended daily allowance spreads what's left over the remaining days.

### AI insights engine
`advisor.ts` builds a context (legs, accounts, budgets, trends, category breakdown, merchant stats, reconciliation suggestions) and applies deterministic insight rules. Anomalies use a **robust z-score** (`0.6745 · (x − median) / MAD`) with the scale floored at 8% of the median so flat recurring bills (MAD = 0) don't false-alarm. If an LLM key is configured, up to 3 additional non-duplicate insights are blended in as JSON; any failure silently falls back to the local engine.

---

## 🗂️ Project structure

```
Akiba/
├── client/                  # React 19 + Vite + TypeScript SPA
│   └── src/
│       ├── pages/           # Dashboard, Transactions, Accounts, Budgets,
│       │                    # Reconcile, Insights, Settings
│       ├── components/      # Icons, Charts (SVG), TransactionModal, rows
│       ├── api.ts           # fetch wrapper + session token handling
│       ├── types.ts         # shared API types
│       └── utils.ts         # money/date formatting (integer cents)
├── server/                  # Express 5 + node:sqlite API
│   ├── src/
│   │   ├── db/              # schema, connection, demo seed
│   │   ├── domain/          # ledger, accounts, budgets, analytics, dashboard
│   │   ├── ai/              # statistics, anomalies, advisor, LLM enrichment
│   │   └── http/            # validation, auth, routes
│   └── tests/               # node:test suite (13 tests)
├── docs/                    # architecture, API reference, deployment
└── data/                    # SQLite database (created at runtime)
```

**Tech choices:** money is stored as **integer cents** everywhere (no float drift); the server uses Node 22's built-in `node:sqlite` (zero native dependencies); the client is hand-rolled SVG charts — no chart library bloat.

---

## 📚 Documentation

- [Architecture & data model](docs/architecture.md)
- [API reference](docs/api.md)
- [Deployment guide](docs/deployment.md)

---

## 🧪 Testing

```bash
npm test            # 13 tests: ledger/balances, transfers, reconciliation
                    # scoring & confirm/unmatch, budgets, anomaly guards,
                    # insights structure, CSV parsing, HTTP API end-to-end
npm run typecheck   # server + client strict type-checking
```

## 💾 Backups

Settings → **Export JSON backup** downloads every table. **Import JSON backup** restores it (rows are upserted by ID). The raw database (`data/akiba.sqlite`) can also be copied directly while the server is stopped.

## 📄 CSV import format

```csv
date,type,account,to_account,category,amount,description,merchant,reference
2027-01-05,expense,M-Pesa,,Food & Dining,1250.50,Lunch at Java House,Java House,
2027-01-05,transfer,M-Pesa,Cash,,5000.00,Agent withdrawal,,QGH7X9K2LP
```

`type` ∈ `income | expense | transfer`. Amounts are in major units (e.g. KES). Duplicate references are skipped automatically, and a dry-run preview shows row-by-row results before anything is written.

---

## 🤝 Contributing

Issues and pull requests are welcome. Please run `npm run typecheck && npm test` before submitting.

## 📜 License

MIT — see [LICENSE](LICENSE).
