import type { AdvisorContext } from './advisor.js';
import { formatMoney } from '../domain/money.js';

interface LlmInsight {
  key?: string;
  type?: string;
  severity?: string;
  title?: string;
  body?: string;
  action?: string;
  confidence?: number;
}

const ALLOWED_TYPES = new Set(['pattern', 'anomaly', 'saving', 'budget', 'reconciliation', 'cashflow']);
const ALLOWED_SEVERITIES = new Set(['positive', 'info', 'warning', 'critical']);

function buildPrompt(ctx: AdvisorContext, localTitles: string[]): string {
  const { currency, accounts, month, trend, breakdown, progress, totals, suggestions } = ctx;
  const money = (c: number) => formatMoney(c, currency);
  return [
    'You are Akiba, a friendly, practical personal finance coach for a Kenyan user tracking M-Pesa, cash, and bank accounts.',
    'Using ONLY the aggregated statistics below, give 2-3 additional concise, actionable insights that are NOT duplicates of the listed existing insights.',
    'Focus on spending habits, cashflow between M-Pesa/cash/bank, or concrete savings ideas. Never invent numbers or transaction details.',
    'Return strict JSON: {"insights":[{"title":"...","body":"...","action":"...","severity":"info|warning|positive|critical","type":"pattern|anomaly|saving|budget|reconciliation|cashflow","confidence":0.0-1.0}]}',
    '',
    `Month: ${month.period}, days remaining: ${month.daysRemaining}`,
    `Accounts: ${accounts.map((a) => `${a.name}(${a.type})=${money(a.balanceCents ?? 0)}`).join(', ')}`,
    `Income: ${money(totals.incomeCents)}, Expenses: ${money(totals.expenseCents)}, Net: ${money(totals.netCents)}`,
    `Monthly trend: ${trend.map((t) => `${t.period}: in ${money(t.incomeCents)} / out ${money(t.expenseCents)}`).join('; ')}`,
    `Expense categories: ${breakdown.slice(0, 8).map((b) => `${b.categoryName}=${money(b.amountCents)} (${b.percent}%)`).join(', ')}`,
    `Budgets: ${progress.map((p) => `${p.budget.categoryName ?? 'Overall'}: ${p.percentUsed}% of ${money(p.budget.amountCents+p.budget.rolloverCents)}, projected ${money(p.projectedCents)}`).join('; ')}`,
    `Unmatched reconciliation suggestions: ${suggestions.length}`,
    `Existing insight titles (do not repeat): ${localTitles.join(' | ')}`,
  ].join('\n');
}

export async function enrichWithLlm(
  ctx: AdvisorContext,
  localTitles: string[],
): Promise<LlmInsight[] | null> {
  const apiKey = process.env.AKIBA_LLM_API_KEY;
  if (!apiKey) return null;
  const baseUrl = (process.env.AKIBA_LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = process.env.AKIBA_LLM_MODEL || 'gpt-4o-mini';
  const timeoutMs = Number(process.env.AKIBA_LLM_TIMEOUT_MS || 8000);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You return only valid JSON. Be concise, specific and encouraging.' },
          { role: 'user', content: buildPrompt(ctx, localTitles) },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as { insights?: LlmInsight[] };
    if (!Array.isArray(parsed.insights)) return null;
    return parsed.insights
      .filter((i) => i.title && i.body && i.action)
      .slice(0, 3)
      .map((i) => ({
        ...i,
        type: ALLOWED_TYPES.has(i.type || '') ? i.type : 'pattern',
        severity: ALLOWED_SEVERITIES.has(i.severity || '') ? i.severity : 'info',
        confidence: typeof i.confidence === 'number' ? Math.min(1, Math.max(0, i.confidence)) : 0.7,
      }));
  } catch (err) {
    console.warn('[akiba] LLM enrichment unavailable, using local engine:', (err as Error).message);
    return null;
  }
}
