# Security

This extension reads your Claude Code sign-in token and runs the Codex program, so security reports matter.

## Reporting

Report it privately through a GitHub security advisory:
[Report a vulnerability](https://github.com/almasumdev/claude-codex-usage/security/advisories/new).

Please do not open a public issue for a security problem. Never include a real token, your `.credentials.json` or chat logs in a report.

You can expect a first reply within a week. Only the latest release gets fixes.

## What counts

1. A sign-in token sent anywhere other than its own service, or showing up in a log, a file, a message or an error.
2. Text from a service or a project folder that runs a command or a program.
3. The extension reading chat logs or other data it has no need for.
4. A way to change what a release or a store gets without going through the release workflow.
