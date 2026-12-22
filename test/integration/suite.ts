// Runs inside VS Code. See run.ts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';

const STEP_SECONDS = 30;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function log(text: string): void {
  const line = `[suite ${new Date().toISOString()}] ${text}`;
  console.log(line);
  // A stuck VS Code passes no output on, so run.ts also reads this file.
  if (process.env.AI_USAGE_TEST_PROGRESS) fs.appendFileSync(process.env.AI_USAGE_TEST_PROGRESS, `${line}\n`);
}

/** Runs one named step, and fails with that name if it throws or takes too long. */
async function step<T>(name: string, work: () => T | Thenable<T>): Promise<T> {
  log(`start: ${name}`);
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      Promise.resolve(work()),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer after ${STEP_SECONDS} s`)), STEP_SECONDS * 1000);
      }),
    ]);
    log(`done: ${name}`);
    return result;
  } catch (error) {
    log(`FAILED: ${name}: ${error instanceof Error ? error.message : String(error)}`);
    screenshot();
    throw new Error(`Step "${name}" failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

/** Only set on macOS in CI, where a system dialog can be in the way. */
function screenshot(): void {
  const dir = process.env.AI_USAGE_TEST_FAILURE_DIR;
  if (!dir) return;
  try {
    execFileSync('screencapture', ['-x', path.join(dir, 'screen-at-failure.png')], { timeout: 15_000 });
  } catch {
    log('could not take a screenshot');
  }
}

export async function run(): Promise<void> {
  const errors: unknown[] = [];
  const keep = (error: unknown) => void errors.push(error);
  process.on('uncaughtException', keep);
  process.on('unhandledRejection', keep);
  log(`the suite is running in VS Code ${vscode.version}`);

  const extension = await step('find the extension', () => {
    const found = vscode.extensions.getExtension('almasumdev.claude-codex-limits');
    assert.ok(found, 'the extension was not loaded');
    return found;
  });

  await step('activate the extension', async () => {
    await extension.activate();
    assert.ok(extension.isActive, 'the extension did not activate');
  });

  await step('check the commands are registered', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const id of ['aiUsage.show', 'aiUsage.refresh']) {
      assert.ok(commands.includes(id), `${id} is not registered`);
    }
  });

  await step('run aiUsage.refresh', () => vscode.commands.executeCommand('aiUsage.refresh'));

  // "show" waits for a choice in its list, so close the list until the command returns.
  await step('run aiUsage.show and close its list', async () => {
    let done = false;
    const shown = Promise.resolve(vscode.commands.executeCommand('aiUsage.show')).finally(() => (done = true));
    for (let i = 0; i < 50 && !done; i++) {
      await sleep(200);
      await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    }
    assert.ok(done, 'aiUsage.show did not return after its list was closed');
    await shown;
  });

  await step('wait past the first delayed redraw', () => sleep(6_000));

  // With nothing installed there is nothing to check, so nothing is ever saved.
  await step('check nothing was saved', () => {
    const storage = path.join(process.env.AI_USAGE_TEST_USER_DATA ?? '', 'User', 'globalStorage');
    assert.ok(fs.existsSync(storage), `VS Code storage is not at ${storage}`);
    assert.ok(
      !fs.existsSync(path.join(storage, 'almasumdev.claude-codex-limits', 'state.json')),
      'Claude or Codex was treated as installed',
    );
  });

  await step('check for background errors', () => {
    const own = path.join('extension', 'dist', 'extension.js');
    assert.deepEqual(
      errors.filter((error) => String((error as Error | undefined)?.stack).includes(own)),
      [],
      'the extension threw in the background',
    );
  });

  process.off('uncaughtException', keep);
  process.off('unhandledRejection', keep);
  log(`Integration test passed on VS Code ${vscode.version}.`);
}
