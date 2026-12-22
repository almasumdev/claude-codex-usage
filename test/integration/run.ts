// Starts a real VS Code and runs suite.ts inside it, using the files from the packaged .vsix,
// on what looks like a computer with neither Claude nor Codex. Run "npm run package" first.
// VSCODE_VERSION picks the VS Code to download, "stable" if not set.
import { runTests } from '@vscode/test-electron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { findCodex } from '../../src/codex';

const { entries } = require('../../scripts/vsix.js') as {
  entries: (file: string) => { name: string; data: () => Buffer }[];
};

async function main(): Promise<void> {
  const root = path.resolve(__dirname, '..', '..');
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

    const home = path.join(temp, 'h');
    const appData = path.join(home, 'AppData', 'Roaming');
    const localAppData = path.join(home, 'AppData', 'Local');
    for (const dir of [appData, localAppData]) fs.mkdirSync(dir, { recursive: true });

    const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
    const env = {
      HOME: home,
      USERPROFILE: home,
      APPDATA: appData,
      LOCALAPPDATA: localAppData,
      CLAUDE_CONFIG_DIR: path.join(home, 'no-claude'),
      CODEX_HOME: path.join(home, 'no-codex'),
      [pathKey]: (process.env[pathKey] ?? '')
        .split(path.delimiter)
        .filter((dir) => !['codex', 'codex.exe', 'codex.cmd'].some((file) => fs.existsSync(path.join(dir, file))))
        .join(path.delimiter),
    };
    // Some system folders are searched even when they are not on PATH.
    const codex = findCodex({ env: { ...process.env, ...env }, home });
    if (codex) throw new Error(`Codex is installed at ${codex}, so this would not be a clean computer.`);

    const userData = path.join(temp, 'u');
    await runTests({
      version: process.env.VSCODE_VERSION || 'stable',
      extensionDevelopmentPath: path.join(temp, 'x', 'extension'),
      extensionTestsPath: path.join(__dirname, 'suite.js'),
      extensionTestsEnv: { ...env, AI_USAGE_TEST_USER_DATA: userData },
      launchArgs: [
        `--user-data-dir=${userData}`,
        `--extensions-dir=${path.join(temp, 'e')}`,
        '--disable-extensions',
        // Keeps the login shell from putting the real PATH back on macOS and Linux.
        '--force-disable-user-env',
      ],
    });
  } finally {
    try {
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // VS Code can hold a file for a moment. A leftover temp folder is not a failure.
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
