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
    { key: 'a', label: '5 hours', usedPercent: 95, resetsAt: T + 2 * HOUR + 10 * MIN },
    { key: 'b', label: 'Week', usedPercent: 72, resetsAt: T + 116 * HOUR },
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

test('bar, colour and status bar text', () => {
  assert.equal(bar(0), '░░░░░░░░░░');
  assert.equal(bar(45), '█████░░░░░');
  assert.equal(bar(130), '██████████');
  assert.deepEqual([null, 74, 75, 89, 90].map(level), ['normal', 'normal', 'warning', 'warning', 'error']);
  assert.equal(statusText('codex', state, T), '$(hubot) Codex 95%');
  assert.equal(statusText('claude', { ...state, problem: 'signedOut' }, T), '$(history) Claude 95%');
  assert.equal(statusText('claude', { ...state, windows: [], problem: 'offline' }, T), '$(warning) Claude');
  assert.equal(statusText('claude', state, T, true), '$(sync~spin) Claude 95%');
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
