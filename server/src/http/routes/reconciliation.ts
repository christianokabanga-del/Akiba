import { Router } from 'express';
import { getDb } from '../../db/connection.js';
import {
  confirmMatch, dismissMatch, getUnmatchedLegs, listReconciliations,
  setLegIgnored, suggestMatches, unmatchGroup,
} from '../../domain/reconciliation.js';
import { confirmMatchSchema, dismissMatchSchema } from '../validation.js';
import { httpError } from '../helpers.js';

export const reconciliationRouter = Router();

reconciliationRouter.get('/suggestions', (req, res) => {
  const minScore = Math.min(100, Math.max(0, Number(req.query.minScore) || 40));
  res.json({ suggestions: suggestMatches(getDb(), minScore, 20) });
});

reconciliationRouter.get('/unmatched', (_req, res) => {
  res.json(getUnmatchedLegs(getDb()));
});

reconciliationRouter.get('/', (req, res) => {
  const status = req.query.status === 'confirmed' || req.query.status === 'dismissed' ? req.query.status : undefined;
  res.json({ reconciliations: listReconciliations(getDb(), status) });
});

reconciliationRouter.post('/confirm', (req, res) => {
  const parsed = confirmMatchSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid match');
  try {
    const result = confirmMatch(getDb(), parsed.data.outLegId, parsed.data.inLegId, {
      score: parsed.data.score,
      reasons: parsed.data.reasons,
    });
    res.json({ ...result, reconciled: true });
  } catch (err) {
    throw httpError(400, (err as Error).message);
  }
});

reconciliationRouter.post('/dismiss', (req, res) => {
  const parsed = dismissMatchSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid match');
  dismissMatch(getDb(), parsed.data.outLegId, parsed.data.inLegId);
  res.json({ dismissed: true });
});

reconciliationRouter.post('/auto-confirm', (req, res) => {
  const threshold = Math.min(100, Math.max(70, Number(req.body?.minScore) || 85));
  const suggestions = suggestMatches(getDb(), threshold, 50);
  const confirmed: string[] = [];
  for (const s of suggestions) {
    try {
      confirmMatch(getDb(), s.outLeg.id, s.inLeg.id, { score: s.score, reasons: s.reasons });
      confirmed.push(s.id);
    } catch { /* skip pairs invalidated by earlier confirmations */ }
  }
  res.json({ confirmed: confirmed.length, ids: confirmed });
});

reconciliationRouter.post('/ignore', (req, res) => {
  const legId = String(req.body?.legId || '');
  const ignored = Boolean(req.body?.ignored ?? true);
  const ok = setLegIgnored(getDb(), legId, ignored);
  if (!ok) throw httpError(400, 'Leg not found or not unmatched');
  res.json({ ok });
});

reconciliationRouter.post('/unmatch', (req, res) => {
  const groupId = String(req.body?.groupId || '');
  const ok = unmatchGroup(getDb(), groupId);
  if (!ok) throw httpError(400, 'Not a two-sided transfer that can be unmatched');
  res.json({ unmatched: true });
});
