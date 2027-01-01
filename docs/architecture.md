# Akiba — Architecture & Data Model

This document explains how Akiba is put together and why.

## System overview

```
┌────────────────────────────┐        ┌─────────────────────────────┐
│  React SPA (client/)       │  /api  │  Express 5 server (server/) │
│  Vite build → client/dist  │ ─────▶ │  node:sqlite (WAL)          │
│  Pages: Dashboard, Ledger, │        │  data/akiba.sqlite          │
│  Accounts, Budgets,        │        │                             │
│  Reconcile, Insights…      │        │  domain/  ledger, budgets,  │
└────────────────────────────┘        │             analytics…      │
       single-port production         │  ai/      anomalies, advisor│
       (server serves the SPA)        └─────────────────────────────┘
```

In production the Express server serves the built client from `client/dist`
with an SPA fallback, so one port (default 4000) serves everything. In
development, Vite serves the client on `:5173` and proxies `/api` to `:4000`.

## Money representation

All amounts are **integer minor units (cents)** in the database and API
(`amountCents`). The UI converts user input via `parseAmount()` and formats
with `money()`. This eliminates floating-point drift in balances entirely.
Currency defaults to **KES** and is configurable in Settings; amounts are
stored currency-agnostically per account in practice, with a global display
currency.

## Ledger design (double-entry legs)

One table, `transactions`, stores **legs**. A user-facing entry is a group of
legs sharing `group_id`:

| Entry kind | Legs | `reconciliation_status` |
| --- | --- | --- |
| Income | 1 × `income` (in) | `settled` |
| Expense | 1 × `expense` (out) | `settled` |
| Transfer, both sides known | `transfer_out` + `transfer_in` | `settled` |
| Transfer, only outflow recorded | `transfer_out` | `unmatched` |
| Transfer, only inflow recorded | `transfer_in` | `unmatched` |
| Intentionally one-sided | either | `ignored` |

Balances are **always derived**: `openingBalanceCents + Σin − Σout` over an
account's legs. There is no cached balance column to drift out of sync; edits
and deletes operate on whole groups, and un-matching a confirmed transfer
simply splits the group back into two `unmatched` legs.

### Invariants
- A settled transfer group has exactly one `out` leg and one `in` leg on
  different accounts.
- Confirming a match merges two `unmatched` legs into one settled group and
  writes a `reconciliations` audit row (score + reasons).
- Dismissed pairs are recorded so the same suggestion never reappears.
- Ignored legs are excluded from matching but still count toward balances.

## Schema (SQLite, `SCHEMA_VERSION = 1`)

| Table | Purpose |
| --- | --- |
| `accounts` | id, name, type (`mpesa`/`cash`/`bank`), institution, accountRef, openingBalanceCents, currency, color, isArchived, timestamps |
| `categories` | 17 seeded system categories (income + expense), icon, color; user categories can be added |
| `transactions` | legs: groupId, direction, legKind, accountId, categoryId, amountCents, occurredAt, description, merchant, reference, reconciliationStatus |
| `budgets` | categoryId (nullable = overall), amountCents, alertThresholdPct, rolloverCents, isActive |
| `reconciliations` | outLegId, inLegId, score, reasons (JSON), status (`confirmed`/`dismissed`) |
| `insight_dismissals` | insight key + dismissedAt |
| `settings` | key/value (currency, etc.) |

Connections enable `foreign_keys = ON` and WAL mode. All domain writes that
touch multiple legs run in a transaction (`BEGIN`/`COMMIT` with rollback).

## Domain layer (`server/src/domain/`)

- **`ledger.ts`** — entry CRUD over leg groups, balance history, keyword
  auto-categorisation, duplicate-reference detection.
- **`accounts.ts`** — account CRUD with computed balances and totals.
- **`reconciliation.ts`** — `scorePair`, `suggestMatches`, `confirmMatch`,
  `dismissMatch`, `unmatchGroup`, `autoConfirm`.
- **`budgets.ts`** — CRUD, month ranges, spend aggregation, progress
  (status, projection, daily allowance), alert generation.
- **`analytics.ts`** — period totals, monthly/daily trends, category
  breakdown, merchant stats, balance history.
- **`dashboard.ts`** — the aggregate payload for the home screen.

## AI layer (`server/src/ai/`)

- **`statistics.ts`** — mean/median/MAD/robust z-score. The anomaly scale is
  floored at `max(1.4826·MAD, 8%·|median|, KES 1)` so zero-variance recurring
  bills don't produce false alerts.
- **`anomalies.ts`** — per-category robust z-score outliers (flagged at
  z ≥ 3.5 with ≥5 historical samples) and recurring-charge detection.
- **`advisor.ts`** — `buildAdvisorContext()` gathers legs/accounts/budgets/
  trends; `generateInsights()` applies ~10 deterministic rules (budget
  breaches & pacing, reconciliation readiness, anomalies, MoM deltas,
  income volatility, savings rate, discretionary share, top category/
  merchant, cash mix).
- **`llm.ts`** — optional OpenAI-compatible chat-completions enrichment.
  Sends only aggregated figures; parses JSON insights; dedupes against local
  ones; any error/timeout falls back to `local-statistical`.
- **`insights.ts`** — response assembly, summary stats (including potential
  monthly savings), dismissal filtering.

## HTTP layer (`server/src/http/`)

- **`validation.ts`** — Zod schemas for every payload (amounts are positive
  safe integers in cents; dates must parse; unknown fields rejected where
  sensible).
- **`auth.ts`** — optional passcode: `POST /api/auth/login` exchanges the
  passcode for an HMAC-SHA256 session token; a middleware guards all other
  `/api` routes when `AKIBA_PASSCODE` is set.
- **`routes/`** — thin handlers mapping HTTP ↔ domain functions; errors use
  structured `{ error }` bodies with appropriate status codes.
- **`helpers.ts`** — RFC-4180 CSV parser/escaper used by import/export.

## Frontend (`client/src/`)

- **State-based routing** (no router dependency): the App shell switches
  pages by state and propagates mutations through an `akiba:refresh` window
  event + `refreshKey` prop.
- **API client** attaches the session token, surfaces server error messages,
  and fires `akiba:unauthorized` on 401 to show the lock screen.
- **Charts** are dependency-free SVG (grouped bars, area chart, donut,
  progress bars with threshold markers) driven by CSS variables so they
  re-theme instantly with `[data-theme='dark']`.
- **Design system**: CSS custom properties for light/dark themes, one
  stylesheet (`index.css`) covering layout, cards, forms, modals, toasts,
  tables/lists, and responsive breakpoints (sidebar collapses < 760px).

## Demo seed (`server/src/db/seed.ts`)

Deterministic (stable output across runs) and month-aware: income dates are
clamped into the current month so a fresh install on the 1st still shows
inflows. It creates M-Pesa Personal, KCB Bank, and Cash Wallet accounts;
6 budgets; 4 months of KES history; exact and fee-adjusted withdrawal pairs
(one already matched, two awaiting confirmation, one one-sided pending);
and a deliberately unusual charge so anomaly detection is visible on day one.
Run with `npm run seed` or `npm run seed -- --reset` for a clean database.
