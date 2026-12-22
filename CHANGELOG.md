# Changelog

All notable changes to this project are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/).

## [0.3.1] - 2026-12-22

### Changed

1. The extension ID is now `almasumdev.claude-codex-limits`.
2. If you installed 0.3.0 or older from GitHub, uninstall `eazyverse.claude-codex-limits` first. Otherwise you have two copies installed, and they clash.

## [0.3.0] - 2026-12-22

### Changed

1. Each status bar item now shows the 5 hour and weekly limit side by side, or just the one your plan has. Before, it showed only your fullest limit.
2. A model's own limit stays in the hover and the list. The status bar names it when it is your fullest limit and at 75% or more, or when there is no other limit to show.

### Fixed

1. Another extension's status bar item could sit between the Claude and Codex items.

## [0.2.0] - 2026-12-22

The first public release.

### Added

1. Two items in the status bar, one for Claude and one for Codex. Each shows your fullest limit. They stay side by side when a file is open.
2. An item turns yellow at 75% and red at 90%.
3. Hover an item to see every limit, when it resets and when the numbers were last updated.
4. Click an item to see the same list, with Refresh and Settings.
5. A notification when a limit reaches 90%, and another when that limit has reset.
6. A check every 5 minutes by default, from 2 to 60. All open windows share one check, and it waits longer after a failure or when asked to.
7. A tool that is not installed stays hidden.
8. Settings to hide Claude or Codex, turn notifications off and point to the Codex program.
9. One `.vsix` file for Windows, macOS and Linux, for VS Code 1.90 or newer.

### Privacy

1. Chat logs are never read.
2. Your Claude sign-in token is only read, and only sent to `api.anthropic.com`. It is never stored or logged.
3. Codex limits come from the Codex program on your computer.

### Known limit

The Claude numbers come from an address that Anthropic has not documented. It may change or stop working at any time.

## 0.1.0 - 2026-12-22

A private build under the name `ai-usage`. It was not released.

[0.3.1]: https://github.com/almasumdev/claude-codex-usage/releases/tag/v0.3.1
[0.3.0]: https://github.com/almasumdev/claude-codex-usage/releases/tag/v0.3.0
[0.2.0]: https://github.com/almasumdev/claude-codex-usage/releases/tag/v0.2.0
