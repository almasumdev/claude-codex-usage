// Turns provider answers and the shared file into our own shapes. No vscode import.
import { LimitWindow, Problem, ProviderState, PROVIDERS, SharedState } from './types';

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : undefined;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function percent(value: unknown): number | null {
  const n = num(value);
  return n === null ? null : Math.min(999, Math.max(0, Math.round(n)));
}

/**
 * Remote text ends up in the status bar list, hovers and notifications, so drop
 * control characters, link brackets and icon syntax, and keep it short.
 */
export function cleanText(value: unknown, max = 40): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, ' ')
    .replace(/[[\]]/g, '')
    .replace(/\$+(?=\()/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** "oauth_apps" becomes "Oauth apps". */
export function humanize(value: unknown): string {
  const text = cleanText(value).replace(/[_-]+/g, ' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

function uniqueKeys(windows: LimitWindow[]): LimitWindow[] {
  const seen = new Map<string, number>();
  return windows.map((w) => {
    const count = (seen.get(w.key) ?? 0) + 1;
    seen.set(w.key, count);
    return count === 1 ? w : { ...w, key: `${w.key}#${count}` };
  });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function windowLabel(minutes: number | null): string {
  if (minutes === null || minutes <= 0) return 'Limit';
  if (minutes === 10080) return 'Week';
  if (minutes % 10080 === 0) return plural(minutes / 10080, 'week');
  if (minutes % 1440 === 0) return plural(minutes / 1440, 'day');
  if (minutes % 60 === 0) return plural(minutes / 60, 'hour');
  return `${minutes} min`;
}

/** The result of the Codex "account/rateLimits/read" call. */
export function parseCodex(result: unknown): LimitWindow[] {
  const root = obj(result);
  if (!root) return [];

  let entries = Object.entries(obj(root.rateLimitsByLimitId) ?? {});
  if (entries.length === 0) {
    const single = obj(root.rateLimits);
    if (single) entries = [[cleanText(single.limitId) || 'codex', single]];
  }
  // The main limit goes first.
  entries.sort(([a], [b]) => Number(b === 'codex') - Number(a === 'codex'));

  const windows: LimitWindow[] = [];
  for (const [rawId, rawLimit] of entries) {
    const limit = obj(rawLimit);
    if (!limit) continue;
    const id = cleanText(rawId, 80) || 'codex';
    const name = cleanText(limit.limitName) || (id === 'codex' ? '' : humanize(id));

    const found: { minutes: number | null; window: LimitWindow }[] = [];
    for (const slot of ['primary', 'secondary']) {
      const raw = obj(limit[slot]);
      const used = percent(raw?.usedPercent);
      if (!raw || used === null) continue;
      const minutes = num(raw.windowDurationMins);
      const resets = num(raw.resetsAt);
      found.push({
        minutes,
        window: {
          key: `${id}:${minutes ?? slot}`,
          label: name ? `${windowLabel(minutes)}, ${name}` : windowLabel(minutes),
          usedPercent: used,
          resetsAt: resets === null || resets <= 0 ? null : resets * 1000,
        },
      });
    }
    found.sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity));
    windows.push(...found.map((f) => f.window));
  }
  return uniqueKeys(windows);
}

function isoTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

function claudeLimit(raw: unknown): LimitWindow | undefined {
  const limit = obj(raw);
  const used = percent(limit?.percent);
  if (!limit || used === null) return undefined;

  const kind = cleanText(limit.kind);
  const group = cleanText(limit.group);
  const scope = obj(limit.scope);
  const model = cleanText(obj(scope?.model)?.display_name);
  const surface = cleanText(scope?.surface);

  const base =
    group === 'session' ? '5 hours' : group === 'weekly' ? 'Week' : humanize(group || kind) || 'Limit';
  let detail = model || surface;
  if (!detail && kind !== 'session' && kind !== 'weekly_all') {
    detail = humanize(group && kind.startsWith(`${group}_`) ? kind.slice(group.length + 1) : kind);
    if (detail.toLowerCase() === base.toLowerCase() || detail.toLowerCase() === group.toLowerCase()) detail = '';
  }

  return {
    key: `${kind}:${model}:${surface}`,
    label: detail ? `${base}, ${detail}` : base,
    usedPercent: used,
    resetsAt: isoTime(limit.resets_at),
  };
}

/** The body of the Claude usage endpoint. Undocumented, so expect anything. */
export function parseClaude(body: unknown): LimitWindow[] {
  const root = obj(body);
  if (!root) return [];

  if (Array.isArray(root.limits)) {
    const windows = root.limits.map(claudeLimit).filter((w): w is LimitWindow => w !== undefined);
    if (windows.length > 0) return uniqueKeys(windows);
  }

  const windows: LimitWindow[] = [];
  const older: [string, string, string][] = [
    ['five_hour', 'session::', '5 hours'],
    ['seven_day', 'weekly_all::', 'Week'],
  ];
  for (const [field, key, label] of older) {
    const raw = obj(root[field]);
    const used = percent(raw?.utilization);
    if (!raw || used === null) continue;
    windows.push({ key, label, usedPercent: used, resetsAt: isoTime(raw.resets_at) });
  }
  return windows;
}

const PROBLEMS: readonly Problem[] = ['signedOut', 'noLimits', 'offline', 'rateLimited', 'outdated', 'error'];

function storedWindow(raw: unknown): LimitWindow | undefined {
  const w = obj(raw);
  const used = percent(w?.usedPercent);
  if (!w || used === null || typeof w.key !== 'string' || typeof w.label !== 'string') return undefined;
  return { key: w.key, label: cleanText(w.label, 100), usedPercent: used, resetsAt: num(w.resetsAt) };
}

function storedProvider(raw: unknown): ProviderState | undefined {
  const p = obj(raw);
  if (!p || !Array.isArray(p.windows)) return undefined;
  return {
    windows: p.windows.map(storedWindow).filter((w): w is LimitWindow => w !== undefined),
    fetchedAt: num(p.fetchedAt),
    checkedAt: num(p.checkedAt) ?? 0,
    nextAllowedAt: num(p.nextAllowedAt) ?? 0,
    blockedUntil: num(p.blockedUntil) ?? 0,
    failures: num(p.failures) ?? 0,
    problem: PROBLEMS.includes(p.problem as Problem) ? (p.problem as Problem) : null,
  };
}

/** Reads the shared file defensively. Anything odd is dropped. */
export function parseSharedState(raw: unknown): SharedState {
  const state: SharedState = { providers: {}, alerted: {} };
  const root = obj(raw);
  if (!root) return state;
  const providers = obj(root.providers);
  for (const id of PROVIDERS) {
    const provider = storedProvider(providers?.[id]);
    if (provider) state.providers[id] = provider;
  }
  for (const [key, value] of Object.entries(obj(root.alerted) ?? {})) {
    const alerted = obj(value);
    if (!alerted || !PROVIDERS.some((id) => key.startsWith(`${id}|`))) continue;
    state.alerted[key] = { label: cleanText(alerted.label, 100), resetsAt: num(alerted.resetsAt) };
  }
  return state;
}
