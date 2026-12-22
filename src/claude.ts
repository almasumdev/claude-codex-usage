// Reads the Claude Code sign-in token and asks for the plan limits.
// The token is only read, only sent to api.anthropic.com, and never stored,
// logged or put in an error.
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseClaude } from './parse';
import { parseRetryAfter } from './rules';
import { Outcome } from './types';

export const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const TIMEOUT_MS = 20_000;

export interface Credentials {
  token: string;
  expiresAt: number | null;
}

export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  return env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
}

export function claudeInstalled(): boolean {
  return fs.existsSync(claudeConfigDir());
}

/** Takes only the Claude entry. The file holds other tokens that we ignore. */
export function parseCredentials(text: string): Credentials | null {
  try {
    const oauth = JSON.parse(text)?.claudeAiOauth;
    const token: unknown = oauth?.accessToken;
    if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)) return null;
    return { token, expiresAt: typeof oauth.expiresAt === 'number' ? oauth.expiresAt : null };
  } catch {
    return null;
  }
}

function readKeychain(signal: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      '/usr/bin/security',
      ['find-generic-password', '-s', 'Claude Code-credentials', '-w'],
      { timeout: 30_000, signal },
      (error, stdout) => resolve(error ? '' : stdout),
    );
  });
}

async function readCredentials(signal: AbortSignal): Promise<Credentials | null> {
  try {
    return parseCredentials(await fs.promises.readFile(path.join(claudeConfigDir(), '.credentials.json'), 'utf8'));
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    if (!missing || process.platform !== 'darwin') return null;
    return parseCredentials(await readKeychain(signal));
  }
}

export interface ClaudeDeps {
  credentials: (signal: AbortSignal) => Promise<Credentials | null>;
  fetch: typeof fetch;
  now: () => number;
}

const defaults: ClaudeDeps = {
  credentials: readCredentials,
  fetch: (input, init) => fetch(input, init),
  now: Date.now,
};

export async function fetchClaude(signal: AbortSignal, deps: ClaudeDeps = defaults): Promise<Outcome> {
  const credentials = await deps.credentials(signal);
  if (!credentials || (credentials.expiresAt !== null && credentials.expiresAt <= deps.now())) {
    return { ok: false, problem: 'signedOut' };
  }

  const request = new AbortController();
  const abort = () => request.abort();
  const timer = setTimeout(abort, TIMEOUT_MS);
  signal.addEventListener('abort', abort);
  try {
    const response = await deps.fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        'anthropic-beta': 'oauth-2025-04-20',
      },
      redirect: 'error',
      signal: request.signal,
    });
    if (!response.ok) {
      // Frees the connection. The body is not needed.
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 401 || response.status === 403) return { ok: false, problem: 'signedOut' };
      if (response.status === 429) {
        const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'), deps.now());
        return { ok: false, problem: 'rateLimited', retryAfterMs };
      }
      return { ok: false, problem: 'error' };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { ok: false, problem: 'error' };
    }
    const windows = parseClaude(body);
    return windows.length > 0 ? { ok: true, windows } : { ok: false, problem: 'noLimits' };
  } catch {
    // The error text is dropped on purpose: it can quote the request headers.
    return { ok: false, problem: 'offline' };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
