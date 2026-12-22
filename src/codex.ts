// Finds the Codex program and asks its app server for the plan limits.
import { ChildProcess, execFile, spawn, SpawnOptions } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseCodex } from './parse';
import { Outcome, Problem } from './types';

const TIMEOUT_MS = 20_000;
const MAX_OUTPUT = 4 * 1024 * 1024;

/**
 * The folders under the OpenAI extension's bin/ that can run here, best first.
 * Names look like "windows-x86_64" or "linux-aarch64".
 */
export function pickPlatformFolder(names: string[], platform: string, arch: string): string[] {
  const systems: Record<string, RegExp> = {
    win32: /(^|[-_])(windows|win32|win)($|[-_])/i,
    darwin: /(^|[-_])(macos|darwin|apple|osx|mac)($|[-_])/i,
    linux: /linux/i,
  };
  const x64 = /x86_64|x64|amd64/i;
  const arm = /aarch64|arm64/i;
  const mine = names.filter((name) => systems[platform]?.test(name));
  const exact = mine.filter((name) => (arch === 'arm64' ? arm : x64).test(name));
  const universal = mine.filter((name) => !x64.test(name) && !arm.test(name));
  // Windows and macOS can run x64 programs on Arm machines.
  const emulated = arch === 'arm64' && platform !== 'linux' ? mine.filter((name) => x64.test(name)) : [];
  return [...exact, ...universal, ...emulated];
}

export interface FindOptions {
  /** The codexPath setting. */
  setting?: string;
  /** Folder of the installed OpenAI extension. */
  extensionPath?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  arch?: string;
  home?: string;
}

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key ? env[key] : undefined;
}

function isProgram(file: string, platform: NodeJS.Platform): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findCodex(options: FindOptions = {}): string | undefined {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const home = options.home ?? os.homedir();
  const windows = platform === 'win32';
  const usable = (file: string) => path.isAbsolute(file) && isProgram(file, platform);

  let setting = options.setting?.trim().replace(/^"(.*)"$/, '$1');
  if (setting) {
    if (setting.startsWith('~')) setting = path.join(home, setting.slice(1));
    if (usable(setting)) return setting;
  }

  if (options.extensionPath) {
    const bin = path.join(options.extensionPath, 'bin');
    const program = windows ? 'codex.exe' : 'codex';
    let folders: string[] = [];
    try {
      folders = fs.readdirSync(bin);
    } catch {
      // This version of the extension has no bin folder.
    }
    for (const folder of [...pickPlatformFolder(folders, platform, arch), '']) {
      const file = path.join(bin, folder, program);
      if (usable(file)) return file;
    }
  }

  // Relative PATH entries are skipped, so a project folder cannot supply a program.
  const pathDirs = (envValue(env, 'PATH') ?? '')
    .split(windows ? ';' : ':')
    .map((dir) => dir.replace(/^"(.*)"$/, '$1'))
    .filter((dir) => dir && path.isAbsolute(dir));

  const common: string[] = windows
    ? [
        ...(env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin')] : []),
        ...(env.APPDATA ? [path.join(env.APPDATA, 'npm')] : []),
        path.join(home, '.local', 'bin'),
      ]
    : [
        '/opt/homebrew/bin',
        '/usr/local/bin',
        path.join(home, '.local', 'bin'),
        path.join(home, '.npm-global', 'bin'),
      ];

  // On Windows a real program anywhere beats an npm .cmd shim.
  for (const dirs of [pathDirs, common]) {
    for (const name of windows ? ['codex.exe', 'codex.cmd'] : ['codex']) {
      for (const dir of dirs) {
        const file = path.join(dir, name);
        if (usable(file)) return file;
      }
    }
  }
  return undefined;
}

export interface SpawnPlan {
  command: string;
  args: string[];
  options: SpawnOptions;
  /** The program runs behind cmd.exe, so the whole process tree must be ended. */
  tree: boolean;
}

export function spawnPlan(
  file: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): SpawnPlan | undefined {
  const windows = platform === 'win32';
  // An npm script needs "node", which is usually next to it.
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const extra = windows ? [] : ['/opt/homebrew/bin', '/usr/local/bin'];
  const childPath = [(windows ? path.win32 : path.posix).dirname(file), env[pathKey], ...extra]
    .filter(Boolean)
    .join(windows ? ';' : ':');
  const options: SpawnOptions = {
    env: { ...env, [pathKey]: childPath },
    cwd: os.homedir(),
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  };

  if (windows && /\.(cmd|bat)$/i.test(file)) {
    // These cannot be protected by quoting in cmd.exe.
    if (/["%\r\n]/.test(file)) return undefined;
    return {
      command: envValue(env, 'COMSPEC') || 'C:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/v:off', '/s', '/c', `""${file}" app-server"`],
      options: { ...options, windowsVerbatimArguments: true },
      tree: true,
    };
  }
  return { command: file, args: ['app-server'], options, tree: false };
}

export function classifyCodexError(message: string, code?: number): Problem {
  const text = message.toLowerCase();
  if (text.includes('chatgpt authentication required')) return 'noLimits';
  if (/\b429\b|too many requests/.test(text)) return 'rateLimited';
  if (/\b401\b|unauthorized|authentication required|not logged in|refresh token/.test(text)) return 'signedOut';
  if (code === -32601 || /method not found|unknown variant/.test(text)) return 'outdated';
  if (/error sending request|network|dns|connect|timed out|timeout/.test(text)) return 'offline';
  return 'error';
}

function stop(child: ChildProcess, tree: boolean): void {
  const running = () => child.exitCode === null && child.signalCode === null;
  if (tree && child.pid !== undefined && running()) {
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    execFile(taskkill, ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {
      child.stdin?.end();
      if (running()) child.kill();
    });
    return;
  }
  child.stdin?.end();
  child.kill();
  setTimeout(() => {
    if (running()) child.kill('SIGKILL');
  }, 2000).unref();
}

export interface CodexOptions {
  version?: string;
  timeoutMs?: number;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
}

/** One short app server run: initialize, read the limits, end the process. */
export function fetchCodex(file: string, signal: AbortSignal, options: CodexOptions = {}): Promise<Outcome> {
  return new Promise((resolve) => {
    const plan = spawnPlan(file, options.platform, options.env);
    if (!plan || signal.aborted) {
      resolve({ ok: false, problem: 'error' });
      return;
    }

    let child: ChildProcess;
    try {
      child = spawn(plan.command, plan.args, plan.options);
    } catch {
      resolve({ ok: false, problem: 'error' });
      return;
    }

    let settled = false;
    let buffer = '';
    const finish = (outcome: Outcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      stop(child, plan.tree);
      resolve(outcome);
    };
    const fail = (problem: Problem) => finish({ ok: false, problem });
    const onAbort = () => fail('error');
    const timer = setTimeout(() => fail('offline'), options.timeoutMs ?? TIMEOUT_MS);
    signal.addEventListener('abort', onAbort);

    const send = (message: unknown) => child.stdin?.write(`${JSON.stringify(message)}\n`);

    const handle = (line: string) => {
      let message: any;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      // Requests and notifications from the server carry a method. Skip them.
      if (!message || typeof message !== 'object' || message.method !== undefined) return;
      if (message.id !== 1 && message.id !== 2) return;
      if (message.error) {
        fail(classifyCodexError(String(message.error.message ?? ''), message.error.code));
      } else if (message.id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/rateLimits/read' });
      } else {
        const windows = parseCodex(message.result);
        finish(windows.length > 0 ? { ok: true, windows } : { ok: false, problem: 'noLimits' });
      }
    };

    child.on('error', () => fail('error'));
    child.on('close', () => fail('error'));
    child.stdin?.on('error', () => undefined);
    child.stdout?.on('error', () => undefined);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      buffer += chunk;
      let end: number;
      while (!settled && (end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        handle(line);
      }
      if (buffer.length > MAX_OUTPUT) fail('error');
    });

    send({
      id: 1,
      method: 'initialize',
      params: { clientInfo: { name: 'ai-usage', version: options.version ?? '0.1.0' } },
    });
  });
}
