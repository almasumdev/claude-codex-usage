// Runs the built extension against the real Claude and Codex, without VS Code.
// Two "windows" share one storage folder. Prints only percentages and reset times.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const Module = require('node:module');

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-usage-smoke-'));
const extensions = path.join(os.homedir(), '.vscode', 'extensions');
const chatgpt = fs.existsSync(extensions)
  ? fs.readdirSync(extensions).filter((n) => n.startsWith('openai.chatgpt-')).sort().pop()
  : undefined;

let requests = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  requests++;
  return realFetch(url, init);
};
let runs = 0;
let program = '';
const realSpawn = childProcess.spawn;
childProcess.spawn = (command, args, options) => {
  runs++;
  program = command;
  return realSpawn(command, args, options);
};

const items = [];
const notices = [];
const commands = [];
let picked = [];
const disposable = { dispose() {} };
const vscode = {
  StatusBarAlignment: { Right: 2 },
  QuickPickItemKind: { Separator: -1 },
  ThemeColor: class {
    constructor(id) {
      this.id = id;
    }
  },
  MarkdownString: class {
    constructor(value) {
      this.value = value;
    }
  },
  window: {
    createStatusBarItem: (id) => {
      const item = { id, shown: false, show() { this.shown = true; }, hide() { this.shown = false; }, dispose() {} };
      items.push(item);
      return item;
    },
    showWarningMessage: async (text) => void notices.push(text),
    showInformationMessage: async (text) => void notices.push(text),
    showQuickPick: async (list) => void (picked = list),
  },
  commands: {
    registerCommand: (id, run) => {
      commands.push({ id, run });
      return disposable;
    },
    executeCommand: async () => undefined,
  },
  workspace: {
    getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    onDidChangeConfiguration: () => disposable,
  },
  extensions: {
    getExtension: () => (chatgpt ? { extensionPath: path.join(extensions, chatgpt) } : undefined),
    onDidChange: () => disposable,
  },
};
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'vscode' ? vscode : load.call(this, request, ...rest);
};

const extension = require('../dist/extension.js');
const open = () => {
  const context = {
    globalStorageUri: { fsPath: storage },
    extension: { packageJSON: require('../package.json') },
    subscriptions: [],
  };
  extension.activate(context);
  return context;
};

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(storage, 'state.json'), 'utf8'));
  } catch {
    return { providers: {} };
  }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const when = (ms) => (ms === null ? 'none' : new Date(ms).toLocaleString());

(async () => {
  const started = Date.now();
  const first = open();
  const second = open();
  while (Date.now() - started < 45_000) {
    const { providers } = readState();
    if (providers.claude && providers.codex && !fs.existsSync(path.join(storage, 'state.lock'))) break;
    await sleep(100);
  }
  console.log(`first answers after ${Date.now() - started} ms`);
  console.log(`requests to Claude: ${requests}, Codex runs: ${runs}`);
  console.log(`Codex program: ${chatgpt && program.includes(chatgpt) ? 'bundled in ' + chatgpt : path.basename(program)}`);

  const state = readState();
  for (const [name, provider] of Object.entries(state.providers)) {
    console.log(`${name}: ${provider.problem ?? 'ok'}`);
    for (const w of provider.windows) console.log(`  ${w.label}: ${w.usedPercent}%, resets ${when(w.resetsAt)}`);
  }
  // The click command redraws its window from the shared file.
  await commands.filter((c) => c.id === 'aiUsage.show')[1].run();
  await commands.filter((c) => c.id === 'aiUsage.show')[0].run();
  for (const item of items) {
    console.log(`status bar ${item.id}: ${item.shown ? item.text : 'hidden'} ${item.backgroundColor?.id ?? ''}`);
  }
  console.log('hover of the first item:');
  console.log(items[0].tooltip?.value);
  console.log('click list:');
  for (const row of picked) console.log(`  ${row.label} | ${row.description ?? ''} | ${row.detail ?? ''}`);
  console.log('notifications:', notices);

  const saved = fs.readFileSync(path.join(storage, 'state.json'), 'utf8');
  console.log(`shared file: ${saved.length} bytes, token or account id inside: ${/sk-ant|Bearer|accessToken|accountId/i.test(saved)}`);
  console.log(`files in storage: ${fs.readdirSync(storage).join(', ')}`);

  for (const context of [first, second]) for (const s of context.subscriptions) s.dispose();
  fs.rmSync(storage, { recursive: true, force: true });
})();
