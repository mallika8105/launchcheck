/** Pure alerting rules, kept separate so they can be unit-tested. */

export const ALERT_COOLDOWN_MS = 15 * 60_000;
export const ROLLING_WINDOW = 10;
/** Slow samples (of the rolling window) needed before latency pages anyone. */
export const SLOW_SAMPLES_TO_ALERT = 3;

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  // Linear interpolation: same definition as PostgreSQL PERCENTILE_CONT
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return Math.round((sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (rank - lo)) * 100) / 100;
}

export interface ProbeOutcome {
  httpStatus: number | null;
  latencyMs: number;
  error?: string | null;
}

export type AlertReason = "is down" | "returned an error" | "is slow" | null;

/**
 * Down/erroring endpoints alert immediately. Slowness alerts only when it is sustained
 * (>= 3 of the last 10 successful probes over the threshold): with few samples P95 is
 * effectively the single slowest request, and one outlier shouldn't page anyone.
 */
export function alertReason(latest: ProbeOutcome, recentLatencies: number[], thresholdMs: number): AlertReason {
  if (latest.httpStatus === null) return "is down";
  if (latest.httpStatus < 200 || latest.httpStatus >= 300) return "returned an error";
  const slow = recentLatencies.slice(0, ROLLING_WINDOW).filter((ms) => ms > thresholdMs).length;
  if (latest.latencyMs > thresholdMs && slow >= SLOW_SAMPLES_TO_ALERT) return "is slow";
  return null;
}

export function inCooldown(lastAlertAt: Date | null, now = Date.now()): boolean {
  return lastAlertAt !== null && now - lastAlertAt.getTime() < ALERT_COOLDOWN_MS;
}
