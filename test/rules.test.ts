import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyOutcome,
  backoffMs,
  canRefresh,
  clampMinutes,
  decideAlerts,
  isDue,
  parseRetryAfter,
} from '../src/rules';
import { Alerted, LimitWindow } from '../src/types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T = Date.parse('2026-12-22T10:00:00Z');
const win = (usedPercent: number, resetsAt: number | null = T + 5 * HOUR): LimitWindow => ({
  key: 'codex:300',
  label: '5 hours',
  usedPercent,
  resetsAt,
});

test('interval setting stays between 2 and 60', () => {
  assert.deepEqual([1, 2, 7, 99, undefined, 'x'].map(clampMinutes), [2, 2, 7, 60, 5, 5]);
});

test('back-off doubles and stops at the cap', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 50].map((n) => backoffMs(5 * MIN, n) / MIN),
    [10, 20, 30, 30, 30],
  );
  assert.equal(backoffMs(60 * MIN, 3), 60 * MIN);
});

test('retry-after header', () => {
  assert.equal(parseRetryAfter('120', T), 120_000);
  assert.equal(parseRetryAfter(new Date(T + HOUR).toUTCString(), T), HOUR);
  assert.equal(parseRetryAfter(null, T), undefined);
  assert.equal(parseRetryAfter('soon', T), undefined);
  assert.equal(parseRetryAfter('999999999', T), 24 * HOUR);
});

test('429 waits, keeps the last numbers and blocks a manual refresh', () => {
  const good = applyOutcome(undefined, { ok: true, windows: [win(40)] }, T, 5 * MIN);
  const limited = applyOutcome(
    good,
    { ok: false, problem: 'rateLimited', retryAfterMs: HOUR },
    T + 5 * MIN,
    5 * MIN,
  );
  assert.equal(limited.nextAllowedAt, T + 5 * MIN + HOUR);
  assert.equal(limited.fetchedAt, T);
  assert.equal(limited.windows.length, 1);
  assert.equal(canRefresh(limited, T + 30 * MIN), false);
  assert.equal(isDue(limited, T + 30 * MIN, 2 * MIN), false);
  assert.equal(canRefresh(limited, T + 66 * MIN), true);
});

test('429 without retry-after backs off', () => {
  let state = applyOutcome(undefined, { ok: false, problem: 'rateLimited' }, T, 5 * MIN);
  assert.equal(state.blockedUntil, T + 10 * MIN);
  state = applyOutcome(state, { ok: false, problem: 'rateLimited' }, T, 5 * MIN);
  assert.equal(state.blockedUntil, T + 20 * MIN);
});

test('errors back off but a manual refresh may still try', () => {
  const state = applyOutcome(undefined, { ok: false, problem: 'offline' }, T, 5 * MIN);
  assert.equal(isDue(state, T + 9 * MIN, 5 * MIN), false);
  assert.equal(isDue(state, T + 10 * MIN, 5 * MIN), true);
  assert.equal(canRefresh(state, T), true);
  const ok = applyOutcome(state, { ok: true, windows: [] }, T, 5 * MIN);
  assert.equal(ok.failures, 0);
  assert.equal(ok.problem, null);
});

test('signed out keeps old numbers at the normal pace, no limits drops them', () => {
  const good = applyOutcome(undefined, { ok: true, windows: [win(40)] }, T, 5 * MIN);
  const out = applyOutcome(good, { ok: false, problem: 'signedOut' }, T + HOUR, 5 * MIN);
  assert.equal(out.windows.length, 1);
  assert.equal(out.nextAllowedAt, T + HOUR + 5 * MIN);
  const none = applyOutcome(good, { ok: false, problem: 'noLimits' }, T + HOUR, 5 * MIN);
  assert.deepEqual([none.windows, none.fetchedAt], [[], null]);
});

test('a new interval applies at once, and a moved clock does not stall', () => {
  const good = applyOutcome(undefined, { ok: true, windows: [] }, T, 60 * MIN);
  assert.equal(isDue(good, T + 3 * MIN, 60 * MIN), false);
  assert.equal(isDue(good, T + 3 * MIN, 2 * MIN), true);
  assert.equal(isDue(good, T - HOUR, 60 * MIN), true);
});

function runner() {
  let alerted: Record<string, Alerted> = {};
  return (windows: LimitWindow[], now: number) => {
    const result = decideAlerts('codex', windows, alerted, now);
    alerted = result.alerted;
    return result.events.map((e) => e.type).join();
  };
}

test('one notice on reaching 90 and one on reset, once per period', () => {
  const step = runner();
  assert.equal(step([win(89)], T), '');
  assert.equal(step([win(90)], T), 'high');
  assert.equal(step([win(97)], T + MIN), '');
  // A few seconds of drift in the reset time is the same period.
  assert.equal(step([win(98, T + 5 * HOUR + 3000)], T + 2 * MIN), '');
  assert.equal(step([win(85)], T + 3 * MIN), '');
  assert.equal(step([win(91)], T + 4 * MIN), '');
  assert.equal(step([win(1, T + 10 * HOUR)], T + 5 * HOUR + MIN), 'reset');
  assert.equal(step([win(1, T + 10 * HOUR)], T + 5 * HOUR + 2 * MIN), '');
  assert.equal(step([win(92, T + 10 * HOUR)], T + 6 * HOUR), 'high');
});

test('a limit that drops out counts as reset only after its time', () => {
  const step = runner();
  assert.equal(step([win(95)], T), 'high');
  assert.equal(step([], T + HOUR), '');
  assert.equal(step([], T + 5 * HOUR), 'reset');
  assert.equal(step([], T + 6 * HOUR), '');
});

test('an early reset is noticed', () => {
  const step = runner();
  assert.equal(step([win(95)], T), 'high');
  assert.equal(step([win(0, T + 6 * HOUR)], T + HOUR), 'reset');
});

test('a late answer that still shows the old numbers says nothing', () => {
  const step = runner();
  assert.equal(step([win(95)], T), 'high');
  assert.equal(step([win(95)], T + 5 * HOUR + MIN), '');
});

test('already high again in the next period notifies for the new period only', () => {
  const step = runner();
  assert.equal(step([win(95)], T), 'high');
  assert.equal(step([win(93, T + 11 * HOUR)], T + 6 * HOUR), 'high');
});

test('without reset times there is still only one notice', () => {
  const step = runner();
  assert.equal(step([win(95, null)], T), 'high');
  assert.equal(step([win(99, null)], T + HOUR), '');
  assert.equal(step([win(10, null)], T + 2 * HOUR), 'reset');
});

test('a reset from days ago is dropped quietly, and providers stay apart', () => {
  const step = runner();
  assert.equal(step([win(95)], T), 'high');
  assert.equal(step([], T + 72 * HOUR), '');
  const other = decideAlerts('claude', [], { 'codex|codex:300': { label: '5 hours', resetsAt: T } }, T + HOUR);
  assert.deepEqual(other.events, []);
  assert.equal(Object.keys(other.alerted).length, 1);
});
