export type AccountType = 'mpesa' | 'cash' | 'bank';
export type EntryKind = 'income' | 'expense' | 'transfer' | 'unmatched_out' | 'unmatched_in';
export type InsightSeverity = 'positive' | 'info' | 'warning' | 'critical';
export type InsightType = 'pattern' | 'anomaly' | 'saving' | 'budget' | 'reconciliation' | 'cashflow';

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
  balanceCents: number;
  totalInCents: number;
  totalOutCents: number;
}

export interface Category {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  icon: string;
  color: string;
  isSystem: boolean;
}

export interface LedgerLeg {
  id: string;
  groupId: string;
  direction: 'in' | 'out';
  accountId: string;
  amountCents: number;
  occurredAt: string;
  description: string;
  merchant: string | null;
  reference: string | null;
  categoryId: string | null;
  legKind: string;
  reconciliationStatus: 'settled' | 'unmatched' | 'ignored';
  accountName?: string;
  accountType?: AccountType;
  categoryName?: string;
}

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
  fromAccountId: string | null;
  toAccountId: string | null;
  reconciliationStatus: 'settled' | 'unmatched' | 'ignored';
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
}

export interface BudgetProgress {
  budget: Budget;
  period: string;
  spentCents: number;
  remainingCents: number;
  percentUsed: number;
  status: 'safe' | 'warning' | 'exceeded';
  projectedCents: number;
  dailyAllowanceCents: number;
  daysRemaining: number;
  recommendedDailyCents: number;
}

export interface BudgetAlert {
  categoryId: string | null;
  categoryName: string;
  percentUsed: number;
  status: 'warning' | 'exceeded';
  message: string;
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

export interface Reconciliation {
  id: string;
  outLegId: string;
  inLegId: string;
  score: number;
  reasons: string[];
  status: 'confirmed' | 'dismissed';
  createdAt: string;
}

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

export interface TrendPoint {
  period: string;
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

export interface AnalyticsResponse {
  period: string;
  totals: { incomeCents: number; expenseCents: number; netCents: number; transactionCount: number };
  monthlyTrend: TrendPoint[];
  dailyTrend: TrendPoint[];
  expenseBreakdown: CategorySlice[];
  incomeBreakdown: CategorySlice[];
  topMerchants: Array<{ merchant: string; amountCents: number; count: number; categoryName: string | null }>;
  balanceHistory: Array<{ date: string; balanceCents: number }>;
}

export interface EntryInput {
  kind: 'income' | 'expense' | 'transfer';
  amountCents: number;
  occurredAt: string;
  description: string;
  merchant?: string | null;
  reference?: string | null;
  categoryId?: string | null;
  accountId?: string;
  toAccountId?: string;
  recordSide?: 'both' | 'out' | 'in';
}
