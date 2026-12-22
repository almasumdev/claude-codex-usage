// Makes sure all VS Code windows together send one request per interval.
import { AlertEvent, applyOutcome, canRefresh, decideAlerts, isDue } from './rules';
import { Store } from './store';
import { Outcome, ProviderId, SharedState } from './types';

export type Fetcher = (signal: AbortSignal) => Promise<Outcome>;

export interface PollRequest {
  providers: ProviderId[];
  intervalMs: number;
  /** Asked for by the user: skips the interval, not a "too many requests" wait. */
  manual: boolean;
}

const LOCK_WAIT_MS = 45_000;

export class Poller {
  private readonly abort = new AbortController();
  private readonly releases = new Set<() => void>();

  constructor(
    private readonly store: Store,
    private readonly fetchers: Record<ProviderId, Fetcher>,
    private readonly now: () => number = Date.now,
  ) {}

  /** Calls onResult as each provider answers, so a slow one does not hold up the other. */
  async poll(request: PollRequest, onResult: (provider: ProviderId, events: AlertEvent[]) => void): Promise<void> {
    const askedAt = this.now();
    const wanted = (state: SharedState) =>
      request.providers.filter((id) => {
        const provider = state.providers[id];
        const now = this.now();
        if (!request.manual) return isDue(provider, now, request.intervalMs);
        // Another window may have just done what the user asked for.
        return canRefresh(provider, now) && !(provider && provider.checkedAt >= askedAt);
      });

    if (this.abort.signal.aborted || wanted(this.store.load()).length === 0) return;

    let release = this.store.tryLock();
    while (!release && request.manual && !this.abort.signal.aborted && this.now() - askedAt < LOCK_WAIT_MS) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      release = this.store.tryLock();
    }
    if (!release) return;
    this.releases.add(release);

    try {
      // Read again now that we hold the lock.
      await Promise.all(
        wanted(this.store.load()).map(async (id) => {
          let outcome: Outcome;
          try {
            outcome = await this.fetchers[id](this.abort.signal);
          } catch {
            outcome = { ok: false, problem: 'error' };
          }
          if (this.abort.signal.aborted) return;

          // No await from here to save, so the two providers cannot overwrite each other.
          const state = this.store.load();
          const now = this.now();
          state.providers[id] = applyOutcome(state.providers[id], outcome, now, request.intervalMs);
          let events: AlertEvent[] = [];
          if (outcome.ok) {
            const decided = decideAlerts(id, outcome.windows, state.alerted, now);
            state.alerted = decided.alerted;
            events = decided.events;
          }
          if (this.store.save(state)) onResult(id, events);
        }),
      );
    } finally {
      this.releases.delete(release);
      release();
    }
  }

  dispose(): void {
    this.abort.abort();
    for (const release of this.releases) release();
    this.releases.clear();
  }
}
