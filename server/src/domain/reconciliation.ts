import type { Db } from '../db/connection.js';
import { nowIso, plainAll, uid } from '../db/connection.js';
import { getLeg, getLegsByGroup, listLegs } from './ledger.js';
import { formatMoney } from './money.js';
import type { LedgerLeg, MatchSuggestion, Reconciliation } from './types.js';

const STOPWORDS = new Set([
  'cash', 'withdrawal', 'withdraw', 'deposit', 'transfer', 'from', 'to', 'the', 'and',
  'mpesa', 'm-pesa', 'bank', 'agent', 'atm', 'account', 'sent', 'received', 'via',
]);

function tokens(text: string | null | undefined): Set<string> {
  return new Set(
    (text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t)),
  );
}

function sharedReferenceToken(a: string | null, b: string | null): string | null {
  const parse = (s: string | null) =>
    (s || '').toUpperCase().match(/[A-Z0-9]{6,}/g) ?? [];
  const setA = new Set(parse(a));
  for (const token of parse(b)) {
    if (setA.has(token)) return token;
  }
  return null;
}

function tokenOverlap(a: string | null, b: string | null): { overlap: string[]; ratio: number } {
  const setA = tokens(a);
  const setB = tokens(b);
  if (!setA.size || !setB.size) return { overlap: [], ratio: 0 };
  const shared = [...setA].filter((t) => setB.has(t));
  return { overlap: shared, ratio: shared.length / new Set([...setA, ...setB]).size };
}

export interface ScoredPair {
  score: number;
  reasons: string[];
  amountDeltaCents: number;
  hoursApart: number;
}

/**
 * Score how likely an unmatched outflow and an unmatched inflow are two sides
 * of the same physical movement of money (e.g. ATM withdrawal -> cash in hand).
 */
export function scorePair(outLeg: LedgerLeg, inLeg: LedgerLeg): ScoredPair {
  let score = 0;
  const reasons: string[] = [];
  const delta = Math.abs(outLeg.amountCents - inLeg.amountCents);
  const amountDeltaCents = delta;
  const outTime = Date.parse(outLeg.occurredAt);
  const inTime = Date.parse(inLeg.occurredAt);
  const hoursApart = Math.abs(outTime - inTime) / 3_600_000;
  const currency = 'KES';

  // 1. Amount (0-45): exact match wins; small deltas can be legitimate fees.
  if (delta === 0) {
    score += 45;
    reasons.push(`Exact amount match (${formatMoney(outLeg.amountCents, currency)})`);
  } else {
    const rel = delta / Math.max(outLeg.amountCents, inLeg.amountCents);
    if (rel <= 0.02 || delta <= 10000) {
      score += 36;
      reasons.push(`Near-exact amount: ${formatMoney(delta, currency)} difference (likely withdrawal fee)`);
    } else if (rel <= 0.05 || delta <= 50000) {
      score += 22;
      reasons.push(`Similar amounts: ${formatMoney(delta, currency)} apart`);
    } else if (rel <= 0.12) {
      score += 8;
    }
  }

  // 2. Time proximity (0-25)
  if (hoursApart <= 2) {
    score += 25;
    reasons.push('Recorded within 2 hours of each other');
  } else if (hoursApart <= 12) {
    score += 20;
    reasons.push('Same-day timing');
  } else if (hoursApart <= 24) {
    score += 15;
    reasons.push('Within 24 hours');
  } else if (hoursApart <= 72) {
    score += 8;
    reasons.push('Within 3 days');
  } else if (hoursApart <= 168) {
    score += 3;
  }

  // 3. Account affinity (0-15): cash <-> bank/mpesa is the classic withdrawal/deposit pair
  const outType = outLeg.accountType;
  const inType = inLeg.accountType;
  const toCash = outType !== 'cash' && inType === 'cash';
  const fromCash = outType === 'cash' && inType !== 'cash';
  if (toCash) {
    score += 15;
    reasons.push(`${outType?.toUpperCase()} → Cash withdrawal pattern`);
  } else if (fromCash) {
    score += 15;
    reasons.push(`Cash → ${inType?.toUpperCase()} deposit pattern`);
  } else if (outLeg.accountId !== inLeg.accountId) {
    score += 9;
    reasons.push('Transfer between two distinct accounts');
  } else {
    score -= 15; // same account cannot be a transfer to itself
    reasons.push('Same account on both sides (unlikely)');
  }

  // 4. Shared M-Pesa / bank reference code (0-10)
  const sharedRef = sharedReferenceToken(outLeg.reference, inLeg.reference) ||
    sharedReferenceToken(outLeg.reference, inLeg.description) ||
    sharedReferenceToken(outLeg.description, inLeg.reference);
  if (sharedRef) {
    score += 10;
    reasons.push(`Shared reference code ${sharedRef}`);
  }

  // 5. Description overlap (0-5)
  const text = tokenOverlap(`${outLeg.description} ${outLeg.merchant ?? ''}`, `${inLeg.description} ${inLeg.merchant ?? ''}`);
  if (text.overlap.length) {
    const pts = Math.min(5, Math.ceil(text.ratio * 10));
    score += pts;
    reasons.push(`Matching note keywords: ${text.overlap.slice(0, 3).join(', ')}`);
  }

  return { score: Math.max(0, Math.min(100, score)), reasons, amountDeltaCents, hoursApart };
}

interface ReconRow {
  id: string;
  out_leg_id: string;
  in_leg_id: string;
  score: number;
  reasons_json: string;
  status: 'confirmed' | 'dismissed';
  created_at: string;
}

function mapRecon(row: ReconRow): Reconciliation {
  return {
    id: row.id,
    outLegId: row.out_leg_id,
    inLegId: row.in_leg_id,
    score: row.score,
    reasons: JSON.parse(row.reasons_json || '[]') as string[],
    status: row.status,
    createdAt: row.created_at,
  };
}

export function listReconciliations(db: Db, status?: 'confirmed' | 'dismissed'): Reconciliation[] {
  const rows = status
    ? plainAll<ReconRow>(db.prepare('SELECT * FROM reconciliations WHERE status = ? ORDER BY created_at DESC').all(status))
    : plainAll<ReconRow>(db.prepare('SELECT * FROM reconciliations ORDER BY created_at DESC').all());
  return rows.map(mapRecon);
}

export function suggestMatches(db: Db, minScore = 40, limit = 12): MatchSuggestion[] {
  const outLegs = listLegs(db, "WHERE t.reconciliation_status = 'unmatched' AND t.direction = 'out'").slice(0, 250);
  const inLegs = listLegs(db, "WHERE t.reconciliation_status = 'unmatched' AND t.direction = 'in'").slice(0, 250);
  const dismissed = new Set(
    listReconciliations(db, 'dismissed').map((r) => `${r.outLegId}|${r.inLegId}`),
  );
  const suggestions: MatchSuggestion[] = [];
  for (const outLeg of outLegs) {
    for (const inLeg of inLegs) {
      if (dismissed.has(`${outLeg.id}|${inLeg.id}`)) continue;
      const s = scorePair(outLeg, inLeg);
      const maxDelta = Math.min(50000, Math.max(outLeg.amountCents, inLeg.amountCents) * 0.12);
      if (s.score < minScore || s.amountDeltaCents > maxDelta) continue;
      suggestions.push({
        id: `${outLeg.id}|${inLeg.id}`,
        outLeg,
        inLeg,
        score: s.score,
        confidence: s.score >= 80 ? 'high' : s.score >= 60 ? 'medium' : 'low',
        reasons: s.reasons,
        amountDeltaCents: s.amountDeltaCents,
        hoursApart: Math.round(s.hoursApart * 10) / 10,
      });
    }
  }
  suggestions.sort((a, b) => b.score - a.score || a.hoursApart - b.hoursApart);
  return suggestions.slice(0, limit);
}

/** Confirm two unmatched legs as the two sides of a single transfer. */
export function confirmMatch(
  db: Db,
  outLegId: string,
  inLegId: string,
  overrides?: { score?: number; reasons?: string[] },
): { reconciliation: Reconciliation; groupId: string } {
  const outLeg = getLeg(db, outLegId);
  const inLeg = getLeg(db, inLegId);
  if (!outLeg || !inLeg) throw new Error('One or both legs not found');
  if (outLeg.direction !== 'out' || inLeg.direction !== 'in') throw new Error('Must pair an outflow with an inflow');
  if (outLeg.reconciliationStatus !== 'unmatched' || inLeg.reconciliationStatus !== 'unmatched') {
    throw new Error('Both legs must be unmatched to reconcile them');
  }
  if (outLeg.accountId === inLeg.accountId) throw new Error('A transfer cannot have the same source and destination');

  const scored = scorePair(outLeg, inLeg);
  const score = overrides?.score ?? scored.score;
  const reasons = overrides?.reasons ?? scored.reasons;
  const groupId = uid('grp');
  const reconId = uid('rec');
  const ts = nowIso();

  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO reconciliations (id, out_leg_id, in_leg_id, score, reasons_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(reconId, outLegId, inLegId, score, JSON.stringify(reasons), 'confirmed', ts);
    db.prepare("UPDATE transactions SET group_id = ?, reconciliation_status = 'settled', updated_at = ? WHERE id IN (?, ?)")
      .run(groupId, ts, outLegId, inLegId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { reconciliation: mapRecon(plainAll<ReconRow>(db.prepare('SELECT * FROM reconciliations WHERE id = ?').all(reconId))[0]), groupId };
}

export function dismissMatch(db: Db, outLegId: string, inLegId: string): void {
  const scored = scorePair(getLeg(db, outLegId)!, getLeg(db, inLegId)!);
  db.prepare(
    `INSERT OR IGNORE INTO reconciliations (id, out_leg_id, in_leg_id, score, reasons_json, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'dismissed', ?)`,
  ).run(uid('rec'), outLegId, inLegId, scored.score, JSON.stringify(scored.reasons), nowIso());
}

export function setLegIgnored(db: Db, legId: string, ignored: boolean): boolean {
  const leg = getLeg(db, legId);
  if (!leg || leg.reconciliationStatus !== 'unmatched') return false;
  db.prepare('UPDATE transactions SET reconciliation_status = ?, updated_at = ? WHERE id = ?')
    .run(ignored ? 'ignored' : 'unmatched', nowIso(), legId);
  return true;
}

/** Undo a confirmed reconciliation, returning the two legs to the unmatched queue. */
export function unmatchGroup(db: Db, groupId: string): boolean {
  const legs = getLegsByGroup(db, groupId);
  if (legs.length !== 2 || legs[0].direction === legs[1].direction) return false;
  db.exec('BEGIN');
  try {
    db.prepare("DELETE FROM reconciliations WHERE status = 'confirmed' AND ((out_leg_id = ? AND in_leg_id = ?) OR (out_leg_id = ? AND in_leg_id = ?))")
      .run(legs.find((l) => l.direction === 'out')!.id, legs.find((l) => l.direction === 'in')!.id,
        legs.find((l) => l.direction === 'in')!.id, legs.find((l) => l.direction === 'out')!.id);
    for (const leg of legs) {
      db.prepare("UPDATE transactions SET group_id = ?, reconciliation_status = 'unmatched', updated_at = ? WHERE id = ?")
        .run(uid('grp'), nowIso(), leg.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

export function getUnmatchedLegs(db: Db): { outflows: LedgerLeg[]; inflows: LedgerLeg[]; ignored: LedgerLeg[] } {
  return {
    outflows: listLegs(db, "WHERE t.reconciliation_status = 'unmatched' AND t.direction = 'out'"),
    inflows: listLegs(db, "WHERE t.reconciliation_status = 'unmatched' AND t.direction = 'in'"),
    ignored: listLegs(db, "WHERE t.reconciliation_status = 'ignored'"),
  };
}
