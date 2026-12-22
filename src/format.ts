// Every piece of text the user sees. No vscode import.
import { AlertEvent, HIGH_PERCENT, WARN_PERCENT } from './rules';
import { LimitWindow, NAMES, Problem, ProviderId, ProviderState } from './types';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function formatSpan(ms: number): string {
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 1) return 'under a minute';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
  return `${rest} min`;
}

/** Local time: the time alone today, with the weekday this week, else with the date. */
export function formatClock(at: number, now: number, locale?: string): string {
  const options: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
  if (new Date(at).toDateString() !== new Date(now).toDateString()) {
    options.weekday = 'short';
    if (at - now > 6 * DAY) {
      options.month = 'short';
      options.day = 'numeric';
    }
  }
  return new Date(at).toLocaleString(locale, options);
}

export function resetText(resetsAt: number | null, now: number, locale?: string): string {
  if (resetsAt === null) return 'no reset time';
  if (resetsAt <= now) return 'reset time has passed';
  return `resets in ${formatSpan(resetsAt - now)} (${formatClock(resetsAt, now, locale)})`;
}

export function updatedText(fetchedAt: number | null, now: number): string {
  if (fetchedAt === null) return 'Not updated yet';
  const age = now - fetchedAt;
  return age < MINUTE ? 'Updated just now' : `Updated ${formatSpan(age)} ago`;
}

export function bar(used: number, width = 10): string {
  const filled = Math.min(width, Math.max(0, Math.round((used / 100) * width)));
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

export function escapeMarkdown(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[\\`*_{}[\]()<>#+\-.!|~&=:$]/g, '\\$&');
}

export function problemText(provider: ProviderId, problem: Problem): string {
  switch (problem) {
    case 'signedOut':
      return provider === 'claude' ? 'Open Claude Code to sign in again.' : 'Sign in to Codex to see your limits.';
    case 'noLimits':
      return 'This sign-in has no plan limits to show.';
    case 'offline':
      return 'Could not connect. Will try again later.';
    case 'rateLimited':
      return 'Too many requests. Will try again later.';
    case 'outdated':
      return 'Update Codex to see your limits.';
    case 'error':
      return 'Could not read your limits. Will try again later.';
  }
}

/** Limits that have not passed their reset time. */
function liveOnly(windows: LimitWindow[], now: number): LimitWindow[] {
  return windows.filter((w) => w.resetsAt === null || w.resetsAt > now);
}

/** The fullest limit that has not passed its reset time. */
export function headline(windows: LimitWindow[], now: number): number | null {
  const live = liveOnly(windows, now);
  return live.length > 0 ? Math.max(...live.map((w) => w.usedPercent)) : null;
}

export function level(used: number | null): 'error' | 'warning' | 'normal' {
  if (used === null) return 'normal';
  return used >= HIGH_PERCENT ? 'error' : used >= WARN_PERCENT ? 'warning' : 'normal';
}

const ICONS: Record<ProviderId, string> = { claude: 'sparkle', codex: 'hubot' };

/**
 * Keys that src/parse.ts gives to limits for the whole plan. A model or surface limit has
 * another key. "#2" only tells apart two limits that would share a key.
 */
const PLAN_KEY = /^(session::|weekly_all::|codex:(\d+|primary|secondary))(#\d+)?$/;

/** "5 hours" becomes "5h". Anything else stays as it is. */
function shortLabel(label: string): string {
  return label.replace(/^(\d+) (hour|day|week|min)s?(?=,|$)/, (_, count, unit) => count + unit[0]);
}

/**
 * The limits named in the status bar: the plan limits, 5 hour first. A model or surface
 * limit joins only when there is nothing else, or when it alone explains the warning colour.
 */
function statusLimits(windows: LimitWindow[], now: number): LimitWindow[] {
  const live = liveOnly(windows, now);
  const shown = live.filter((w) => PLAN_KEY.test(w.key));
  shown.sort((a, b) => Number(b.key.startsWith('session:')) - Number(a.key.startsWith('session:')));
  const [scoped] = live.filter((w) => !PLAN_KEY.test(w.key)).sort((a, b) => b.usedPercent - a.usedPercent);
  if (
    scoped &&
    (shown.length === 0 ||
      (scoped.usedPercent >= WARN_PERCENT && shown.every((w) => scoped.usedPercent > w.usedPercent)))
  ) {
    shown.push(scoped);
  }
  return shown;
}

export function statusText(
  provider: ProviderId,
  state: ProviderState,
  now: number,
  busy = false,
): string {
  const limits = statusLimits(state.windows, now);
  const stale = state.problem !== null;
  const icon = busy ? 'sync~spin' : !stale ? ICONS[provider] : limits.length === 0 ? 'warning' : 'history';
  const values = limits.map((w) => `${shortLabel(w.label)} ${w.usedPercent}%`).join(' | ');
  return `$(${icon}) ${NAMES[provider]}${values && ` ${values}`}`;
}

export function noteText(provider: ProviderId, state: ProviderState): string | undefined {
  if (!state.problem) return undefined;
  const text = problemText(provider, state.problem);
  return state.windows.length > 0 ? `${text} These numbers are old.` : text;
}

export function tooltipMarkdown(provider: ProviderId, state: ProviderState, now: number, locale?: string): string {
  const parts = [`**${NAMES[provider]} limits**`];
  if (state.windows.length > 0) {
    const rows = state.windows.map(
      (w) =>
        `| ${escapeMarkdown(w.label)} | ${w.usedPercent}% | \`${bar(w.usedPercent)}\` | ${escapeMarkdown(resetText(w.resetsAt, now, locale))} |`,
    );
    parts.push(['| Limit | Used | | Reset |', '| :-- | --: | :-- | :-- |', ...rows].join('\n'));
  }
  const note = noteText(provider, state);
  if (note) parts.push(escapeMarkdown(note));
  parts.push(updatedText(state.fetchedAt, now));
  return parts.join('\n\n');
}

export interface Row {
  label: string;
  description: string;
  detail: string;
}

export function pickRows(state: ProviderState, now: number, locale?: string): Row[] {
  return state.windows.map((w) => ({
    label: `${w.label}: ${w.usedPercent}%`,
    description: resetText(w.resetsAt, now, locale),
    detail: bar(w.usedPercent),
  }));
}

export function alertText(event: AlertEvent, now: number, locale?: string): string {
  const name = `${NAMES[event.provider]} limit (${event.label})`;
  if (event.type === 'reset') return `${name} has reset.`;
  const reset = event.resetsAt === null ? '' : ` It ${resetText(event.resetsAt, now, locale)}.`;
  return `${name} is ${event.usedPercent}% used.${reset}`;
}
