// Starts a real VS Code and runs suite.ts inside it, using the files from the packaged .vsix,
// on what looks like a computer with neither Claude nor Codex. Run "npm run package" first.
// VSCODE_VERSION picks the VS Code to download, "stable" if not set.
//
// VS Code is run by a second copy of this script, so that a run that hangs can be ended,
// together with everything it started.
import { downloadAndUnzipVSCode, runTests, TestOptions } from '@vscode/test-electron';
import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { findCodex } from '../../src/codex';

const { entries } = require('../../scripts/vsix.js') as {
  entries: (file: string) => { name: string; data: () => Buffer }[];
};

/** How long VS Code may take. A good run needs well under a minute. */
const LIMIT_SECONDS = Number(process.env.AI_USAGE_TEST_LIMIT_SECONDS) || 180;
const root = path.resolve(__dirname, '..', '..');
const mac = process.platform === 'darwin';
/** Where a failed run on macOS in CI leaves what it saw. CI uploads this folder. */
const failureDir = mac && process.env.CI ? path.join(root, 'out-test', 'failure') : undefined;

function log(text: string): void {
  console.log(`[run ${new Date().toISOString()}] ${text}`);
}

/** Looks at a hung VS Code while it is still there. */
function lookAtHang(userData: string): void {
  if (!failureDir) return;
  spawnSync('screencapture', ['-x', path.join(failureDir, 'screen-at-limit.png')], { timeout: 20_000 });
  // The call stack of the main process shows what it is stuck in.
  const main = spawnSync('pgrep', ['-o', '-f', userData], { encoding: 'utf8', timeout: 10_000 }).stdout?.trim();
  if (main) spawnSync('sample', [main, '3', '-file', path.join(failureDir, 'main-process-sample.txt')], { timeout: 30_000 });
}

function endTree(child: ChildProcess, userData: string): void {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    return;
  }
  try {
    // The child leads its own process group, so this reaches VS Code and its helpers.
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
  // Anything that left the group but still uses our folder.
  spawnSync('pkill', ['-9', '-f', userData]);
}

function runWithLimit(optionsFile: string, userData: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...process.execArgv, __filename, optionsFile], {
      stdio: 'inherit',
      detached: process.platform !== 'win32',
    });
    let stopped = false;
    const stop = (reason: string) => {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      log(reason);
      lookAtHang(userData);
      endTree(child, userData);
      reject(new Error(reason));
    };
    const timer = setTimeout(() => stop(`VS Code did not finish within ${LIMIT_SECONDS} s.`), LIMIT_SECONDS * 1000);
    const interrupted = () => stop('The test run was interrupted.');
    process.once('SIGINT', interrupted);
    process.once('SIGTERM', interrupted);
    child.on('error', (error) => stop(`Could not start the test run: ${error.message}`));
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      process.off('SIGINT', interrupted);
      process.off('SIGTERM', interrupted);
      if (stopped) return;
      if (code === 0) resolve();
      else reject(new Error(`The VS Code test run failed (${signal ?? `exit code ${code}`}).`));
    });
  });
}

async function main(): Promise<void> {
  const { name, version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // Short names: VS Code puts a socket in the user data folder, and long paths break it.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'au-'));
  try {
    for (const entry of entries(path.join(root, `${name}-${version}.vsix`))) {
      if (!entry.name.startsWith('extension/')) continue;
      const file = path.join(temp, 'x', entry.name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, entry.data());
    }

    const emptyHome = path.join(temp, 'h');
    const appData = path.join(emptyHome, 'AppData', 'Roaming');
    const localAppData = path.join(emptyHome, 'AppData', 'Local');
    for (const dir of [appData, localAppData]) fs.mkdirSync(dir, { recursive: true });

    // macOS finds the login keychain through HOME. With an empty one, VS Code stops at a
    // system dialog that nobody can answer. So macOS keeps the real HOME, and the extension
    // is pointed away from Claude and Codex by their own variables below.
    const home = mac ? os.homedir() : emptyHome;
    const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
    const env = {
      ...(mac ? {} : { HOME: home, USERPROFILE: home }),
      APPDATA: appData,
      LOCALAPPDATA: localAppData,
      CLAUDE_CONFIG_DIR: path.join(emptyHome, 'no-claude'),
      CODEX_HOME: path.join(emptyHome, 'no-codex'),
      [pathKey]: (process.env[pathKey] ?? '')
        .split(path.delimiter)
        .filter((dir) => !['codex', 'codex.exe', 'codex.cmd'].some((file) => fs.existsSync(path.join(dir, file))))
        .join(path.delimiter),
    };
    // Some folders are searched even when they are not on PATH.
    const codex = findCodex({ env: { ...process.env, ...env }, home });
    if (codex) throw new Error(`Codex is installed at ${codex}, so this would not be a clean computer.`);

    log('Getting VS Code.');
    const vscodeExecutablePath = await downloadAndUnzipVSCode({ version: process.env.VSCODE_VERSION || 'stable' });

    if (failureDir) fs.mkdirSync(failureDir, { recursive: true });
    const userData = path.join(temp, 'u');
    const progress = path.join(temp, 'progress.txt');
    const options: TestOptions = {
      vscodeExecutablePath,
      extensionDevelopmentPath: path.join(temp, 'x', 'extension'),
      extensionTestsPath: path.join(__dirname, 'suite.js'),
      extensionTestsEnv: {
        ...env,
        AI_USAGE_TEST_USER_DATA: userData,
        AI_USAGE_TEST_PROGRESS: progress,
        AI_USAGE_TEST_FAILURE_DIR: failureDir,
      },
      launchArgs: [
        `--user-data-dir=${userData}`,
        `--extensions-dir=${path.join(temp, 'e')}`,
        '--disable-extensions',
        // Built-in sign-in extensions read saved secrets at start. Keep them off the system keychain.
        '--use-inmemory-secretstorage',
        // Keeps the login shell from putting the real PATH back on macOS and Linux.
        '--force-disable-user-env',
      ],
    };
    const optionsFile = path.join(temp, 'options.json');
    fs.writeFileSync(optionsFile, JSON.stringify(options));

    log(`Starting VS Code. It has ${LIMIT_SECONDS} s.`);
    try {
      await runWithLimit(optionsFile, userData);
      log('VS Code finished.');
    } catch (error) {
      // Written by the suite itself, so it is there even when VS Code passed no output on.
      console.log(fs.existsSync(progress) ? `The suite got this far:\n${fs.readFileSync(progress, 'utf8')}` : 'The suite never started.');
      const logs = path.join(userData, 'logs');
      if (failureDir && fs.existsSync(logs)) {
        fs.cpSync(logs, path.join(failureDir, 'vscode-logs'), { recursive: true });
      }
      throw error;
    }
  } finally {
    try {
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // VS Code can hold a file for a moment. A leftover temp folder is not a failure.
    }
  }
}

// With an argument this is the second copy, which only runs VS Code.
const optionsFile = process.argv[2];
(optionsFile ? runTests(JSON.parse(fs.readFileSync(optionsFile, 'utf8'))) : main()).catch((error) => {
  console.error(error);
  process.exit(1);
});
