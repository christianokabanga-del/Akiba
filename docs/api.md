# Akiba — API Reference

Base path: `/api`. All amounts are **integer cents**. All request bodies are
JSON unless noted. Errors return `{ "error": "message" }` with an appropriate
HTTP status (400 validation, 401 unauthenticated, 404 not found).

When `AKIBA_PASSCODE` is configured, every route except `/api/health` and
`/api/auth/login` requires `Authorization: Bearer <token>`.

## Health & auth

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | `{ status, product, authEnabled, timestamp }` |
| POST | `/api/auth/login` | `{ passcode }` → `{ authenticated: true, token }` |

## Accounts

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/accounts` | List accounts with computed `balanceCents`, `totalInCents`, `totalOutCents` |
| POST | `/api/accounts` | Create account |
| GET | `/api/accounts/:id` | One account |
| PUT | `/api/accounts/:id` | Update account |
| DELETE | `/api/accounts/:id` | Delete account (and its legs) |
| GET | `/api/accounts/:id/balance-history?days=30` | Daily balance points |

Account body: `{ name, type: "mpesa"|"cash"|"bank", institution?, accountRef?, openingBalanceCents? }`

## Categories

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/categories` | All categories (system defaults + custom) |
| POST | `/api/categories` | Create category `{ name, kind, icon?, color? }` |
| PUT | `/api/categories/:id` | Update |
| DELETE | `/api/categories/:id` | Delete (system categories are protected) |

## Transactions

Entries are leg groups (see [architecture](architecture.md)).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/transactions` | List entries; filters: `search`, `kind`, `accountId`, `categoryId`, `limit`, `offset` |
| POST | `/api/transactions` | Create income / expense / transfer (201; returns `budgetAlerts`, `duplicateReference`) |
| GET | `/api/transactions/:id` | One entry (group) |
| PUT | `/api/transactions/:id` | Replace an entry |
| DELETE | `/api/transactions/:id` | Delete entry (all legs) |
| GET | `/api/transactions/export.csv` | Download CSV export |
| POST | `/api/transactions/import` | CSV import `{ csv, dryRun?, defaultAccountId? }` |

Entry body:

```json
{
  "kind": "expense | income | transfer",
  "amountCents": 125050,
  "occurredAt": "2027-01-05T12:30:00.000Z",
  "description": "Lunch at Java House",
  "merchant": "Java House",
  "reference": "QGH7X9K2LP",
  "categoryId": "cat_food",
  "accountId": "<from account>",
  "toAccountId": "<to account, transfers only>",
  "recordSide": "both | out | in"
}
```

- `recordSide: "both"` (default) creates a settled two-leg transfer.
- `"out"` records only the outflow; `"in"` only the inflow — both create an
  `unmatched` leg for reconciliation. Omit the unknown side's account.
- If `categoryId` is omitted, the server auto-categorises from the
  description (keyword rules) and reports it back.

### CSV import format

Header row required:
`date,type,account,to_account,category,amount,description,merchant,reference`

- `type`: `income | expense | transfer` (aliases tolerated)
- `amount`: major units (e.g. `1250.50`)
- `account` / `to_account`: matched by name (case-insensitive); unknown names
  fall back to `defaultAccountId` for single-leg rows
- Duplicate references are skipped; `dryRun: true` returns
  `{ totalRows, preview: [{ row, status, description?, amountCents?, reason? }] }`
  without writing.

## Budgets

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/budgets` | Budgets with live progress for the current month |
| POST | `/api/budgets` | Create `{ categoryId?, amountCents, alertThresholdPct?, rolloverCents? }` |
| PUT | `/api/budgets/:id` | Update |
| DELETE | `/api/budgets/:id` | Delete |
| GET | `/api/budgets/alerts` | Current warning/exceeded alerts |

Progress object: `{ budget, period, spentCents, remainingCents, percentUsed, status: "safe"|"warning"|"exceeded", projectedCents, dailyAllowanceCents, daysRemaining, recommendedDailyCents }`. Effective limit = `amountCents + rolloverCents`; `categoryId: null` budgets overall spending.

## Reconciliation

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/reconciliations/suggestions?minScore=40` | Scored candidate pairs with reasons |
| GET | `/api/reconciliations/unmatched` | `{ outflows, inflows, ignored }` queues |
| GET | `/api/reconciliations?status=confirmed\|dismissed` | Audit history |
| POST | `/api/reconciliations/confirm` | `{ outLegId, inLegId, score?, reasons? }` → merged transfer `groupId` |
| POST | `/api/reconciliations/dismiss` | `{ outLegId, inLegId }` permanently suppress pair |
| POST | `/api/reconciliations/auto-confirm` | `{ minScore? }` confirm all pairs ≥ threshold (default 85) |
| POST | `/api/reconciliations/unmatch` | `{ groupId }` split a confirmed transfer back |
| POST | `/api/reconciliations/ignore` | `{ legId, ignored }` toggle one-sided exemption |

Suggestion object: `{ id, outLeg, inLeg, score, confidence: "high"|"medium"|"low", reasons[], amountDeltaCents, hoursApart }`. Confidence: `high ≥ 85`, `medium ≥ 60`, else `low`.

## Dashboard, analytics, insights

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/dashboard` | Totals, accounts, recent entries, 6-month trend, category breakdown, budget progress, alerts, top insights |
| GET | `/api/analytics?days=30` | Period totals, monthly/daily trends, income/expense breakdowns, top merchants, balance history |
| GET | `/api/insights` | `{ engine, generatedAt, summary, insights[] }` |
| POST | `/api/insights/dismiss` | `{ key }` hide an insight |
| POST | `/api/insights/clear-dismissals` | Restore all dismissed insights |

Insight object: `{ key, type: "pattern"|"anomaly"|"saving"|"budget"|"reconciliation"|"cashflow", severity: "positive"|"info"|"warning"|"critical", title, body, action, confidence, evidence }`. `engine` is `"local-statistical"` or `"llm-enhanced"` when `AKIBA_LLM_API_KEY` enrichment succeeds.

## Settings & data

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/settings` | `{ currency, authEnabled, … }` |
| PUT | `/api/settings` | Update `{ currency }` |
| GET | `/api/data/export` | Full JSON backup of all tables |
| POST | `/api/data/import` | Restore a backup (upsert by ID) |
| POST | `/api/data/reset` | `{ confirmation: "RESET AKIBA" }` — wipe all data (destructive) |
| POST | `/api/data/seed-demo` | Load the demo dataset into an empty database (201 `{ seeded: true }`; 409 if transactions already exist) |
