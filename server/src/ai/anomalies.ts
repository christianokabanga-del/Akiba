import type { LedgerLeg } from '../domain/types.js';
import { formatMoney } from '../domain/money.js';
import { mean, robustZScore } from './statistics.js';

export interface AnomalyCandidate {
  leg: LedgerLeg;
  zScore: number;
  ratioToTypical: number;
  typicalCents: number;
  reason: string;
}

/**
 * Find unusually large expenses using a category-aware robust z-score (MAD-based),
 * falling back to an overall expense baseline when a category has too few samples.
 */
export function detectExpenseAnomalies(legs: LedgerLeg[], threshold = 3.5): AnomalyCandidate[] {
  const expenses = legs.filter((l) => l.legKind === 'expense' && l.direction === 'out');
  if (expenses.length < 6) return [];

  const byCategory = new Map<string, LedgerLeg[]>();
  for (const e of expenses) {
    const key = e.categoryId ?? 'uncategorised';
    byCategory.set(key, [...(byCategory.get(key) ?? []), e]);
  }
  const overallAmounts = expenses.map((e) => e.amountCents);
  const overallTypical = mean(overallAmounts);
  const candidates: AnomalyCandidate[] = [];

  for (const e of expenses) {
    const peers = byCategory.get(e.categoryId ?? 'uncategorised') ?? [];
    const useCategory = peers.length >= 5;
    const amounts = useCategory ? peers.map((p) => p.amountCents) : overallAmounts;
    const z = robustZScore(e.amountCents, amounts);
    const typical = useCategory ? mean(amounts) : overallTypical;
    const ratio = typical > 0 ? e.amountCents / typical : 0;
    if (z >= threshold && ratio >= 2) {
      candidates.push({
        leg: e,
        zScore: Math.round(z * 10) / 10,
        ratioToTypical: Math.round(ratio * 10) / 10,
        typicalCents: Math.round(typical),
        reason: useCategory
          ? `${formatMoney(e.amountCents)} is ${ratio.toFixed(1)}× the usual ${formatMoney(Math.round(typical))} in ${e.categoryName ?? 'this category'}`
          : `${formatMoney(e.amountCents)} is ${ratio.toFixed(1)}× your typical expense of ${formatMoney(Math.round(typical))}`,
      });
    }
  }
  return candidates.sort((a, b) => b.zScore - a.zScore).slice(0, 5);
}

/** Repeated merchant/category charges that indicate subscriptions or habits. */
export function detectRecurring(outLegs: LedgerLeg[]): Array<{ label: string; count: number; totalCents: number; avgCents: number }> {
  const groups = new Map<string, LedgerLeg[]>();
  for (const l of outLegs) {
    if (l.legKind !== 'expense') continue;
    const label = (l.merchant || l.description || '').trim().toLowerCase();
    if (label.length < 3) continue;
    groups.set(label, [...(groups.get(label) ?? []), l]);
  }
  return [...groups.entries()]
    .filter(([, items]) => items.length >= 3)
    .map(([label, items]) => ({
      label,
      count: items.length,
      totalCents: items.reduce((s, i) => s + i.amountCents, 0),
      avgCents: Math.round(mean(items.map((i) => i.amountCents))),
    }))
    .sort((a, b) => b.totalCents - a.totalCents)
    .slice(0, 6);
}
