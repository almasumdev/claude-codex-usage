<p align="center">
  <img src="media/banner.png" alt="AI Usage: Claude Code and Codex plan limits shown in the VS Code status bar">
</p>

<h1 align="center">AI Usage: Claude Code and Codex usage limits in the VS Code status bar</h1>

<p align="center">See how much of your plan is left, and when it resets, without leaving your editor.</p>

<p align="center">
  <a href="https://github.com/almasumdev/claude-codex-usage/releases/latest"><img src="https://img.shields.io/github/v/release/almasumdev/claude-codex-usage" alt="Latest release"></a>
  <a href="https://github.com/almasumdev/claude-codex-usage/actions/workflows/release.yml"><img src="https://github.com/almasumdev/claude-codex-usage/actions/workflows/release.yml/badge.svg" alt="Release workflow status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="Windows, macOS and Linux">
</p>

AI Usage is a free, open source VS Code extension that shows your Claude Code usage and Codex usage in the status bar. You can see your 5 hour and weekly limits, and when they reset, before a rate limit stops you in the middle of a task.

## Claude Code and Codex usage at a glance

The pictures are drawn previews with example numbers.

![Status bar items for Claude and Codex in their normal, yellow and red states](media/status-bar.png)

![Hover card listing each limit with the percent used, a bar and the reset time](media/hover.png)

![List opened by clicking a status bar item, showing limits, last update, Refresh and Settings](media/list.png)

## Features

1. Separate `Claude` and `Codex` items in the status bar, next to each other. Each shows the 5 hour and weekly limit side by side, or just the one your plan has.
2. An item turns yellow at 75% and red at 90%. If a model's own limit is the reason, the item shows that one too.
3. Hover to see every limit, its reset time and when the numbers were last updated.
4. Click to see the same list, with Refresh and Settings.
5. A notification when a limit reaches 90%, and another when that limit has reset.
6. A tool that is not installed stays hidden.

## Requirements

1. VS Code 1.90 or newer, on Windows, macOS or Linux.
2. For Claude: Claude Code, signed in with your Claude plan.
3. For Codex: the Codex extension or the Codex command line tool, signed in with your ChatGPT plan. A sign-in with an API key has no plan limits to show.

You only need the one you use.

## Install

AI Usage is on the VS Code Marketplace. It is not on Open VSX yet.

### From the VS Code Marketplace

1. In VS Code, open the Extensions view.
2. Search for "AI Usage: Claude and Codex Limits" (or `almasumdev.claude-codex-limits`).
3. Choose Install.

Updates arrive by themselves. You can also start from the [Marketplace page](https://marketplace.visualstudio.com/items?itemName=almasumdev.claude-codex-limits), or install it from a terminal:

```
code --install-extension almasumdev.claude-codex-limits
```

### From a .vsix file on GitHub

The same file works on all three systems. An extension installed this way does not update itself.

1. Open the [latest release](https://github.com/almasumdev/claude-codex-usage/releases/latest) and download `claude-codex-limits-<version>.vsix`.
2. In VS Code, open the Extensions view.
3. Open the menu with the three dots and choose "Install from VSIX...".
4. Pick the file you downloaded.

Or install it from a terminal, in the folder that holds the file. Replace `<version>` with the number in the file name:

```
code --install-extension claude-codex-limits-<version>.vsix
```

The `code` command, for either way of installing:

1. Windows: run it in PowerShell or Command Prompt.
2. macOS: if `code` is not found, open VS Code, press Cmd+Shift+P and run "Shell Command: Install 'code' command in PATH" first.
3. Linux: run it in any terminal.

To hear about new versions of the `.vsix` file, open the [repository](https://github.com/almasumdev/claude-codex-usage), choose Watch, then Custom, then Releases.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `aiUsage.refreshMinutes` | 5 | How often to check, from 2 to 60 minutes. |
| `aiUsage.showClaude` | on | Show Claude limits. |
| `aiUsage.showCodex` | on | Show Codex limits. |
| `aiUsage.notifications` | on | Tell you about 90% and resets. |
| `aiUsage.codexPath` | empty | Full path to the Codex program, if it is not found. |

The Command Palette also has "AI Usage: Show limits" and "AI Usage: Refresh".

## How it works

1. For Claude, the extension reads the sign-in that Claude Code saved and asks Anthropic for your plan limits.
2. For Codex, it starts the Codex program's own app server, asks for your rate limits, then closes it.
3. The answers are saved in a small file that all your VS Code windows share, so they do not each ask on their own.
4. By default this happens once every 5 minutes. After a failed check it waits longer, and if a service says there were too many requests, it waits before asking again.

No prompt is sent to any model.

## What it reads and sends

1. **Claude sign-in.** Read from `.credentials.json` in your Claude folder (`~/.claude`, or `CLAUDE_CONFIG_DIR` if you set it). On macOS it can come from the Keychain entry "Claude Code-credentials", and macOS may ask for permission the first time.
2. **Where the sign-in goes.** Only to `api.anthropic.com`. The extension never stores or logs it.
3. **Codex.** The extension does not read your Codex sign-in. It asks the Codex program, which talks to OpenAI itself.
4. **What is saved.** Limit names, percentages, reset times and the state of the last check.
5. **What it never opens.** Your chat logs.

The extension has no telemetry.

## Light on your PC

All windows share one check every 5 minutes. On one Windows PC, a check took about 1 second and about 36 MB of reads, nearly all of it the Codex program starting. Your numbers may differ.

If you want fewer checks, raise `aiUsage.refreshMinutes`. If you only use Claude, turn off `aiUsage.showCodex`.

## FAQ

### How do I see my Claude Code weekly limit in VS Code?

Install AI Usage and sign in to Claude Code with your Claude plan. Hover the `Claude` item in the status bar. The weekly limit is listed as "Week", with the percent used and the reset time. The status bar item shows the percent too, as "Week" next to the 5 hour limit ("5h").

### When does my Codex limit reset?

Hover the `Codex` item. Each limit shows how long is left and the local time it resets, as reported by Codex.

### Why is there no cost or token count?

AI Usage shows plan limits, which arrive as percentages. Counting tokens or cost would mean reading your chat logs, and it does not open them.

### Why did Claude's 5 hour limit not show?

The extension lists only the limits that Anthropic's answer contains with a number. If the 5 hour limit is not in that answer, it cannot be shown. Choose Refresh to ask again. If the item says to sign in again, open Claude Code, which renews the sign-in itself.

### Why is Codex not found on macOS?

The extension looks in the Codex extension, on your `PATH`, and in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` and `~/.npm-global/bin`. If Codex is somewhere else, for example under a Node version manager:

1. Run `which codex` in a terminal.
2. Open the VS Code settings and search for `aiUsage.codexPath`.
3. Paste the full path there.

### Why is there no Claude or Codex item at all?

An item stays hidden when the tool is not found, when it is turned off in settings, or before the first check has finished. For Claude, check that Claude Code is installed. For Codex, see the question above.

### Does it work in Cursor or other VS Code forks?

It has not been tested there. The `.vsix` file should install in a fork that supports VSIX files.

## Limits of this extension

1. The Claude numbers come from an address that Anthropic has not documented. It may change or stop working at any time. If it does, the Codex numbers keep working.
2. The numbers are as fresh as the last check, not live.
3. When a check fails, the last good numbers stay on screen and the hover says they are old.

## Contributing and project info

1. [Contributing](CONTRIBUTING.md): how to build, test and send a change.
2. [Changelog](CHANGELOG.md): what changed in each version.
3. [Security](SECURITY.md): how to report a security problem.
4. [License](LICENSE): MIT.

AI Usage is an independent project. It is not affiliated with or endorsed by Anthropic or OpenAI. Claude and Codex are trademarks of their owners. The small interface icons in the pictures are Microsoft's [Codicons](https://github.com/microsoft/vscode-codicons), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
