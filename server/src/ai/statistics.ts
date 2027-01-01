export function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median Absolute Deviation — robust to extreme outliers unlike standard deviation. */
export function mad(values: number[]): number {
  if (!values.length) return 0;
  const med = median(values);
  return median(values.map((v) => Math.abs(v - med)));
}

/** Modified z-score using MAD; ~1.4826 scales MAD to match stddev for normal data. */
export function robustZScore(value: number, values: number[]): number {
  if (values.length < 4) return 0;
  const med = median(values);
  // Floor the scale at 8% of the median (and KES 1) so tightly clustered
  // recurring bills with zero MAD do not generate false anomaly alerts.
  const scale = Math.max(1.4826 * mad(values), 0.08 * Math.abs(med), 100);
  if (scale === 0) return 0;
  return (value - med) / scale;
}

export function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}

export function percentDelta(current: number, previous: number): number {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}
