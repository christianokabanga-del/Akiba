import type { Db } from '../db/connection.js';
import { plainAll } from '../db/connection.js';
import { getSetting } from '../db/connection.js';
import { generateInsights } from './advisor.js';
import { enrichWithLlm } from './llm.js';
import type { Insight, InsightsResponse } from '../domain/types.js';

function dismissedKeys(db: Db): Set<string> {
  return new Set(
    plainAll<{ insight_key: string }>(db.prepare('SELECT insight_key FROM insight_dismissals').all()).map(
      (r) => r.insight_key,
    ),
  );
}

export async function buildInsightsResponse(db: Db): Promise<InsightsResponse> {
  const currency = getSetting(db, 'currency', 'KES');
  const { buildAdvisorContext } = await import('./advisor.js');
  const ctx = buildAdvisorContext(db, currency);
  const local = generateInsights(ctx);
  const dismissed = dismissedKeys(db);

  let insights: Insight[] = local.filter((i) => !dismissed.has(i.key));
  let engine: InsightsResponse['engine'] = 'local-statistical';

  const llm = await enrichWithLlm(ctx, local.map((i) => i.title));
  if (llm?.length) {
    engine = 'llm-enhanced';
    const extra = llm.map((i, idx) => ({
      key: `llm-${idx}-${(i.title || '').toLowerCase().replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`,
      type: (i.type || 'pattern') as Insight['type'],
      severity: (i.severity || 'info') as Insight['severity'],
      title: i.title!,
      body: i.body!,
      action: i.action!,
      confidence: i.confidence ?? 0.7,
      evidence: { source: 'llm' },
    }));
    insights = [...insights, ...extra.filter((i) => !dismissed.has(i.key))].sort((a, b) => b.confidence - a.confidence);
  }

  const potentialMonthlySavingsCents = insights
    .filter((i) => i.type === 'saving')
    .reduce((sum, i) => sum + (Number(i.evidence.potentialSavingsCents || i.evidence.targetCutCents) || 0), 0);

  return {
    engine,
    generatedAt: new Date().toISOString(),
    summary: {
      totalInsights: insights.length,
      critical: insights.filter((i) => i.severity === 'critical').length,
      warnings: insights.filter((i) => i.severity === 'warning').length,
      potentialMonthlySavingsCents,
    },
    insights,
  };
}

export function dismissInsight(db: Db, key: string): void {
  db.prepare('INSERT OR IGNORE INTO insight_dismissals (insight_key, dismissed_at) VALUES (?, ?)')
    .run(key, new Date().toISOString());
}

export function clearDismissedInsights(db: Db): void {
  db.prepare('DELETE FROM insight_dismissals').run();
}
