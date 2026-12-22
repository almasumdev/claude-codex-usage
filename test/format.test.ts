import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  alertText,
  bar,
  formatSpan,
  headline,
  level,
  noteText,
  pickRows,
  problemText,
  resetText,
  statusText,
  tooltipMarkdown,
  updatedText,
} from '../src/format';
import { ProviderState } from '../src/types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T = new Date(2026, 11, 22, 10, 0).getTime();

const state: ProviderState = {
  windows: [
    { key: 'session::', label: '5 hours', usedPercent: 95, resetsAt: T + 2 * HOUR + 10 * MIN },
    { key: 'weekly_all::', label: 'Week', usedPercent: 72, resetsAt: T + 116 * HOUR },
  ],
  fetchedAt: T - 3 * MIN,
  checkedAt: T - 3 * MIN,
  nextAllowedAt: T,
  blockedUntil: 0,
  failures: 0,
  problem: null,
};

test('time spans', () => {
  assert.equal(formatSpan(30_000), 'under a minute');
  assert.equal(formatSpan(12 * MIN), '12 min');
  assert.equal(formatSpan(2 * HOUR), '2 h');
  assert.equal(formatSpan(2 * HOUR + 10 * MIN), '2 h 10 min');
  assert.equal(formatSpan(116 * HOUR), '4 d 20 h');
});

test('reset and updated text', () => {
  assert.equal(resetText(null, T), 'no reset time');
  assert.equal(resetText(T - 1, T), 'reset time has passed');
  assert.match(resetText(T + 2 * HOUR + 10 * MIN, T, 'en-US'), /^resets in 2 h 10 min \(12:10.PM\)$/);
  assert.match(resetText(T + 116 * HOUR, T, 'en-US'), /^resets in 4 d 20 h \(Sun.+6:00.AM\)$/);
  assert.equal(updatedText(null, T), 'Not updated yet');
  assert.equal(updatedText(T - 1000, T), 'Updated just now');
  assert.equal(updatedText(T - 3 * MIN, T), 'Updated 3 min ago');
});

test('bar and colour', () => {
  assert.equal(bar(0), '░░░░░░░░░░');
  assert.equal(bar(45), '█████░░░░░');
  assert.equal(bar(130), '██████████');
  assert.deepEqual([null, 74, 75, 89, 90].map(level), ['normal', 'normal', 'warning', 'warning', 'error']);
});

const limit = (key: string, label: string, usedPercent: number, resetsAt: number | null = T + HOUR) => ({
  key,
  label,
  usedPercent,
  resetsAt,
});
const session = (used: number) => limit('session::', '5 hours', used);
const week = (used: number) => limit('weekly_all::', 'Week', used);
const fable = (used: number) => limit('weekly_scoped:Fable:', 'Week, Fable', used);
const itemText = (windows: ProviderState['windows'], provider: 'claude' | 'codex' = 'claude') =>
  statusText(provider, { ...state, windows }, T);

test('status bar lists the 5 hour and weekly limits', () => {
  const codex = [limit('codex:300', '5 hours', 17), limit('codex:10080', 'Week', 75)];
  assert.equal(itemText(codex, 'codex'), '$(hubot) Codex 5h 17% | Week 75%');
  assert.equal(itemText([session(12), week(49)]), '$(sparkle) Claude 5h 12% | Week 49%');
  assert.equal(itemText([week(49), session(12)]), '$(sparkle) Claude 5h 12% | Week 49%');
  assert.equal(itemText([week(49)]), '$(sparkle) Claude Week 49%');
  assert.equal(itemText([]), '$(sparkle) Claude');
});

test('status bar leaves out a limit past its reset time', () => {
  const passed = { ...session(95), resetsAt: T - 1 };
  assert.equal(itemText([passed, week(49)]), '$(sparkle) Claude Week 49%');
  assert.equal(itemText([passed, { ...week(49), resetsAt: T }]), '$(sparkle) Claude');
  assert.equal(itemText([{ ...week(49), resetsAt: null }]), '$(sparkle) Claude Week 49%');
});

test('status bar names a model limit only when it has to', () => {
  const main = [session(12), week(49)];
  assert.equal(itemText([...main, fable(2)]), '$(sparkle) Claude 5h 12% | Week 49%');
  assert.equal(itemText([...main, fable(74)]), '$(sparkle) Claude 5h 12% | Week 49%');
  assert.equal(itemText([...main, fable(75)]), '$(sparkle) Claude 5h 12% | Week 49% | Week, Fable 75%');
  assert.equal(itemText([...main, fable(92)]), '$(sparkle) Claude 5h 12% | Week 49% | Week, Fable 92%');
  assert.equal(itemText([session(92), week(49), fable(92)]), '$(sparkle) Claude 5h 92% | Week 49%');
  assert.equal(itemText([...main, { ...fable(92), resetsAt: T - 1 }]), '$(sparkle) Claude 5h 12% | Week 49%');
});

test('status bar shows the fullest model limit when there is no plan limit', () => {
  const other = limit('codex_other:300', '5 hours, Codex other', 30);
  assert.equal(itemText([fable(2), other], 'codex'), '$(hubot) Codex 5h, Codex other 30%');
  assert.equal(itemText([{ ...session(95), resetsAt: T - 1 }, fable(2)]), '$(sparkle) Claude Week, Fable 2%');
});

test('status bar labels are short, and a repeated key still counts', () => {
  const labels = ['5 hours', '1 hour', '1 day', '2 weeks', '30 min', 'Week', 'Limit', 'Monthly'];
  const windows = labels.map((label, i) => limit(i === 0 ? 'codex:300' : `codex:300#${i + 1}`, label, i));
  assert.equal(
    itemText(windows, 'codex'),
    '$(hubot) Codex 5h 0% | 1h 1% | 1d 2% | 2w 3% | 30m 4% | Week 5% | Limit 6% | Monthly 7%',
  );
  assert.equal(itemText([limit('codex:primary', 'Limit', 8)], 'codex'), '$(hubot) Codex Limit 8%');
});

test('status bar icon shows old numbers and a running check', () => {
  assert.equal(statusText('claude', { ...state, problem: 'signedOut' }, T), '$(history) Claude 5h 95% | Week 72%');
  assert.equal(statusText('claude', { ...state, windows: [], problem: 'offline' }, T), '$(warning) Claude');
  assert.equal(statusText('claude', state, T + 200 * HOUR), '$(sparkle) Claude');
  assert.equal(statusText('claude', { ...state, problem: 'offline' }, T + 200 * HOUR), '$(warning) Claude');
  assert.equal(statusText('claude', state, T, true), '$(sync~spin) Claude 5h 95% | Week 72%');
});

test('a limit past its reset time no longer drives the status bar', () => {
  assert.equal(headline(state.windows, T), 95);
  assert.equal(headline(state.windows, T + 3 * HOUR), 72);
  assert.equal(headline(state.windows, T + 200 * HOUR), null);
});

test('hover lists each limit and escapes remote text', () => {
  const evil = { ...state, windows: [{ key: 'x', label: 'a|b <i> *c*', usedPercent: 1, resetsAt: null }] };
  const text = tooltipMarkdown('claude', evil, T);
  assert.ok(text.includes('a\\|b \\<i\\> \\*c\\*'));
  assert.ok(text.includes('Updated 3 min ago'));
  assert.ok(!text.includes('command:'));
  const old = tooltipMarkdown('claude', { ...state, problem: 'signedOut' }, T);
  assert.ok(old.includes('Open Claude Code to sign in again'));
  assert.ok(old.includes('These numbers are old'));
  assert.equal(noteText('codex', state), undefined);
});

test('list rows and notifications', () => {
  assert.equal(pickRows(state, T)[0].label, '5 hours: 95%');
  const event = { provider: 'codex' as const, label: 'Week', usedPercent: 91, resetsAt: T + HOUR };
  assert.match(
    alertText({ ...event, type: 'high' }, T, 'en-US'),
    /^Codex limit \(Week\) is 91% used\. It resets in 1 h \(11:00.AM\)\.$/,
  );
  assert.equal(alertText({ ...event, type: 'reset' }, T), 'Codex limit (Week) has reset.');
});

test('copy has no long dashes, arrows or middle dots', () => {
  const root = path.join(__dirname, '..');
  const banned = /[\u2012-\u2015\u2190-\u21ff\u00b7\u2022]|->|=> \w+ /;
  for (const file of ['package.json', 'README.md']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(!/[\u2012-\u2015\u2190-\u21ff\u00b7\u2022]|->/.test(text), file);
  }
  const problems = ['signedOut', 'noLimits', 'offline', 'rateLimited', 'outdated', 'error'] as const;
  for (const problem of problems) {
    assert.ok(!banned.test(problemText('claude', problem) + problemText('codex', problem)), problem);
  }
  assert.ok(!banned.test(tooltipMarkdown('codex', state, T)));
});
