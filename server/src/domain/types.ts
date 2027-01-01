export type AccountType = 'mpesa' | 'cash' | 'bank';
export type CategoryKind = 'income' | 'expense';
export type LegDirection = 'in' | 'out';
export type LegKind = 'income' | 'expense' | 'transfer_out' | 'transfer_in';
export type ReconciliationStatus = 'settled' | 'unmatched' | 'ignored';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  institution: string | null;
  accountRef: string | null;
  openingBalanceCents: number;
  currency: string;
  color: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  /** Current balance = opening balance + sum(in) - sum(out), in minor units */
  balanceCents?: number;
  totalInCents?: number;
  totalOutCents?: number;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: string;
  color: string;
  isSystem: boolean;
  createdAt: string;
}

/** A single account movement (one row in the `transactions` ledger table). */
export interface LedgerLeg {
  id: string;
  groupId: string;
  direction: LegDirection;
  accountId: string;
  amountCents: number;
  occurredAt: string;
  description: string;
  merchant: string | null;
  reference: string | null;
  categoryId: string | null;
  legKind: LegKind;
  reconciliationStatus: ReconciliationStatus;
  createdAt: string;
  updatedAt: string;
  accountName?: string;
  accountType?: AccountType;
  categoryName?: string;
}

export type EntryKind = 'income' | 'expense' | 'transfer' | 'unmatched_out' | 'unmatched_in';

/** User-facing transaction: one or two ledger legs grouped together. */
export interface TransactionEntry {
  id: string;
  kind: EntryKind;
  amountCents: number;
  occurredAt: string;
  description: string;
  merchant: string | null;
  reference: string | null;
  categoryId: string | null;
  categoryName: string | null;
  accountId: string | null;
  toAccountId: string | null;
  fromAccountId: string | null;
  reconciliationStatus: ReconciliationStatus;
  legs: LedgerLeg[];
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  amountCents: number;
  alertThresholdPct: number;
  rolloverCents: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetProgress {
  budget: Budget;
  period: string; // YYYY-MM
  spentCents: number;
  remainingCents: number;
  percentUsed: number;
  status: 'safe' | 'warning' | 'exceeded';
  projectedCents: number;
  dailyAllowanceCents: number;
  daysRemaining: number;
  recommendedDailyCents: number;
}

export interface Reconciliation {
  id: string;
  outLegId: string;
  inLegId: string;
  score: number;
  reasons: string[];
  status: 'confirmed' | 'dismissed';
  createdAt: string;
}

export interface MatchSuggestion {
  id: string;
  outLeg: LedgerLeg;
  inLeg: LedgerLeg;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
  amountDeltaCents: number;
  hoursApart: number;
}

export interface BudgetAlert {
  categoryId: string | null;
  categoryName: string;
  percentUsed: number;
  status: 'warning' | 'exceeded';
  message: string;
}

export type InsightType = 'pattern' | 'anomaly' | 'saving' | 'budget' | 'reconciliation' | 'cashflow';
export type InsightSeverity = 'positive' | 'info' | 'warning' | 'critical';

export interface Insight {
  key: string;
  type: InsightType;
  severity: InsightSeverity;
  title: string;
  body: string;
  action: string;
  confidence: number;
  evidence: Record<string, unknown>;
}

export interface InsightsResponse {
  engine: 'local-statistical' | 'llm-enhanced';
  generatedAt: string;
  summary: {
    totalInsights: number;
    critical: number;
    warnings: number;
    potentialMonthlySavingsCents: number;
  };
  insights: Insight[];
}

export interface DashboardSummary {
  period: string;
  currency: string;
  totalBalanceCents: number;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  savingsRatePct: number;
  transactionCount: number;
  pendingReconciliations: number;
  accounts: Account[];
  recentEntries: TransactionEntry[];
  trend: TrendPoint[];
  categoryBreakdown: CategorySlice[];
  budgets: BudgetProgress[];
  topInsights: Insight[];
  alerts: BudgetAlert[];
}

export interface TrendPoint {
  period: string; // YYYY-MM or YYYY-MM-DD
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

export interface CategorySlice {
  categoryId: string | null;
  categoryName: string;
  amountCents: number;
  percent: number;
  color: string;
  transactionCount: number;
}
