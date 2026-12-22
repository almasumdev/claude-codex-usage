import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, test } from 'node:test';
import { ClaudeDeps, fetchClaude, parseCredentials, USAGE_URL } from '../src/claude';
import { classifyCodexError, fetchCodex, findCodex, pickPlatformFolder, spawnPlan } from '../src/codex';
import { claudeReply, codexReply } from './fixtures';

const TOKEN = 'sk-ant-test-SECRET';
const T = Date.parse('2026-12-22T10:00:00Z');
const signal = new AbortController().signal;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai usage (test) & co-'));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

function claude(response: () => Response, expiresAt = T + 1000) {
  const calls: { url: string; init: RequestInit }[] = [];
  const deps: ClaudeDeps = {
    credentials: async () => ({ token: TOKEN, expiresAt }),
    now: () => T,
    fetch: async (url, init) => {
      calls.push({ url: String(url), init: init as RequestInit });
      return response();
    },
  };
  return { calls, result: fetchClaude(signal, deps) };
}

test('claude: a good answer, sent only to the usage address without redirects', async () => {
  const { calls, result } = claude(() => new Response(JSON.stringify(claudeReply)));
  const outcome = await result;
  assert.ok(outcome.ok && outcome.windows.length === 2);
  assert.equal(calls[0].url, USAGE_URL);
  assert.ok(USAGE_URL.startsWith('https://api.anthropic.com/'));
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(new Headers(calls[0].init.headers).get('authorization'), `Bearer ${TOKEN}`);
});

test('claude: an expired token is not sent at all', async () => {
  const { calls, result } = claude(() => new Response('{}'), T - 1);
  assert.deepEqual(await result, { ok: false, problem: 'signedOut' });
  assert.equal(calls.length, 0);
});

test('claude: 401, 429, server error and bad bodies', async () => {
  assert.deepEqual(await claude(() => new Response('no', { status: 401 })).result, {
    ok: false,
    problem: 'signedOut',
  });
  assert.deepEqual(
    await claude(() => new Response('slow', { status: 429, headers: { 'retry-after': '90' } })).result,
    { ok: false, problem: 'rateLimited', retryAfterMs: 90_000 },
  );
  assert.deepEqual(await claude(() => new Response('x', { status: 500 })).result, {
    ok: false,
    problem: 'error',
  });
  assert.deepEqual(await claude(() => new Response('<html>')).result, { ok: false, problem: 'error' });
  assert.deepEqual(await claude(() => new Response('{}')).result, { ok: false, problem: 'noLimits' });
});

test('claude: a network error never carries the token', async () => {
  const outcome = await claude(() => {
    throw new Error(`bad header Bearer ${TOKEN}`);
  }).result;
  assert.deepEqual(outcome, { ok: false, problem: 'offline' });
});

test('claude: reads only its own entry from the credentials file', () => {
  const file = JSON.stringify({
    mcpOAuth: { other: { accessToken: 'not-this' } },
    claudeAiOauth: { accessToken: TOKEN, refreshToken: 'r', expiresAt: 5 },
  });
  assert.deepEqual(parseCredentials(file), { token: TOKEN, expiresAt: 5 });
  assert.equal(parseCredentials('{"mcpOAuth":{}}'), null);
  assert.equal(parseCredentials('{"claudeAiOauth":{"accessToken":"a\\nb"}}'), null);
  assert.equal(parseCredentials('not json'), null);
});

test('codex: picks the folder for this system', () => {
  const all = ['windows-x86_64', 'linux-x86_64', 'linux-aarch64', 'macos-aarch64', 'darwin-x64'];
  assert.deepEqual(pickPlatformFolder(all, 'win32', 'x64'), ['windows-x86_64']);
  assert.deepEqual(pickPlatformFolder(all, 'linux', 'x64'), ['linux-x86_64']);
  assert.deepEqual(pickPlatformFolder(all, 'linux', 'arm64'), ['linux-aarch64']);
  assert.deepEqual(pickPlatformFolder(all, 'darwin', 'x64'), ['darwin-x64']);
  assert.deepEqual(pickPlatformFolder(all, 'darwin', 'arm64'), ['macos-aarch64', 'darwin-x64']);
  assert.deepEqual(pickPlatformFolder(['darwin-arm64'], 'win32', 'x64'), []);
});

test('codex: setting, then extension, then PATH, then .exe before .cmd', () => {
  const windows = process.platform === 'win32';
  const exe = windows ? 'codex.exe' : 'codex';
  const make = (...parts: string[]) => {
    const file = path.join(root, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '', { mode: 0o755 });
    return file;
  };
  const platform = process.platform;
  const folder = platform === 'win32' ? 'windows-x86_64' : platform === 'darwin' ? 'macos-x86_64' : 'linux-x86_64';
  const setting = make('set', exe);
  const bundled = make('ext', 'bin', folder, exe);
  const onPath = make('path', exe);
  const env = { PATH: ['.', path.dirname(onPath)].join(path.delimiter) };
  const base = { env, arch: 'x64', home: path.join(root, 'nobody') };
  const extensionPath = path.join(root, 'ext');

  assert.equal(findCodex({ ...base, setting, extensionPath }), setting);
  assert.equal(findCodex({ ...base, setting: path.join(root, 'gone'), extensionPath }), bundled);
  assert.equal(findCodex(base), onPath);
  if (windows) {
    const shim = make('shim', 'codex.cmd');
    const both = { PATH: [path.dirname(shim), path.dirname(onPath)].join(';') };
    assert.equal(findCodex({ ...base, env: both }), onPath);
    assert.equal(findCodex({ ...base, env: { Path: path.dirname(shim) } }), shim);
  }
});

test('codex: how the program is started', () => {
  const env = { ComSpec: 'C:\\Windows\\System32\\cmd.exe', Path: 'C:\\x' };
  const shim = spawnPlan('C:\\Program Files\\a & b\\codex.cmd', 'win32', env);
  assert.equal(shim?.tree, true);
  assert.equal(shim?.args.at(-1), '""C:\\Program Files\\a & b\\codex.cmd" app-server"');
  assert.equal(spawnPlan('C:\\%TEMP%\\codex.cmd', 'win32', env), undefined);
  const exe = spawnPlan('C:\\a b\\codex.exe', 'win32', env);
  assert.deepEqual([exe?.command, exe?.args, exe?.tree], ['C:\\a b\\codex.exe', ['app-server'], false]);
  const unix = spawnPlan('/home/u/.npm-global/bin/codex', 'linux', { PATH: '/usr/bin' });
  assert.equal(unix?.options.env?.PATH, '/home/u/.npm-global/bin:/usr/bin:/opt/homebrew/bin:/usr/local/bin');
});

test('codex: error messages', () => {
  const kinds = [
    'chatgpt authentication required to read rate limits',
    'codex account authentication required to read rate limits',
    'failed to fetch codex rate limits: GET x failed: 429 Too Many Requests',
    'failed to fetch codex rate limits: GET x failed: 401 Unauthorized',
    'failed to fetch codex rate limits: error sending request for url',
    'something else',
  ].map((m) => classifyCodexError(m));
  assert.deepEqual(kinds, ['noLimits', 'signedOut', 'rateLimited', 'signedOut', 'offline', 'error']);
  assert.equal(classifyCodexError('x', -32601), 'outdated');
});

/** A stand-in app server, started the same way as an npm install of codex. */
function fakeCodex(name: string, body: string): { program: string; pidFile: string } {
  const dir = path.join(root, `fake ${name}`);
  fs.mkdirSync(dir, { recursive: true });
  const script = path.join(dir, 'server.js');
  const pidFile = path.join(dir, 'pid');
  fs.writeFileSync(
    script,
    `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
const send = (s) => process.stdout.write(s);
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  ${body}
});
setInterval(() => {}, 1000);
`,
  );
  if (process.platform === 'win32') {
    const program = path.join(dir, 'codex.cmd');
    fs.writeFileSync(program, `@"${process.execPath}" "%~dp0server.js" %*\r\n`);
    return { program, pidFile };
  }
  const program = path.join(dir, 'codex');
  fs.writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
  return { program, pidFile };
}

async function gone(pidFile: string): Promise<boolean> {
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  for (let i = 0; i < 50; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

test('codex: handshake with noise and split lines, then the process is ended', async () => {
  const reply = JSON.stringify({ id: 2, result: codexReply });
  const fake = fakeCodex(
    'ok',
    `if (m.id === 1) { send('warming up\\n{"method":"note"}\\n{"id":1,'); setTimeout(() => send('"result":{}}\\n'), 30); }
     if (m.method === 'account/rateLimits/read') {
       const reply = ${JSON.stringify(reply)};
       send(reply.slice(0, 20)); setTimeout(() => send(reply.slice(20) + '\\n'), 30);
     }`,
  );
  const outcome = await fetchCodex(fake.program, signal);
  assert.ok(outcome.ok, JSON.stringify(outcome));
  assert.equal(outcome.windows.length, 2);
  assert.ok(await gone(fake.pidFile), 'process left running');
});

test('codex: error reply, no answer and abort all settle and end the process', async () => {
  const refuses = fakeCodex(
    'key',
    `if (m.id === 1) send('{"id":1,"result":{}}\\n');
     if (m.id === 2) send('{"id":2,"error":{"code":-32600,"message":"chatgpt authentication required"}}\\n');`,
  );
  assert.deepEqual(await fetchCodex(refuses.program, signal), { ok: false, problem: 'noLimits' });
  assert.ok(await gone(refuses.pidFile));

  const silent = fakeCodex('silent', '');
  assert.deepEqual(await fetchCodex(silent.program, signal, { timeoutMs: 1500 }), {
    ok: false,
    problem: 'offline',
  });
  assert.ok(await gone(silent.pidFile));

  const abort = new AbortController();
  const hung = fakeCodex('hung', '');
  const pending = fetchCodex(hung.program, abort.signal);
  setTimeout(() => abort.abort(), 1500);
  assert.deepEqual(await pending, { ok: false, problem: 'error' });
  assert.ok(await gone(hung.pidFile));

  assert.deepEqual(await fetchCodex(path.join(root, 'missing', 'codex.exe'), signal), {
    ok: false,
    problem: 'error',
  });
});
