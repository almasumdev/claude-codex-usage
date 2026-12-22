// The VS Code side: status bar, hover, list, notifications and the timer.
import * as vscode from 'vscode';
import { claudeInstalled, fetchClaude } from './claude';
import { fetchCodex, findCodex } from './codex';
import {
  alertText,
  headline,
  level,
  noteText,
  pickRows,
  statusText,
  tooltipMarkdown,
  updatedText,
} from './format';
import { Poller } from './poller';
import { AlertEvent, canRefresh, clampMinutes } from './rules';
import { Store } from './store';
import { NAMES, ProviderId, PROVIDERS } from './types';

const TICK_MS = 30_000;
/** A window that did not make the first request picks up the answer soon after. */
const FIRST_REDRAW_MS = 5_000;
const FIND_CACHE_MS = 5 * 60_000;

type Item = vscode.QuickPickItem & { action?: 'refresh' | 'settings' };

class AiUsage implements vscode.Disposable {
  private readonly store: Store;
  private readonly poller: Poller;
  private readonly items = new Map<ProviderId, vscode.StatusBarItem>();
  private readonly tooltips = new Map<ProviderId, string>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly timer: NodeJS.Timeout;
  private readonly firstRedraw: NodeJS.Timeout;
  private codex: { path: string | undefined; at: number } | undefined;
  private busy = new Set<ProviderId>();
  private disposed = false;

  constructor(context: vscode.ExtensionContext) {
    this.store = new Store(context.globalStorageUri.fsPath);
    const version = String(context.extension.packageJSON.version);
    this.poller = new Poller(this.store, {
      claude: (signal) => fetchClaude(signal),
      codex: (signal) => {
        const file = this.codexPath();
        return file
          ? fetchCodex(file, signal, { version })
          : Promise.resolve({ ok: false, problem: 'error' as const });
      },
    });

    PROVIDERS.forEach((id, index) => {
      const item = vscode.window.createStatusBarItem(
        `aiUsage.${id}`,
        vscode.StatusBarAlignment.Right,
        // Above the editor's own items (Ln/Col, language and so on, at about 100.x), so an
        // open file never splits the two apart. Other extensions often use whole numbers,
        // so these are unusual, very close fractions that leave no room between them.
        102.0432 - index * 0.0001,
      );
      item.name = `AI Usage (${NAMES[id]})`;
      item.command = 'aiUsage.show';
      this.items.set(id, item);
      this.disposables.push(item);
    });

    this.disposables.push(
      vscode.commands.registerCommand('aiUsage.refresh', () => this.refresh()),
      vscode.commands.registerCommand('aiUsage.show', () => this.show()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (!event.affectsConfiguration('aiUsage')) return;
        this.codex = undefined;
        this.tick();
      }),
      vscode.extensions.onDidChange(() => (this.codex = undefined)),
    );

    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.firstRedraw = setTimeout(() => this.render(), FIRST_REDRAW_MS);
    this.tick();
  }

  private config() {
    return vscode.workspace.getConfiguration('aiUsage');
  }

  private intervalMs(): number {
    return clampMinutes(this.config().get('refreshMinutes')) * 60_000;
  }

  private codexPath(): string | undefined {
    if (!this.codex || Date.now() - this.codex.at > FIND_CACHE_MS) {
      const path = findCodex({
        setting: this.config().get<string>('codexPath'),
        extensionPath: vscode.extensions.getExtension('openai.chatgpt')?.extensionPath,
      });
      this.codex = { path, at: Date.now() };
    }
    return this.codex.path;
  }

  /** Turned on in settings and installed on this computer. */
  private shown(): ProviderId[] {
    return PROVIDERS.filter((id) => {
      if (!this.config().get(id === 'claude' ? 'showClaude' : 'showCodex', true)) return false;
      return id === 'claude' ? claudeInstalled() : this.codexPath() !== undefined;
    });
  }

  private tick(): void {
    this.render();
    void this.poll(false);
  }

  private async poll(manual: boolean): Promise<void> {
    try {
      await this.poller.poll(
        { providers: this.shown(), intervalMs: this.intervalMs(), manual },
        (id, events) => {
          this.busy.delete(id);
          this.render();
          this.notify(events);
        },
      );
    } catch {
      // Never let a background check show up as an extension error.
    }
  }

  private notify(events: AlertEvent[]): void {
    if (!this.config().get('notifications', true)) return;
    for (const event of events) {
      const text = alertText(event, Date.now());
      if (event.type === 'high') void vscode.window.showWarningMessage(text);
      else void vscode.window.showInformationMessage(text);
    }
  }

  private async refresh(): Promise<void> {
    this.codex = undefined;
    const providers = this.shown();
    const state = this.store.load();
    const now = Date.now();
    const waiting = providers.filter((id) => !canRefresh(state.providers[id], now));
    for (const id of waiting) {
      const minutes = Math.ceil(((state.providers[id]?.blockedUntil ?? now) - now) / 60_000);
      void vscode.window.showInformationMessage(
        `${NAMES[id]} asked us to wait. Try again in ${minutes} min.`,
      );
    }
    this.busy = new Set(providers.filter((id) => !waiting.includes(id)));
    this.render();
    await this.poll(true);
    this.busy.clear();
    this.render();
  }

  private render(): void {
    if (this.disposed) return;
    const state = this.store.load();
    const shown = this.shown();
    const now = Date.now();
    for (const [id, item] of this.items) {
      const provider = state.providers[id];
      if (!provider || !shown.includes(id)) {
        item.hide();
        continue;
      }
      item.text = statusText(id, provider, now, this.busy.has(id));
      const colour = level(headline(provider.windows, now));
      item.backgroundColor =
        colour === 'normal' ? undefined : new vscode.ThemeColor(`statusBarItem.${colour}Background`);

      // Replacing an unchanged hover would close it under the pointer.
      const text = `${tooltipMarkdown(id, provider, now)}\n\n[Refresh](command:aiUsage.refresh)`;
      if (this.tooltips.get(id) !== text) {
        this.tooltips.set(id, text);
        const tooltip = new vscode.MarkdownString(text);
        tooltip.isTrusted = { enabledCommands: ['aiUsage.refresh'] };
        item.tooltip = tooltip;
      }
      item.show();
    }
  }

  private async show(): Promise<void> {
    this.render();
    const state = this.store.load();
    const now = Date.now();
    const items: Item[] = [];
    const separator = (label: string): Item => ({ label, kind: vscode.QuickPickItemKind.Separator });

    for (const id of this.shown()) {
      const provider = state.providers[id];
      if (!provider) continue;
      items.push(separator(NAMES[id]), ...pickRows(provider, now));
      items.push({
        label: `$(history) ${updatedText(provider.fetchedAt, now)}`,
        description: noteText(id, provider),
      });
    }
    if (items.length === 0) items.push({ label: '$(info) No limits to show yet' });
    items.push(
      separator(''),
      { label: '$(refresh) Refresh', action: 'refresh' },
      { label: '$(gear) Settings', action: 'settings' },
    );

    const picked = await vscode.window.showQuickPick(items, {
      title: 'AI Usage',
      placeHolder: 'Your plan limits',
    });
    if (picked?.action === 'refresh') await this.refresh();
    if (picked?.action === 'settings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:almasumdev.claude-codex-limits');
    }
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
    clearTimeout(this.firstRedraw);
    this.poller.dispose();
    for (const disposable of this.disposables) disposable.dispose();
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(new AiUsage(context));
}
