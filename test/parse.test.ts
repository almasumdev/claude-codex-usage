import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanText, parseClaude, parseCodex, parseSharedState, windowLabel } from '../src/parse';
import { claudeReply, codexReply } from './fixtures';

const rows = (w: ReturnType<typeof parseCodex>) => w.map((x) => [x.label, x.usedPercent, x.resetsAt]);

test('codex: the sample gives 5 hours and Week', () => {
  assert.deepEqual(rows(parseCodex(codexReply)), [
    ['5 hours', 95, 1797941491000],
    ['Week', 72, 1798352091000],
  ]);
});

test('codex: labels follow the duration, not the position', () => {
  const windows = parseCodex({
    rateLimits: {
      primary: { usedPercent: 10, windowDurationMins: 10080, resetsAt: null },
      secondary: { usedPercent: 20, windowDurationMins: 300, resetsAt: null },
    },
  });
  assert.deepEqual(rows(windows), [
    ['5 hours', 20, null],
    ['Week', 10, null],
  ]);
});

test('codex: missing windows, durations and reset times', () => {
  const windows = parseCodex({
    rateLimits: { primary: { usedPercent: 3, windowDurationMins: null, resetsAt: null }, secondary: null },
    rateLimitsByLimitId: null,
  });
  assert.deepEqual(rows(windows), [['Limit', 3, null]]);
  for (const bad of [null, undefined, 'x', {}, { rateLimits: null }, { rateLimits: { primary: {} } }]) {
    assert.deepEqual(parseCodex(bad), []);
  }
});

test('codex: a second limit is named and keys stay apart', () => {
  const windows = parseCodex({
    rateLimitsByLimitId: {
      mini: { limitName: 'Mini model', primary: { usedPercent: 1, windowDurationMins: 1440 } },
      codex: codexReply.rateLimitsByLimitId.codex,
    },
  });
  assert.deepEqual(
    windows.map((w) => w.label),
    ['5 hours', 'Week', '1 day, Mini model'],
  );
  assert.equal(new Set(windows.map((w) => w.key)).size, 3);
});

test('computed window names', () => {
  assert.equal(windowLabel(60), '1 hour');
  assert.equal(windowLabel(720), '12 hours');
  assert.equal(windowLabel(43200), '30 days');
  assert.equal(windowLabel(20160), '2 weeks');
  assert.equal(windowLabel(45), '45 min');
});

test('claude: the sample shows Week and the model limit, no 5 hour row', () => {
  const reset = Date.parse('2026-12-27T07:00:00+00:00');
  assert.deepEqual(rows(parseClaude(claudeReply)), [
    ['Week', 45, reset],
    ['Week, Fable', 2, reset],
  ]);
});

test('claude: falls back to five_hour and seven_day, skipping null', () => {
  assert.deepEqual(rows(parseClaude({ ...claudeReply, limits: [] })), [
    ['Week', 45, Date.parse('2026-12-27T07:00:00+00:00')],
  ]);
  const both = parseClaude({
    five_hour: { utilization: 12.6, resets_at: null },
    seven_day: { utilization: 0, resets_at: 'not a date' },
  });
  assert.deepEqual(rows(both), [
    ['5 hours', 13, null],
    ['Week', 0, null],
  ]);
});

test('claude: both formats use the same keys', () => {
  const newer = parseClaude({ limits: [{ kind: 'session', group: 'session', percent: 1 }] });
  const older = parseClaude({ five_hour: { utilization: 1 } });
  assert.equal(newer[0].key, older[0].key);
  assert.equal(newer[0].label, '5 hours');
});

test('claude: unknown kinds get a readable label', () => {
  const windows = parseClaude({
    limits: [
      { kind: 'weekly_oauth_apps', group: 'weekly', percent: 5 },
      { kind: 'monthly_thing', group: 'monthly', percent: 6 },
      { kind: 'mystery', percent: 7 },
      { kind: 'x', group: 'weekly', percent: 8, scope: { model: { display_name: 'Nova' } } },
      { percent: 9 },
      { kind: 'no_percent', group: 'weekly', percent: null },
      null,
      'junk',
    ],
  });
  assert.deepEqual(
    windows.map((w) => w.label),
    ['Week, Oauth apps', 'Monthly, Thing', 'Mystery', 'Week, Nova', 'Limit'],
  );
});

test('claude: nothing usable gives no rows', () => {
  for (const bad of [null, 1, [], {}, { limits: 'no' }, { five_hour: null, seven_day: null }]) {
    assert.deepEqual(parseClaude(bad), []);
  }
});

test('remote text cannot carry icons, links or line breaks', () => {
  assert.equal(cleanText('a\n[b](command:x) $(flame) $$((y'), 'a b(command:x) (flame) ((y');
  assert.equal(cleanText(12), '');
  assert.equal(cleanText('x'.repeat(100)).length, 40);
});

test('a broken shared file is ignored', () => {
  for (const bad of [null, 'x', [], { providers: { claude: 5 }, alerted: [1] }]) {
    assert.deepEqual(parseSharedState(bad), { providers: {}, alerted: {} });
  }
  const state = parseSharedState({
    providers: { codex: { windows: [{ key: 'k', label: 'Week', usedPercent: 5 }, {}], problem: 'nope' } },
    alerted: { 'codex|k': { label: 'Week', resetsAt: 9 }, __proto__x: { resetsAt: 1 } },
  });
  assert.equal(state.providers.codex?.windows.length, 1);
  assert.equal(state.providers.codex?.problem, null);
  assert.deepEqual(Object.keys(state.alerted), ['codex|k']);
});
