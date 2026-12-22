// Runs inside VS Code. See run.ts.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function run(): Promise<void> {
  const errors: unknown[] = [];
  const keep = (error: unknown) => void errors.push(error);
  process.on('uncaughtException', keep);
  process.on('unhandledRejection', keep);

  const extension = vscode.extensions.getExtension('eazyverse.claude-codex-limits');
  assert.ok(extension, 'the extension was not loaded');
  await extension.activate();
  assert.ok(extension.isActive, 'the extension did not activate');

  const commands = await vscode.commands.getCommands(true);
  for (const id of ['aiUsage.show', 'aiUsage.refresh']) {
    assert.ok(commands.includes(id), `${id} is not registered`);
  }

  await vscode.commands.executeCommand('aiUsage.refresh');

  // "show" waits for a choice in its list, so close the list until the command returns.
  let done = false;
  const shown = Promise.resolve(vscode.commands.executeCommand('aiUsage.show')).finally(() => (done = true));
  for (let i = 0; i < 50 && !done; i++) {
    await sleep(200);
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
  }
  assert.ok(done, 'aiUsage.show did not return after its list was closed');
  await shown;

  // Past the first delayed redraw.
  await sleep(6_000);

  // With nothing installed there is nothing to check, so nothing is ever saved.
  const storage = path.join(process.env.AI_USAGE_TEST_USER_DATA ?? '', 'User', 'globalStorage');
  assert.ok(fs.existsSync(storage), `VS Code storage is not at ${storage}`);
  assert.ok(
    !fs.existsSync(path.join(storage, 'eazyverse.claude-codex-limits', 'state.json')),
    'Claude or Codex was treated as installed',
  );

  const own = path.join('extension', 'dist', 'extension.js');
  assert.deepEqual(
    errors.filter((error) => String((error as Error | undefined)?.stack).includes(own)),
    [],
    'the extension threw in the background',
  );
  process.off('uncaughtException', keep);
  process.off('unhandledRejection', keep);
  console.log(`Integration test passed on VS Code ${vscode.version}.`);
}
