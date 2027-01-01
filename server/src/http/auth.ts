import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

function secret(): string {
  return process.env.AKIBA_PASSCODE?.trim() || '';
}

export function sessionToken(): string {
  const s = secret();
  return createHmac('sha256', `akiba-session:${s}`).update('authorized').digest('hex');
}

export function isAuthEnabled(): boolean {
  return secret().length > 0;
}

export function verifyPasscode(input: string): boolean {
  const expected = secret();
  if (!expected) return true;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function authRequired(req: Request, res: Response, next: NextFunction): void {
  if (!isAuthEnabled()) return next();
  const header = req.headers.authorization || '';
  const provided = header.startsWith('Bearer ') ? header.slice(7) : '';
  const expected = sessionToken();
  if (provided.length === expected.length && timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
    return next();
  }
  res.status(401).json({ error: 'Unauthorized — enter your Akiba passcode' });
}
