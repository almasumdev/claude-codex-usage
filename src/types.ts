export type ProviderId = 'claude' | 'codex';

export const PROVIDERS: readonly ProviderId[] = ['claude', 'codex'];

export const NAMES: Record<ProviderId, string> = { claude: 'Claude', codex: 'Codex' };

export interface LimitWindow {
  /** Stable identity of this limit, used to notify once per reset period. */
  key: string;
  label: string;
  usedPercent: number;
  /** Milliseconds since 1970, or null when the provider gives no reset time. */
  resetsAt: number | null;
}

export type Problem = 'signedOut' | 'noLimits' | 'offline' | 'rateLimited' | 'outdated' | 'error';

export type Outcome =
  | { ok: true; windows: LimitWindow[] }
  | { ok: false; problem: Problem; retryAfterMs?: number };

export interface ProviderState {
  windows: LimitWindow[];
  /** Time of the last good answer. */
  fetchedAt: number | null;
  /** Time of the last attempt, good or not. */
  checkedAt: number;
  nextAllowedAt: number;
  /** Set after "too many requests". A manual refresh waits for it too. */
  blockedUntil: number;
  failures: number;
  problem: Problem | null;
}

/** A limit that reached the high mark and has not reset yet. */
export interface Alerted {
  label: string;
  resetsAt: number | null;
}

export interface SharedState {
  providers: Partial<Record<ProviderId, ProviderState>>;
  alerted: Record<string, Alerted>;
}
