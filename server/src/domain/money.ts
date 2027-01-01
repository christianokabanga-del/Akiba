/**
 * All monetary values in Akiba are integer minor units (cents).
 * KES 1,250.50 => 125050. This avoids floating-point drift in ledgers.
 */

export function toCents(value: number | string): number {
  const n = typeof value === 'string' ? Number(value.replace(/[\s,]/g, '')) : value;
  if (!Number.isFinite(n)) throw new Error('Invalid monetary amount');
  const cents = Math.round(n * 100);
  if (!Number.isSafeInteger(cents)) throw new Error('Amount out of safe range');
  return cents;
}

export function fromCents(cents: number): number {
  return cents / 100;
}

export function formatMoney(cents: number, currency = 'KES'): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString('en-KE');
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${currency} ${whole}.${frac}`;
}

export function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundCents(value: number): number {
  return Math.round(value);
}
