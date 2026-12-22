# AI Usage

Shows how much of your Claude and Codex plan limits you have used, in the VS Code status bar.

It checks your limits every few minutes.

## What you see

1. Two items on the right of the status bar, for example `Claude 45%` and `Codex 95%`. Each shows your fullest limit. The item turns yellow at 75% and red at 90%.
2. Hover an item to see every limit, when it resets and when the numbers were updated.
3. Click an item to see the same list, with Refresh and Settings.
4. A notification when a limit reaches 90%, and another when that limit has reset.

A tool that is not installed is hidden.

## What you need

1. For Claude: Claude Code, signed in with your Claude plan.
2. For Codex: the Codex extension or the Codex command line tool, signed in with your ChatGPT plan. A sign-in with an API key has no plan limits to show.

## Install

The same `.vsix` file works on Windows, macOS and Linux.

In VS Code:

1. Open the Extensions view.
2. Open the menu with the three dots and choose "Install from VSIX...".
3. Pick `ai-usage-0.1.0.vsix`.

Or from a terminal:

```
code --install-extension ai-usage-0.1.0.vsix
```

1. Windows: run it in PowerShell or Command Prompt.
2. macOS: if `code` is not found, open VS Code, press Cmd+Shift+P and run "Shell Command: Install 'code' command in PATH" first.
3. Linux: run it in any terminal.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `aiUsage.refreshMinutes` | 5 | How often to check, from 2 to 60 minutes. |
| `aiUsage.showClaude` | on | Show Claude limits. |
| `aiUsage.showCodex` | on | Show Codex limits. |
| `aiUsage.notifications` | on | Tell you about 90% and resets. |
| `aiUsage.codexPath` | empty | Full path to the Codex program, if it is not found. |

## Good to know

The Claude numbers come from an address that Anthropic has not documented. It may change or stop working at any time. If it does, the Codex numbers keep working.

If the Claude item asks you to sign in again, open Claude Code. It renews the sign-in itself.

On macOS the first check may ask for permission to read "Claude Code-credentials" from the Keychain.

## Build

1. `npm install`
2. `npm run check`
3. `npm test`
4. `npm run package`
