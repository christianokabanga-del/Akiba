import { z } from 'zod';

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date/time');
const positiveCents = z.number().int().positive();

export const accountCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(['mpesa', 'cash', 'bank']),
  institution: z.string().trim().max(80).nullable().optional(),
  accountRef: z.string().trim().max(80).nullable().optional(),
  openingBalanceCents: z.number().int().optional(),
  currency: z.string().trim().min(3).max(3).optional(),
  color: z.string().trim().max(24).optional(),
});

export const accountUpdateSchema = accountCreateSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['income', 'expense']),
  icon: z.string().trim().max(30).optional(),
  color: z.string().trim().max(24).optional(),
});

export const entrySchema = z.object({
  kind: z.enum(['income', 'expense', 'transfer']),
  amountCents: positiveCents,
  occurredAt: isoDate,
  description: z.string().trim().max(200).default(''),
  merchant: z.string().trim().max(120).nullable().optional(),
  reference: z.string().trim().max(80).nullable().optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().optional(),
  toAccountId: z.string().optional(),
  recordSide: z.enum(['both', 'out', 'in']).optional(),
});

export const budgetCreateSchema = z.object({
  categoryId: z.string().nullable().optional(),
  amountCents: positiveCents,
  alertThresholdPct: z.number().int().min(1).max(200).optional(),
  rolloverCents: z.number().int().optional(),
});

export const budgetUpdateSchema = budgetCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const confirmMatchSchema = z.object({
  outLegId: z.string().min(1),
  inLegId: z.string().min(1),
  score: z.number().min(0).max(100).optional(),
  reasons: z.array(z.string()).optional(),
});

export const dismissMatchSchema = z.object({
  outLegId: z.string().min(1),
  inLegId: z.string().min(1),
});

export const importCsvSchema = z.object({
  csv: z.string().min(1),
  defaultAccountId: z.string().optional(),
  dryRun: z.boolean().optional(),
});

export function normalizeDate(input: string): string {
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date');
  return d.toISOString();
}
