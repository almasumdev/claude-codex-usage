import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, test } from 'node:test';
import { Fetcher, Poller } from '../src/poller';
import { AlertEvent } from '../src/rules';
import { STALE_LOCK_MS, Store } from '../src/store';
import { Outcome, ProviderId } from '../src/types';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aiusage-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let count = 0;
const freshDir = () => path.join(root, String(++count), 'storage');

const MIN = 60_000;
// The tests move time themselves: on a fast computer two polls can share a real millisecond.
let time = Date.now();
const clock = () => time;
const later = (ms = 1000) => void (time += ms);
const both: ProviderId[] = ['claude', 'codex'];
const good = (usedPercent: number): Outcome => ({
  ok: true,
  windows: [{ key: 'w', label: 'Week', usedPercent, resetsAt: clock() + 60 * MIN }],
});

/** Each window has its own Store and Poller over the same folder. */
function window(dir: string, claude: Outcome, codex: Outcome = good(10), delay = 0) {
  const calls = { claude: 0, codex: 0 };
  const events: AlertEvent[] = [];
  const fetcher = (id: ProviderId, outcome: Outcome): Fetcher => async () => {
    calls[id]++;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return outcome;
  };
  const store = new Store(dir);
  const poller = new Poller(store, { claude: fetcher('claude', claude), codex: fetcher('codex', codex) }, clock);
  const poll = (manual = false) =>
    poller.poll({ providers: both, intervalMs: 5 * MIN, manual }, (_id, found) => events.push(...found));
  return { calls, events, store, poller, poll };
}

test('several windows make one request per interval', async () => {
  const dir = freshDir();
  const a = window(dir, good(95), good(10), 100);
  const b = window(dir, good(95), good(10), 100);
  await Promise.all([a.poll(), b.poll()]);
  await b.poll();
  assert.equal(a.calls.claude + b.calls.claude, 1);
  assert.equal(a.calls.codex + b.calls.codex, 1);
  assert.equal(b.store.load().providers.claude?.windows[0].usedPercent, 95);
  assert.equal(a.events.length + b.events.length, 1);
  // A manual refresh asks again, but does not repeat the notice.
  later();
  await b.poll(true);
  assert.equal(a.calls.claude + b.calls.claude, 2);
  assert.equal(a.events.length + b.events.length, 1);
});

test('two refreshes at once still ask once', async () => {
  const dir = freshDir();
  const a = window(dir, good(1), good(1), 700);
  const b = window(dir, good(1), good(1), 700);
  const pending = Promise.all([a.poll(true), b.poll(true)]);
  // Both have asked. The one answer arrives after that.
  later();
  await pending;
  assert.equal(a.calls.claude + b.calls.claude, 1);
});

test('one provider failing does not hide the other, and 429 holds a refresh back', async () => {
  const w = window(freshDir(), { ok: false, problem: 'rateLimited', retryAfterMs: 60 * MIN });
  await w.poll();
  const state = w.store.load();
  assert.equal(state.providers.claude?.problem, 'rateLimited');
  assert.equal(state.providers.codex?.windows[0].usedPercent, 10);
  later();
  await w.poll(true);
  assert.deepEqual(w.calls, { claude: 1, codex: 2 });
});

test('a manual refresh in the same millisecond as a finished check does not ask again', async () => {
  const w = window(freshDir(), good(1), good(1));
  await w.poll();
  await w.poll(true);
  assert.deepEqual(w.calls, { claude: 1, codex: 1 });
  later(1);
  await w.poll(true);
  assert.deepEqual(w.calls, { claude: 2, codex: 2 });
});

test('a fetcher that throws is recorded as an error', async () => {
  const store = new Store(freshDir());
  const poller = new Poller(store, {
    claude: async () => {
      throw new Error('boom');
    },
    codex: async () => good(3),
  }, clock);
  await poller.poll({ providers: both, intervalMs: 5 * MIN, manual: false }, () => undefined);
  assert.equal(store.load().providers.claude?.problem, 'error');
  assert.equal(store.load().providers.codex?.problem, null);
});

test('a fresh lock blocks, a stale one is taken over', async () => {
  const dir = freshDir();
  const lock = path.join(dir, 'state.lock');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(lock, 'someone else');
  const w = window(dir, good(1));
  await w.poll();
  assert.equal(w.calls.claude, 0);
  const old = new Date(Date.now() - STALE_LOCK_MS - 5000);
  fs.utimesSync(lock, old, old);
  await w.poll();
  assert.equal(w.calls.claude, 1);
  assert.ok(!fs.existsSync(lock));
  assert.deepEqual(fs.readdirSync(dir), ['state.json']);
});

test('closing a window frees the lock and records nothing', async () => {
  const dir = freshDir();
  const w = window(dir, good(1), good(1), 200);
  const pending = w.poll();
  w.poller.dispose();
  assert.ok(!fs.existsSync(path.join(dir, 'state.lock')));
  await pending;
  assert.deepEqual(w.store.load().providers, {});
});
