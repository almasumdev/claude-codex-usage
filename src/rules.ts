// When to ask again, and when to notify. No vscode import.
import { Alerted, LimitWindow, Outcome, ProviderId, ProviderState } from './types';

export const WARN_PERCENT = 75;
export const HIGH_PERCENT = 90;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const MAX_BACKOFF_MS = 30 * MINUTE;
/** Reset times this close together belong to the same period. */
const SAME_PERIOD_MS = 15 * MINUTE;

export function clampMinutes(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 5;
  return Math.min(60, Math.max(2, n));
}

/** Doubles with each failure, never shorter than the normal interval. */
export function backoffMs(intervalMs: number, failures: number): number {
  return Math.max(intervalMs, Math.min(intervalMs * 2 ** Math.min(failures, 10), MAX_BACKOFF_MS));
}

/** The retry-after header: seconds or an HTTP date. At most one day. */
export function parseRetryAfter(header: string | null | undefined, now: number): number | undefined {
  if (!header) return undefined;
  const text = header.trim();
  const ms = /^\d+$/.test(text) ? Number(text) * 1000 : Date.parse(text) - now;
  if (!Number.isFinite(ms)) return undefined;
  return Math.min(DAY, Math.max(0, ms));
}

export function applyOutcome(
  previous: ProviderState | undefined,
  outcome: Outcome,
  now: number,
  intervalMs: number,
): ProviderState {
  if (outcome.ok) {
    return {
      windows: outcome.windows,
      fetchedAt: now,
      checkedAt: now,
      nextAllowedAt: now + intervalMs,
      blockedUntil: 0,
      failures: 0,
      problem: null,
    };
  }

  const { problem, retryAfterMs } = outcome;
  // These are answers, not faults, so there is nothing to back off from.
  const steady = problem === 'signedOut' || problem === 'noLimits' || problem === 'outdated';
  const failures = steady ? 0 : (previous?.failures ?? 0) + 1;
  let wait = steady ? intervalMs : backoffMs(intervalMs, failures);
  let blockedUntil = 0;
  if (problem === 'rateLimited') {
    wait = Math.max(wait, retryAfterMs ?? 0);
    blockedUntil = now + (retryAfterMs || wait);
  }
  // Keep the last good numbers, unless this sign-in has none.
  const keep = problem !== 'noLimits';
  return {
    windows: keep ? (previous?.windows ?? []) : [],
    fetchedAt: keep ? (previous?.fetchedAt ?? null) : null,
    checkedAt: now,
    nextAllowedAt: now + wait,
    blockedUntil,
    failures,
    problem,
  };
}

/** True when the provider has not asked us to wait. */
export function canRefresh(state: ProviderState | undefined, now: number): boolean {
  if (!state) return true;
  // A wait longer than a day means the clock moved.
  return now >= state.blockedUntil || state.blockedUntil - now > DAY;
}

export function isDue(state: ProviderState | undefined, now: number, intervalMs: number): boolean {
  if (!state) return true;
  if (!canRefresh(state, now)) return false;
  if (state.checkedAt > now + MINUTE) return true;
  // A shorter interval in settings applies right away, but never cuts a back-off short.
  const next =
    state.failures === 0 ? Math.min(state.nextAllowedAt, state.checkedAt + intervalMs) : state.nextAllowedAt;
  return now >= next;
}

export interface AlertEvent {
  type: 'high' | 'reset';
  provider: ProviderId;
  label: string;
  usedPercent: number;
  resetsAt: number | null;
}

/**
 * Call after each good answer. Returns the new record of high limits and the
 * notifications to show: one when a limit reaches the high mark, and one when
 * such a limit has reset.
 */
export function decideAlerts(
  provider: ProviderId,
  windows: LimitWindow[],
  alerted: Record<string, Alerted>,
  now: number,
): { alerted: Record<string, Alerted>; events: AlertEvent[] } {
  const next: Record<string, Alerted> = { ...alerted };
  const events: AlertEvent[] = [];
  const prefix = `${provider}|`;

  for (const [key, record] of Object.entries(alerted)) {
    if (!key.startsWith(prefix)) continue;
    const current = windows.find((w) => prefix + w.key === key);
    const passed = record.resetsAt !== null && now >= record.resetsAt;
    // A reset from more than a day ago is old news.
    if (passed && now - (record.resetsAt as number) > DAY) {
      delete next[key];
      continue;
    }
    const samePeriod =
      current !== undefined &&
      current.resetsAt !== null &&
      record.resetsAt !== null &&
      Math.abs(current.resetsAt - record.resetsAt) <= SAME_PERIOD_MS;
    // A limit can drop out of the answer. That only counts as a reset after its time.
    const reset = current ? current.usedPercent < HIGH_PERCENT && (passed || !samePeriod) : passed;
    if (reset) {
      delete next[key];
      events.push({
        type: 'reset',
        provider,
        label: current?.label ?? record.label,
        usedPercent: current?.usedPercent ?? 0,
        resetsAt: current?.resetsAt ?? null,
      });
    }
  }

  for (const window of windows) {
    if (window.usedPercent < HIGH_PERCENT) continue;
    if (window.resetsAt !== null && window.resetsAt <= now) continue;
    const key = prefix + window.key;
    const record = next[key];
    const newPeriod =
      !record ||
      (record.resetsAt !== null && window.resetsAt !== null && window.resetsAt - record.resetsAt > SAME_PERIOD_MS);
    if (newPeriod) {
      next[key] = { label: window.label, resetsAt: window.resetsAt };
      events.push({
        type: 'high',
        provider,
        label: window.label,
        usedPercent: window.usedPercent,
        resetsAt: window.resetsAt,
      });
    } else if (record.resetsAt === null && window.resetsAt !== null) {
      next[key] = { label: record.label, resetsAt: window.resetsAt };
    }
  }

  return { alerted: next, events };
}
